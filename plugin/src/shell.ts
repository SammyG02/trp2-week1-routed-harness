// A small, forgiving reader for the shell commands the agent runs through Pi's `bash` tool.
//
// It is NOT a full shell parser. It splits a command line into simple commands (at `&&`, `||`,
// `;`, `|`, `&`, new lines, `(`, `)`, `$(`, backticks), honours single and double quotes and
// backslashes, recognises redirections (`> file`, `2>&1`) and here-documents (`<<EOF ... EOF`, whose
// body is data, not commands), and reads the inner command of `bash -c "..."`. It never throws and
// runs in time proportional to the input: any input, however malformed (unbalanced quotes, binary
// junk), gives some list of commands.
//
// Used for three things (signals.ts): which program ran (to tell test runs and "no match" exits
// apart), which paths a command names (for the floors), and whether a command wrote files
// (counts as progress).

import { posix } from "node:path";

export interface Redirect {
	/** The operator: ">", ">>", "<", "&>", "&>>" (`>|` is read as ">"). Here-strings (<<<) and fd
	 * copies (2>&1) are dropped. */
	op: string;
	target: string;
}

export interface SimpleCommand {
	/** Program name without folders (e.g. "pytest"), after env assignments and wrappers such as
	 * `timeout 60`, `sudo`, `uv run`, `python -m` are removed. "" if there is none. */
	program: string;
	/** The program as written (e.g. "./payments/run.sh"); "" if there is none. */
	programPath: string;
	/** Arguments after the program. */
	args: string[];
	redirects: Redirect[];
	/** Bodies of the command's here-documents (data fed to the program, e.g. a file's new text). */
	heredocs: string[];
}

type Token = { kind: "word"; value: string } | { kind: "sep" } | { kind: "redir"; op: string; body?: string };

/** Characters that end a word and start a new simple command. */
const SEPARATORS = new Set(["\n", ";", "(", ")", "`"]);
/** A here-document delimiter we trust (after quotes are removed). Anything else after `<<` (e.g.
 * the number in an arithmetic shift) is not taken as a here-document. */
const HEREDOC_DELIMITER = /^[A-Za-z_][A-Za-z0-9_]*$/;

