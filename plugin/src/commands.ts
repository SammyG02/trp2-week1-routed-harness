// What a shell command means for routing, read from its parsed form (shell.ts).
//
// All of this is best-effort reading of command text, disclosed as such (KNOWN_GAPS.md G5, G6).
// Mistakes are kept cheap: a test run we fail to recognise still counts as a failed command if it
// exits with an error, and a path we fail to see is a disclosed gap.

import type { SimpleCommand } from "./shell.ts";

// ---------- test runs ----------

const TEST_PROGRAMS = new Set(["pytest", "py.test", "tox", "nox", "jest", "vitest", "mocha", "ava", "unittest", "nose2", "nosetests", "trial"]);
const TEST_SCRIPT = /(^|\/)(runtests|run_tests|run-tests)\.py$/;
const PYTHON = /^python(\d+(\.\d+)?)?$/;

/** Is this simple command a test run? The runner must be the program itself: `pytest -x` and
 * `python -m pytest` are test runs; `grep pytest .` and `pip install pytest` are not. */
export function isTestRun(c: SimpleCommand): boolean {
	const p = c.program;
	const a = c.args;
	if (TEST_PROGRAMS.has(p) || TEST_SCRIPT.test(p)) return true;
	if (["npm", "yarn", "pnpm", "bun"].includes(p)) return a[0] === "test" || (a[0] === "run" && /^test/.test(a[1] ?? ""));
	if (p === "go") return a[0] === "test";
	if (p === "cargo") return a[0] === "test" || a[0] === "nextest";
	if (p === "mvn" || p === "gradle" || p === "gradlew") return a.some((x) => x === "test" || x.endsWith(":test"));
	if (p === "make") return ["test", "tests", "check"].includes(a[0] ?? "");
	if (p === "django-admin" || p === "manage.py" || p === "django") return a[0] === "test"; // django: `python -m django test`
	if (PYTHON.test(p)) {
		const i = a.findIndex((x) => !x.startsWith("-"));
		const script = i === -1 ? "" : a[i];
		if (TEST_SCRIPT.test(script)) return true;
		if (/(^|\/)(setup|manage)\.py$/.test(script)) return a[i + 1] === "test";
	}
	return false;
}

/** Summary lines that say tests failed. Only consulted when a test run exited 0, which happens
 * when its output is piped (`pytest | tail` has tail's exit status). Bare words such as "ERROR" or
 * "AssertionError" are NOT used: they also appear in source code and in passing runs' logs. */
const FAILURE_SUMMARY = [
	/\b[1-9]\d* (failed|failures|errors?)\b/i, // pytest "1 failed" / "2 errors", jest, cargo
	/^FAILED\b/m, // pytest "FAILED tests/x.py::t", unittest "FAILED (failures=1)"
	/^FAIL\b/m, // go test, jest
	/^--- FAIL:/m, // go test
	/test result: FAILED/, // cargo
];

export function outputShowsTestFailure(output: string): boolean {
	return FAILURE_SUMMARY.some((r) => r.test(output));
}

/** Summary lines that say tests ran and passed. Only consulted when the exit status is not the
 * test runner's (`pytest | tail`), and only if no failure summary is present. */
const PASS_SUMMARY = [
	/\b[1-9]\d* (passed|passing)\b/i, // pytest "3 passed", jest "Tests: 3 passed", mocha "3 passing"
	/^OK\b/m, // unittest "OK" / "OK (skipped=1)"
	/^ok\s+\S/m, // go test "ok  \tpkg 0.1s"
	/test result: ok\./, // cargo
];

export function outputShowsTestPass(output: string): boolean {
	return PASS_SUMMARY.some((r) => r.test(output));
}

/** The command whose exit status the shell reports: the last one that runs a program (not a
 * redirection-only remainder such as `done < list.txt`). */
export function lastCommand(commands: readonly SimpleCommand[]): SimpleCommand | undefined {
	for (let k = commands.length - 1; k >= 0; k--) if (commands[k].program !== "") return commands[k];
	return undefined;
}

/** Git's subcommand and its position, after global options (`git -C dir diff`: "diff", 2). */
const GIT_GLOBAL_VALUE_OPTIONS = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env"]);
export function gitSubcommand(c: SimpleCommand): { name: string; index: number } {
	if (c.program !== "git") return { name: "", index: -1 };
	for (let k = 0; k < c.args.length; k++) {
		const a = c.args[k];
		if (GIT_GLOBAL_VALUE_OPTIONS.has(a)) k++;
		else if (!a.startsWith("-")) return { name: a, index: k };
	}
	return { name: "", index: -1 };
}

// ---------- failed commands ----------

