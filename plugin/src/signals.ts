// Session signals: read the conversation Pi is about to send and collect evidence of trouble, the
// paths the session named, and the usage of past calls.
//
// Works on Pi's message list (docs/message-types.md in Pi 1.8.0). Only the fields used here are
// declared, and every field is checked before use, so a message of an unexpected shape is skipped
// rather than crashing the router.
//
// Evidence (each event is the timestamp of the message it came from; see types.ts):
// - failed_commands:   `bash` results that really failed. Pi marks a non-zero exit with isError and
//                      "Command exited with code N" (dist/core/tools/bash.js). Exit code 1 from
//                      grep/diff/test-like programs means "no", not failure (commands.ts). A test
//                      run counts only under failing_test_runs.
// - failing_test_runs: `bash` results of test runs (the runner is the program, commands.ts) that
//                      failed: by the runner's exit status when the runner is the last command,
//                      otherwise (piped) by the output's summary lines only.
// - same_file_edits:   successful `edit`/`write` calls, grouped per file (one name per file).
// - calls_without_progress: model responses since the last progress, counted only once there has been
//                      progress (exploring before the first change does not count). Progress = a successful
//                      `edit`/`write`, a `bash` command that changed workspace files (not a log
//                      redirect, commands.ts writesFiles), or a passing test run. Counted over the whole task; the others over the recent window.
// Touched paths: Pi file-tool path arguments, and paths named in `bash` commands (commands.ts).

import { posix } from "node:path";
import { exitCodeOf, isRealFailure, isTestRun, lastCommand, outputShowsTestFailure, outputShowsTestPass, pathsNamed, writesFiles } from "./commands.ts";
import { parseShell } from "./shell.ts";
import type { CallUsage, Evidence, SignalName } from "./types.ts";

export interface PiMessageLike {
	role?: unknown;
	content?: unknown;
	toolCallId?: unknown;
	toolName?: unknown;
	isError?: unknown;
	timestamp?: unknown;
	provider?: unknown;
	model?: unknown;
	usage?: unknown;
	durationMs?: unknown;
}

export interface Signals {
	callIndex: number;
	evidence: Record<SignalName, Evidence>;
	touchedPaths: string[];
	taskText: string;
	avgOutputTokens: number;
	/** Latest message timestamp (0 if none). */
	latestAt: number;
	/** Timestamp of the last model response, null if none. */
	lastCallAt: number | null;
	calls: CallUsage[];
}

interface ToolCall {
	id: string;
	name: string;
	args: Record<string, unknown>;
}

/** Pi 1.8.0 file tools and the arguments that hold a path (dist/core/tools/*.js). `find`'s
 * `pattern` is a file-name pattern, not a location. `file_path`/`filePath` are accepted as well,
 * the same way for every use below. */
const FILE_ARG_NAMES = ["path", "file_path", "filePath"];
const TOOL_PATH_ARGS: Record<string, string[]> = {
	read: FILE_ARG_NAMES,
	edit: FILE_ARG_NAMES,
	write: FILE_ARG_NAMES,
	grep: [...FILE_ARG_NAMES, "glob"],
	find: FILE_ARG_NAMES,
	ls: FILE_ARG_NAMES,
};
const EDIT_TOOLS = new Set(["edit", "write"]);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const nonNeg = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
/** A message's time; a missing or broken timestamp counts as 0 (the oldest possible), so it can
 * never be taken for new evidence. */
const timeOf = (m: PiMessageLike): number => nonNeg(m.timestamp);

function textOf(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.filter((b) => isObj(b) && b.type === "text" && typeof b.text === "string")
		.map((b) => (b as { text: string }).text)
		.join("\n");
}