function lex(s: string): Token[] {
	// Matching parentheses, found once in one pass (quotes ignored: only used to skip arithmetic).
	const closeOf = new Int32Array(s.length).fill(-1);
	const open: number[] = [];
	for (let j = 0; j < s.length; j++) {
		if (s[j] === "(") open.push(j);
		else if (s[j] === ")" && open.length) closeOf[open.pop()!] = j;
	}
	/** Index just past the `)` that closes the `(` at `at`, or the end of the text. */
	const closingParen = (at: number): number => (closeOf[at] >= 0 ? closeOf[at] + 1 : s.length);
	/**
	 * Is the `((` at `at` arithmetic (`(( x = 1 << n ))`, `$(( a + b ))`) rather than nested
	 * subshells (`((cd a; ls); (pwd))`) or a substitution holding one (`$((cd a; ls) | wc -l)`)?
	 * Arithmetic: both parens close together as `))`, and the text inside has no `;` or new line and
	 * no two words in a row (`cd payments`): arithmetic needs an operator between two names. When
	 * unsure, read it as commands, so no command or path is dropped.
	 */
	const isArithmetic = (at: number): boolean => {
		const outer = closeOf[at];
		if (outer < 0 || closeOf[at + 1] !== outer - 1) return false;
		const inner = s.slice(at + 2, outer - 1);
		return !/[;\n]/.test(inner) && !/[A-Za-z0-9_.\/-]\s+[A-Za-z_.\/]/.test(inner);
	};

	const toks: Token[] = [];
	let cur = "";
	let inWord = false;
	// Here-documents: `<<` waits for its delimiter word, then for the end of the line; the body is
	// the lines after it, up to a line equal to the delimiter.
	let awaitingDelimiter: { tok: Extract<Token, { kind: "redir" }>; stripTabs: boolean } | null = null;
	let pending: { tok: Extract<Token, { kind: "redir" }>; delimiter: string; stripTabs: boolean }[] = [];
	const flush = () => {
		if (inWord) {
			toks.push({ kind: "word", value: cur });
			if (awaitingDelimiter) {
				if (HEREDOC_DELIMITER.test(cur)) pending.push({ ...awaitingDelimiter, delimiter: cur });
				awaitingDelimiter = null;
			}
		}
		cur = "";
		inWord = false;
	};
	const push = (t: Token) => {
		toks.push(t);
		awaitingDelimiter = null;
	};
	/** Reads the bodies of the pending here-documents, starting at `pos` (a line start). */
	const readBodies = (pos: number): number => {
		for (const h of pending) {
			const lines: string[] = [];
			while (pos < s.length) {
				const nl = s.indexOf("\n", pos);
				const end = nl === -1 ? s.length : nl;
				const line = s.slice(pos, end);
				pos = end + 1;
				const bare = (h.stripTabs ? line.replace(/^\t+/, "") : line).replace(/\r$/, "");
				if (bare === h.delimiter) break;
				lines.push(line);
			}
			h.tok.body = lines.join("\n");
		}
		pending = [];
		return Math.min(pos, s.length);
	};

	let i = 0;
	while (i < s.length) {
		const c = s[i];
		if (c === "'") {
			const j = s.indexOf("'", i + 1);
			const end = j === -1 ? s.length : j;
			cur += s.slice(i + 1, end);
			inWord = true;
			i = end + 1;
		} else if (c === '"') {
			inWord = true;
			i++;
			while (i < s.length && s[i] !== '"') {
				if (s[i] === "\\" && i + 1 < s.length && '"\\$`'.includes(s[i + 1])) {
					cur += s[i + 1];
					i += 2;
				} else {
					cur += s[i];
					i++;
				}
			}
			i++; // closing quote (or past the end)
		} else if (c === "\\") {
			if (i + 1 < s.length && s[i + 1] !== "\n") {
				cur += s[i + 1];
				inWord = true;
			}
			i += 2; // `\` + newline is a line continuation: nothing
		} else if (c === "#" && !inWord) {
			const j = s.indexOf("\n", i);
			i = j === -1 ? s.length : j; // comment to end of line
		} else if (c === " " || c === "\t" || c === "\r") {
			flush();
			i++;
		} else if (c === "$" && s[i + 1] === "(" && s[i + 2] === "(" && isArithmetic(i + 1)) {
			// Arithmetic `$(( ... ))`: part of the word, not commands (its `<<` is a shift).
			const end = closingParen(i + 1);
			cur += s.slice(i, end);
			inWord = true;
			i = end;
		} else if (c === "(" && s[i + 1] === "(" && !inWord && isArithmetic(i)) {
			// Arithmetic command `(( ... ))`: skipped.
			flush();
			push({ kind: "sep" });
			i = closingParen(i);
		} else if (SEPARATORS.has(c)) {
			flush();
			push({ kind: "sep" });
			i++;
			if (c === "\n" && pending.length) i = readBodies(i);
		} else if (c === "$" && s[i + 1] === "(") {
			flush();
			push({ kind: "sep" });
			i += 2;
		} else if (c === "&" && s[i + 1] === ">") {
			flush();
			let op = "&>";
			i += 2;
			if (s[i] === ">") {
				op += ">";
				i++;
			}
			push({ kind: "redir", op });
		} else if (c === "&" || c === "|") {
			flush();
			push({ kind: "sep" });
			i++;
			if (s[i] === c || (c === "|" && s[i] === "&")) i++; // && || |&
		} else if (c === "<" || c === ">") {
			// Digits right before `>` / `<` are a file descriptor (`2>`), not a word.
			if (inWord && /^\d+$/.test(cur)) {
				cur = "";
				inWord = false;
			} else flush();
			let op = c;
			i++;
			while (i < s.length && op.length < 3 && (s[i] === "<" || s[i] === ">")) op += s[i++];
			if (op === "<<" && s[i] === "-") {
				op = "<<-";
				i++;
			} else if (op === ">" && s[i] === "|") i++; // `>|` (overwrite even with noclobber)
			if (s[i] === "&") {
				op += "&";
				i++;
			}
			const tok: Extract<Token, { kind: "redir" }> = { kind: "redir", op };
			push(tok);
			if (op === "<<" || op === "<<-") awaitingDelimiter = { tok, stripTabs: op === "<<-" };
		} else {
			cur += c;
			inWord = true;
			i++;
		}
	}
	flush();
	return toks;
}