/** Programs for which exit code 1 is an ordinary "no" (no match, files differ, condition false).
 * Exit code 2 or more from them is still a failure. */
const EXIT1_IS_NO = new Set(["grep", "egrep", "fgrep", "rg", "ag", "ack", "diff", "cmp", "test", "[", "[["]);

/**
 * Did a command that ended with this exit code really fail? `exitCode` null = no code (killed or
 * timed out), which counts as a failure. A pipeline or list (`a | b`, `a && b`) is judged by its
 * last command, whose status the shell reports (it can be `a`'s if `a` failed in `a && b`: then a
 * real failure may be read as a "no"; this errs toward not stepping up).
 */
export function isRealFailure(commands: readonly SimpleCommand[], exitCode: number | null): boolean {
	if (exitCode === 0) return false;
	if (exitCode === null) return true;
	const last = lastCommand(commands);
	if (exitCode === 1 && last) {
		if (EXIT1_IS_NO.has(last.program)) return false;
		if (["diff", "grep"].includes(gitSubcommand(last).name)) return false;
	}
	return true;
}

/** Exit code from Pi's bash result text ("Command exited with code N"); null if none is given. */
export function exitCodeOf(resultText: string): number | null {
	const all = [...resultText.matchAll(/Command exited with code (\d+)/g)];
	return all.length ? Number(all[all.length - 1][1]) : null;
}

// ---------- which arguments are patterns, paths, or option values ----------

interface OptionSpec {
	/** The first plain argument is a pattern/script (unless a pattern option was given). */
	positionalPattern: boolean;
	/** Options whose value is a pattern or script (never a path). */
	pattern: string[];
	/** Options whose value is a file of patterns/script (a path; also means no positional pattern). */
	patternFile: string[];
	/** Options whose value is neither a path nor a pattern. */
	value: string[];
}

const GREP: OptionSpec = {
	positionalPattern: true,
	pattern: ["-e", "--regexp"],
	patternFile: ["-f", "--file"],
	value: ["-A", "-B", "-C", "-m", "-d", "-D", "--max-count", "--context", "--after-context", "--before-context", "--include", "--exclude", "--exclude-dir", "--label", "--binary-files", "--devices", "--directories"],
};
const OPTION_SPECS: Record<string, OptionSpec> = {
	grep: GREP,
	egrep: GREP,
	fgrep: GREP,
	rg: { positionalPattern: true, pattern: ["-e", "--regexp"], patternFile: ["-f", "--file"], value: ["-A", "-B", "-C", "-m", "-g", "--glob", "--iglob", "-t", "--type", "-T", "--type-not", "-j", "--threads", "-M", "--max-columns", "-r", "--replace", "-d", "--max-depth", "-E", "--encoding", "--sort", "--sortr"] },
	ag: { positionalPattern: true, pattern: [], patternFile: [], value: ["-A", "-B", "-C", "-m", "-G", "--file-search-regex", "--ignore", "--ignore-dir", "--depth"] },
	ack: { positionalPattern: true, pattern: [], patternFile: [], value: ["-A", "-B", "-C", "-m", "--type", "--ignore-dir", "--ignore-file"] },
	sed: { positionalPattern: true, pattern: ["-e", "--expression"], patternFile: ["-f", "--file"], value: ["-l", "--line-length"] },
	awk: { positionalPattern: true, pattern: [], patternFile: ["-f", "--file"], value: ["-F", "-v", "--field-separator", "--assign"] },
	perl: { positionalPattern: false, pattern: ["-e", "-E"], patternFile: [], value: ["-I", "-M", "-m"] },
	jq: { positionalPattern: true, pattern: [], patternFile: ["-f", "--from-file"], value: ["--indent", "--arg", "--argjson", "--slurpfile", "--rawfile", "--args", "--jsonargs"] },
};
OPTION_SPECS.gawk = OPTION_SPECS.awk;
OPTION_SPECS.mawk = OPTION_SPECS.awk;

/** Programs whose plain arguments are files or folders (so a bare `payments` is a path). */
const PATH_PROGRAMS = new Set([
	...Object.keys(OPTION_SPECS),
	"cd", "pushd", "ls", "cat", "head", "tail", "less", "more", "wc", "cp", "mv", "rm", "touch", "mkdir", "rmdir",
	"chmod", "chown", "stat", "file", "vim", "vi", "nano", "tree", "du", "patch", "tee", "find", "nl", "sort", "uniq",
]);
const GIT_PATH_SUBCOMMANDS = new Set(["add", "rm", "mv", "restore", "blame", "diff", "checkout", "log", "show"]);
/** Git subcommands whose `-m`/`--message` value is a message, not a path. */
const GIT_MESSAGE_SUBCOMMANDS = new Set(["commit", "tag", "merge", "stash", "notes", "revert", "cherry-pick"]);
/** Programs whose arguments are text to print, not paths (their redirections still count). */
const TEXT_PROGRAMS = new Set(["echo", "printf"]);