function toolCallsOf(m: PiMessageLike): ToolCall[] {
	if (m.role !== "assistant" || !Array.isArray(m.content)) return [];
	const out: ToolCall[] = [];
	for (const b of m.content) {
		if (isObj(b) && b.type === "toolCall" && typeof b.id === "string" && typeof b.name === "string") {
			out.push({ id: b.id, name: b.name, args: isObj(b.arguments) ? b.arguments : {} });
		}
	}
	return out;
}

/** The file an edit/write/read call works on (first path argument present). */
function filePathOf(call: ToolCall): string | null {
	for (const k of FILE_ARG_NAMES) if (typeof call.args[k] === "string" && call.args[k]) return call.args[k] as string;
	return null;
}

/** One spelling per file: `./a/b.py`, `/testbed/a/b.py` and `a/x/../b.py` all become `a/b.py`.
 * A trailing `/` (a folder) is kept. */
export function normalizePath(p: string, workspaceRoot: string | null): string {
	if (!p) return "";
	let x = posix.normalize(p);
	if (workspaceRoot) {
		const root = posix.normalize(workspaceRoot).replace(/\/+$/, "");
		if (root && (x === root || x === `${root}/`)) return ".";
		if (root && x.startsWith(`${root}/`)) x = x.slice(root.length + 1);
	}
	x = x.replace(/^(\.\/)+/, "");
	return x === "" ? "." : x;
}

/** Is a path inside the workspace? Relative paths are; absolute ones only under the root (or, with
 * no known root, anywhere but /dev, /tmp, /proc, /var/tmp). Home-folder paths (~) are not. */
export function inWorkspace(p: string, workspaceRoot: string | null): boolean {
	if (!p || p.startsWith("~")) return false;
	if (!p.startsWith("/")) return true;
	const x = posix.normalize(p);
	if (workspaceRoot) {
		const root = posix.normalize(workspaceRoot).replace(/\/+$/, "");
		return x === root || x.startsWith(`${root}/`);
	}
	return !/^\/(dev|tmp|proc|var\/tmp)(\/|$)/.test(x);
}

/**
 * @param windowCalls  how many recent model responses the windowed signals look at (>= 1)
 * @param workspaceRoot the folder the agent works in (Pi's cwd; `/testbed` in SWE-rebench tasks)
 */