/** Wrappers that run the command after them, and their options that take a value. */
const WRAPPERS: Record<string, string[]> = {
	sudo: ["-u", "-g", "-C", "-h", "-p", "-U", "-r", "-t", "-D", "-R", "-T", "--user", "--group", "--host", "--prompt", "--other-user", "--role", "--type", "--chdir", "--chroot", "--close-from", "--command-timeout"],
	env: ["-u", "-C", "-S", "--unset", "--chdir", "--split-string"],
	time: ["-o", "-f", "--output", "--format"],
	nice: ["-n", "--adjustment"],
	nohup: [],
	command: [], // except `command -v/-V name`: a lookup, handled in unwrap
	exec: ["-a"],
	stdbuf: ["-i", "-o", "-e", "--input", "--output", "--error"],
	xargs: ["-n", "-I", "-L", "-P", "-d", "-E", "-s", "-a", "--max-args", "--replace", "--max-lines", "--max-procs", "--delimiter", "--eof", "--max-chars", "--arg-file"],
	npx: ["-p", "--package"],
	bunx: ["-p", "--package"],
	pnpx: [],
	uvx: ["--with", "--from", "--python", "-p"],
	timeout: ["-s", "-k", "--signal", "--kill-after"], // then a duration
};
/** `<tool> run <program>`, and the run options that take a value. */
const RUN_WRAPPERS = new Set(["uv", "poetry", "pipenv", "pdm", "hatch", "rye", "pipx"]);
const RUN_VALUE_OPTIONS = ["--with", "--with-editable", "--with-requirements", "--python", "-p", "--project", "-P", "--directory", "-C", "--package", "--extra", "--group", "--only-group", "--env-file", "--index", "--default-index", "--index-url", "-i", "--extra-index-url", "--find-links", "-f", "-e", "--env", "--spec"];
const PYTHON = /^python(\d+(\.\d+)?)?$/;
const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh"]);
/** Shell grammar words that can start a simple command in our split (`if pytest; then ...`,
 * `{ cd a; }`, `! grep x`): skipped, so the command after them is the program. A word left alone
 * (`fi`, `done`) leaves an empty command, which is dropped. `for`/`case`/`select` headers are kept
 * as they are: their words are not commands. */
const RESERVED_WORDS = new Set(["if", "then", "elif", "else", "fi", "do", "done", "while", "until", "{", "}", "!", "esac"]);

/** Skips options (and the values of `valueOptions`) from `i`; stops after `--`. */
function skipOptions(words: string[], i: number, valueOptions: readonly string[]): number {
	while (i < words.length && words[i].startsWith("-") && words[i] !== "-") {
		if (words[i] === "--") return i + 1;
		i += valueOptions.includes(words[i]) ? 2 : 1;
	}
	return i;
}