type Role = "pattern" | "path" | "value" | "option" | "plain";

/**
 * The role of each argument: a pattern (not a path), a path (an option's file value), an option
 * value (not a path), an option itself, or a plain argument. Handles `--name=value`, `--name value`,
 * `-e value`, `-evalue` and short clusters such as `-rne value`. Everything after `--` is plain.
 */
export function argumentRoles(c: SimpleCommand): Role[] {
	const spec = OPTION_SPECS[c.program];
	const roles: Role[] = c.args.map(() => "plain");
	const kindOf = (flag: string): "pattern" | "path" | "value" | null => {
		if (!spec) return null;
		if (spec.pattern.includes(flag)) return "pattern";
		if (spec.patternFile.includes(flag)) return "path";
		if (spec.value.includes(flag)) return "value";
		return null;
	};
	let patternGiven = false;
	let endOfOptions = false;
	for (let i = 0; i < c.args.length; i++) {
		const a = c.args[i];
		if (endOfOptions || !a.startsWith("-") || a === "-") continue;
		if (a === "--") {
			roles[i] = "option";
			endOfOptions = true;
			continue;
		}
		roles[i] = "option";
		if (a.startsWith("--")) {
			const eq = a.indexOf("=");
			const kind = kindOf(eq === -1 ? a : a.slice(0, eq));
			if (kind === "pattern" || kind === "path") patternGiven = true;
			if (eq === -1 && kind && i + 1 < c.args.length) roles[++i] = kind;
			else if (eq !== -1 && kind === "path") roles[i] = "path"; // --file=x: the value is a path
			else if (eq !== -1 && !kind && !spec) roles[i] = "path"; // unknown program's --opt=value: may be a path
			continue;
		}
		// A short option or a cluster of them (-rne): the first value-taking letter takes the rest
		// of the word, or the next word if it is the last letter.
		for (let j = 1; j < a.length; j++) {
			const kind = kindOf(`-${a[j]}`);
			if (!kind) continue;
			if (kind === "pattern" || kind === "path") patternGiven = true;
			if (j === a.length - 1 && i + 1 < c.args.length) roles[++i] = kind;
			break;
		}
	}
	if (spec?.positionalPattern && !patternGiven) {
		const first = roles.indexOf("plain");
		if (first !== -1) roles[first] = "pattern";
	}
	return roles;
}

// ---------- paths named by a command ----------

/** Runs of characters that can make up a path. (Simple patterns only: each runs in time
 * proportional to the text, so a huge argument or here-document cannot stall the router.) */
const PATH_RUN = /[A-Za-z0-9_.~@+\/-]+/g;
const PLAIN_NAME = /^[A-Za-z0-9_.~@+-]+$/;
const HAS_ALNUM = /[A-Za-z0-9]/;

/**
 * Path-like pieces of a text: runs of path characters that contain a `/` (pieces holding `://`,
 * i.e. URLs, are skipped). If there are none and `plainCounts`, a text that is one bare name
 * (`payments`) counts as a path too.
 */
function pathsIn(text: string, plainCounts: boolean): string[] {
	const out: string[] = [];
	for (const piece of text.split(/\s+/)) {
		if (!piece || piece.includes("://")) continue;
		for (const run of piece.match(PATH_RUN) ?? []) if (run.includes("/") && HAS_ALNUM.test(run)) out.push(run);
	}
	if (out.length) return out;
	return plainCounts && PLAIN_NAME.test(text) && text !== "." && text !== ".." ? [text] : [];
}

/**
 * Paths a simple command names, for the floors: its plain arguments and option file values
 * (patterns and option values excluded), redirection targets, and the program's own path if it is
 * run by path. Bare names (no `/`) count only for programs whose arguments are files (`ls`, `cat`,
 * `grep`'s file arguments, ...). A folder entered with `cd`/`pushd` gets a trailing `/`.
 */