export function computeSignals(messages: readonly PiMessageLike[], windowCalls: number, workspaceRoot: string | null = null): Signals {
	const msgs = Array.isArray(messages) ? messages.filter(isObj) as PiMessageLike[] : [];
	const window = Number.isFinite(windowCalls) && windowCalls >= 1 ? Math.floor(windowCalls) : 1;
	const norm = (p: string) => normalizePath(p, workspaceRoot);
	const inWs = (p: string) => inWorkspace(p, workspaceRoot);

	const callById = new Map<string, ToolCall>();
	const assistantPos: number[] = [];
	msgs.forEach((m, i) => {
		if (m.role === "assistant") assistantPos.push(i);
		for (const c of toolCallsOf(m)) callById.set(c.id, c);
	});
	const callIndex = assistantPos.length;
	// Messages from this position on are in the window (the last `window` responses and after).
	const windowStart = callIndex > window ? assistantPos[callIndex - window] : 0;

	const failed: number[] = [];
	const failingTests: number[] = [];
	const editsByFile = new Map<string, number[]>();
	const touched = new Set<string>();
	let lastProgressPos = -1;

	msgs.forEach((m, i) => {
		for (const c of toolCallsOf(m)) {
			for (const k of TOOL_PATH_ARGS[c.name] ?? []) {
				const v = c.args[k];
				if (typeof v === "string" && v) touched.add(norm(v));
			}
			if (c.name === "bash") {
				for (const sc of parseShell(str(c.args.command))) for (const p of pathsNamed(sc)) touched.add(norm(p));
			}
		}
		if (m.role !== "toolResult" || typeof m.toolCallId !== "string") return;
		const call = callById.get(m.toolCallId);
		if (!call) return;
		const t = timeOf(m);
		const inWindow = i >= windowStart;
		const isError = m.isError === true;

		if (call.name === "bash") {
			const cmds = parseShell(str(call.args.command));
			const text = textOf(m.content);
			// Pi sets isError exactly when the command did not exit 0.
			const exitCode = isError ? exitCodeOf(text) : 0;
			const failedNow = isRealFailure(cmds, exitCode);
			if (cmds.some(isTestRun)) {
				// The exit status is the test runner's only if the runner is the last command
				// (`cd x && pytest`). Otherwise (`pytest | tail`, `pytest | grep -q passed`) it is
				// another program's: judge by the summary lines alone, and if there are none, count
				// neither a pass (no progress) nor a failure.
				const last = lastCommand(cmds);
				const statusIsTests = last !== undefined && isTestRun(last);
				if (outputShowsTestFailure(text) || (statusIsTests && exitCode !== 0)) {
					if (inWindow) failingTests.push(t);
				} else if (statusIsTests || outputShowsTestPass(text)) lastProgressPos = i; // a passing test run is progress
			} else if (failedNow) {
				if (inWindow) failed.push(t);
			} else if (cmds.some((c) => writesFiles(c, inWs))) {
				lastProgressPos = i;
			}
		} else if (EDIT_TOOLS.has(call.name) && !isError) {
			const raw = filePathOf(call);
			if (raw && inWindow) {
				const p = norm(raw);
				const list = editsByFile.get(p) ?? [];
				list.push(t);
				editsByFile.set(p, list);
			}
			lastProgressPos = i;
		}
	});

	const assistants = assistantPos.map((i) => msgs[i]);
	const calls: CallUsage[] = [];
	for (const a of assistants) {
		const u = isObj(a.usage) ? a.usage : {};
		const cost = isObj(u.cost) ? u.cost : {};
		calls.push({
			at: timeOf(a),
			model: `${str(a.provider)}/${str(a.model)}`,
			input: nonNeg(u.input),
			output: nonNeg(u.output),
			cacheRead: nonNeg(u.cacheRead),
			cacheWrite: nonNeg(u.cacheWrite),
			piCostUsd: nonNeg(cost.total),
			...(typeof a.durationMs === "number" && Number.isFinite(a.durationMs) && a.durationMs >= 0 ? { durationMs: a.durationMs } : {}),
		});
	}
	// Before the first progress the agent is still reading and exploring, which is normal (in tuning set 1
	// DeepSeek's first edit came at call 15 and 38; NOTES.md 9 Dec): those calls do not count.
	const sinceProgress = lastProgressPos < 0 ? [] : assistantPos.filter((p) => p > lastProgressPos).map((p) => timeOf(msgs[p]));
	const firstUser = msgs.find((m) => m.role === "user");

	return {
		callIndex,
		evidence: {
			failed_commands: [failed],
			failing_test_runs: [failingTests],
			same_file_edits: [...editsByFile.values()],
			calls_without_progress: [sinceProgress],
		},
		touchedPaths: [...touched].filter((p) => p !== "" && p !== "."),
		taskText: firstUser ? textOf(firstUser.content) : "",
		avgOutputTokens: calls.length ? calls.reduce((s, c) => s + c.output, 0) / calls.length : 0,
		latestAt: msgs.reduce((mx, m) => Math.max(mx, timeOf(m)), 0),
		lastCallAt: assistants.length ? timeOf(assistants[assistants.length - 1]) : null,
		calls,
	};
}

/** Size of the largest evidence group, counting only events after `since`. */
export function signalValue(evidence: Evidence | undefined, since = -1): number {
	if (!Array.isArray(evidence)) return 0;
	let best = 0;
	for (const group of evidence) {
		if (!Array.isArray(group)) continue;
		let n = 0;
		for (const t of group) if (typeof t === "number" && Number.isFinite(t) && t > since) n++;
		if (n > best) best = n;
	}
	return best;
}