/** Removes env assignments and wrappers, returning the real program and its arguments. */
function unwrap(words: string[]): { program: string; programPath: string; args: string[] } {
	let i = 0;
	while (i < words.length) {
		const w = words[i];
		const b = posix.basename(w);
		if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w) || RESERVED_WORDS.has(w)) {
			i++; // VAR=value, or a grammar word
		} else if (b === "command" && words.slice(i + 1).some((x) => /^-[A-Za-z]*[vV]/.test(x))) {
			return { program: b, programPath: w, args: words.slice(i + 1) }; // `command -v pytest`: a lookup, runs nothing
		} else if (Object.hasOwn(WRAPPERS, b)) {
			i = skipOptions(words, i + 1, WRAPPERS[b]);
			if (b === "timeout") i++; // the duration
		} else if (RUN_WRAPPERS.has(b) && words[i + 1] === "run") {
			i = skipOptions(words, i + 2, RUN_VALUE_OPTIONS);
		} else if (PYTHON.test(b)) {
			// `python [options] -m module args`: the module is the program. `-c code` / a script: python is.
			let j = i + 1;
			while (j < words.length) {
				const x = words[j];
				if (x === "-m") {
					if (j + 1 < words.length) return { program: words[j + 1], programPath: words[j + 1], args: words.slice(j + 2) };
					break;
				}
				if (/^-m[A-Za-z_]/.test(x)) return { program: x.slice(2), programPath: x.slice(2), args: words.slice(j + 1) };
				if (x === "-W" || x === "-X") j += 2;
				else if (x.startsWith("-") && x !== "-" && x !== "--" && !x.startsWith("-c")) j++;
				else break;
			}
			return { program: b, programPath: w, args: words.slice(i + 1) };
		} else {
			return { program: b, programPath: w, args: words.slice(i + 1) };
		}
	}
	return { program: "", programPath: "", args: [] };
}

/** Shell options that take the next word as their value. */
const SHELL_VALUE_OPTIONS = new Set(["-o", "+o", "-O", "+O", "--rcfile", "--init-file"]);

/** The script of `bash -c "script"` (also `-lc`, `-ec`, `-o pipefail -c`, `--login -c`,
 * `-O extglob -c`), or null. */
function shellScript(args: string[]): string | null {
	let k = 0;
	while (k < args.length) {
		const a = args[k];
		if (SHELL_VALUE_OPTIONS.has(a)) k += 2;
		else if (/^-[A-Za-z]*c[A-Za-z]*$/.test(a)) return k + 1 < args.length ? args[k + 1] : null;
		else if (/^[-+][A-Za-z]+$/.test(a) || /^--[A-Za-z][A-Za-z-]*$/.test(a)) k++; // -l, +x, --login, --norc
		else return null; // a script file, or `--`
	}
	return null;
}

const MAX_NESTING = 4;

/** Splits a command line into simple commands. Never throws. */
export function parseShell(command: string, depth = 0): SimpleCommand[] {
	const out: SimpleCommand[] = [];
	let words: string[] = [];
	let redirects: Redirect[] = [];
	let heredocs: string[] = [];
	const end = () => {
		const c: SimpleCommand = { ...unwrap(words), redirects, heredocs };
		// Nothing left (`fi`, `done`, `FOO=1` alone) and nothing redirected: no command.
		if (c.program !== "" || redirects.length || heredocs.length) {
			out.push(c);
			// `bash -c "script"`: the script's commands follow the shell command itself, so the last
			// command is the one whose exit status the shell reports.
			const script = SHELLS.has(c.program) && depth < MAX_NESTING ? shellScript(c.args) : null;
			if (script !== null) out.push(...parseShell(script, depth + 1));
		}
		words = [];
		redirects = [];
		heredocs = [];
	};
	const toks = lex(typeof command === "string" ? command : "");
	for (let k = 0; k < toks.length; k++) {
		const t = toks[k];
		if (t.kind === "sep") end();
		else if (t.kind === "word") words.push(t.value);
		else if (t.op === "<<" || t.op === "<<-") {
			if (toks[k + 1]?.kind === "word") k++; // the delimiter
			if (t.body !== undefined) heredocs.push(t.body);
		} else {
			const next = toks[k + 1];
			if (next?.kind !== "word") continue; // e.g. `<(...)`: no file named
			k++;
			const fdCopy = t.op.endsWith("&") && /^(\d+|-)$/.test(next.value);
			const hereString = t.op.startsWith("<<<");
			if (!fdCopy && !hereString) redirects.push({ op: t.op.replace(/&$/, ""), target: next.value });
		}
	}
	end();
	return out;
}