export function pathsNamed(c: SimpleCommand): string[] {
	const out: string[] = [];
	if (c.programPath.includes("/")) out.push(...pathsIn(c.programPath, false));
	const roles = argumentRoles(c);
	const git = gitSubcommand(c);
	const plainCounts = PATH_PROGRAMS.has(c.program) || GIT_PATH_SUBCOMMANDS.has(git.name);
	let findExpressionStarted = false;
	c.args.forEach((arg, i) => {
		const role = roles[i];
		if (TEXT_PROGRAMS.has(c.program)) return;
		if (c.program === "git") {
			const prev = c.args[i - 1] ?? "";
			if (i === git.index) return; // the subcommand
			if (git.index === -1 || i < git.index) {
				// Global options: `-C folder`, `--work-tree path` name places; other values do not.
				if (prev === "-C") for (const p of pathsIn(arg, true)) out.push(p.endsWith("/") ? p : `${p}/`);
				else if (prev === "--work-tree" || prev === "--git-dir") out.push(...pathsIn(arg, true));
				return;
			}
			if (GIT_MESSAGE_SUBCOMMANDS.has(git.name)) {
				if (/^-[A-Za-z]*m$/.test(prev) || prev === "--message") return; // `-m "fix auth/login"`, `-am "..."`
				if (/^-[A-Za-z]*m./.test(arg) || arg.startsWith("--message=")) return; // `-m"..."`, `--message=...`
			}
		}
		if (c.program === "find" && !findExpressionStarted && /^-([HLP]|O\d*)$/.test(arg)) return; // options before the start folders
		if (c.program === "find" && (role === "option" || arg === "(" || arg === "!")) findExpressionStarted = true;
		if (c.program === "find" && findExpressionStarted) return; // `-name x`: not a place
		if (role === "pattern" || role === "value") return;
		if (role === "option") return;
		if (role === "path") {
			const eq = arg.startsWith("-") ? arg.indexOf("=") : -1;
			out.push(...pathsIn(eq === -1 ? arg : arg.slice(eq + 1), true));
			return;
		}
		if ((c.program === "cd" || c.program === "pushd") && arg !== "-") {
			for (const p of pathsIn(arg, true)) out.push(p.endsWith("/") ? p : `${p}/`);
			return;
		}
		out.push(...pathsIn(arg, plainCounts));
	});
	for (const r of c.redirects) out.push(...pathsIn(r.target, true));
	// Here-document bodies are data (often a script or a file's new text): only slashed paths count.
	for (const h of c.heredocs) out.push(...pathsIn(h, false));
	return out;
}

// ---------- commands that change files ----------

/** Is `arg` an option word that turns on in-place editing (`-i`, `-i.bak`, `-pi`, `-ni`,
 * `--in-place`)? In a cluster, a letter that takes a value ends the scan: the rest of the word is
 * that value (`perl -Ilib`: `lib` is a folder, not `-i`). */
function turnsOnInPlace(arg: string, valueLetters: string): boolean {
	if (arg.startsWith("--")) return arg === "--in-place" || arg.startsWith("--in-place=");
	if (!arg.startsWith("-")) return false;
	for (const ch of arg.slice(1)) {
		if (ch === "i") return true;
		if (valueLetters.includes(ch)) return false;
	}
	return false;
}
const VALUE_LETTERS: Record<string, string> = { sed: "efl", perl: "eEIMmlx0CdDF" };

/** Programs whose redirected output is text written on purpose (a file's new content), not a log
 * of running something: `cat > f.py <<EOF`, `echo x >> f`, `sed 's/a/b/' f > g`. */
const TEXT_WRITERS = new Set(["cat", "echo", "printf", "tee", "sed", "awk", "gawk", "mawk", "perl", "tr", "cut", "sort", "uniq", "head", "tail", "jq", "envsubst"]);

/**
 * Does this simple command change files in the workspace? `sed -i`/`perl -i`, `patch`,
 * `git apply|am|checkout|restore`, `cp`/`mv`/`touch`/`tee` whose last argument is in the workspace,
 * or a text writer (or a here-document) redirected to a file in the workspace (not /dev/null, not
 * /tmp). Output of other programs sent to a file (`python repro.py > out.log`) is a log, not a change.
 */
export function writesFiles(c: SimpleCommand, isInWorkspace: (path: string) => boolean): boolean {
	const p = c.program;
	if ((p === "sed" || p === "perl") && c.args.some((a) => turnsOnInPlace(a, VALUE_LETTERS[p]))) return true;
	if (p === "patch") return true;
	if (["apply", "am", "checkout", "restore"].includes(gitSubcommand(c).name)) return true;
	if (["cp", "mv", "touch", "tee"].includes(p)) {
		const last = [...c.args].reverse().find((a) => !a.startsWith("-"));
		if (last !== undefined && isInWorkspace(last)) return true;
	}
	if (!TEXT_WRITERS.has(p) && c.heredocs.length === 0) return false;
	return c.redirects.some((r) => [">", ">>", "&>", "&>>"].includes(r.op) && isInWorkspace(r.target));
}
