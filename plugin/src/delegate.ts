// Level 2 routing: sub-tasks handed to a fresh Pi process with a written spec instead of the history.
//
// Why a sub-task is a cheap moment to use a cheaper model: the child starts with an empty context,
// so there is no warm cache to lose. What the child receives: ONLY the spec the parent wrote (plus a
// three-line header saying it is a sub-agent that must report back), the files it names, and the
// repository on disk. It does not see the parent's conversation, its reasoning or the task text.
// What it costs: the child's own calls (reported back with pi.appendUsage, kind "subagent", and in
// the trace and the receipt), plus the parent's call that writes the spec and reads the report.
//
// Which model: the policy's `delegate.tiers` (by kind of sub-task), raised to any floor that the
// files or paths in the spec touch (the same floors as level 1, applied last).
//
// The process runner (spawn `pi --mode json -p --no-session`, read `message_end` events) is adapted
// from Pi's own example extension examples/extensions/subagent/index.ts (pi-coding-agent 1.8.0, MIT
// licence). The routing, the spec header, the floors and the usage accounting are ours.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { basename } from "node:path";
import { floorFor, type DelegateKind, type Policy } from "./policy.ts";
import type { ModelChoice } from "./types.ts";

export const SPEC_HEADER = [
	"You are a sub-agent. Another coding agent wrote the task below for you; you see nothing else of its work.",
	"Do exactly this task in the repository in the current directory, then reply with a short, complete report.",
	"The other agent reads only your final reply.",
].join("\n");

/** Tools the child may use: search and review read only; edit may change files. */
export const CHILD_TOOLS: Record<DelegateKind, string[]> = {
	search: ["read", "grep", "find", "ls"],
	review: ["read", "grep", "find", "ls"],
	edit: ["read", "grep", "find", "ls", "edit", "write", "bash"],
};

/** Path-like words in a spec: anything with a "/" or a file extension (for the floors). */
export function pathsInSpec(spec: string): string[] {
	const words = spec.split(/[\s`'"(),;:]+/).map((w) => w.replace(/[.,!?]+$/, "")).filter(Boolean);
	return words.filter((w) => w.includes("/") || /\.[A-Za-z0-9]{1,8}$/.test(w));
}

export interface DelegateRoute {
	tier: number;
	choice: ModelChoice;
	floorIds: string[];
	rule: string;
}

/** Pure: which tier and model run a delegated sub-task. */
export function routeDelegate(policy: Policy, kind: DelegateKind, spec: string, files: readonly string[]): DelegateRoute {
	const d = policy.delegate;
	if (!d) throw new Error("the policy has no delegate section");
	const base = d.byKind[kind];
	const floor = floorFor(policy, [...files, ...pathsInSpec(spec)]);
	const tier = Math.max(base, floor.minTier);
	return { tier, choice: policy.tiers[tier - 1], floorIds: floor.ids, rule: tier > base ? `${d.id}:FLOOR` : d.id };
}

export interface ChildUsage {
	provider: string;
	model: string;
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	costUsd: number;
}
export interface ChildResult {
	ok: boolean;
	report: string;
	error: string | null;
	calls: ChildUsage[];
	seconds: number;
	/** The raw usage objects, as Pi reported them, for pi.appendUsage. */
	rawUsage: { provider: string; model: string; usage: unknown }[];
}

function piInvocation(args: string[]): { command: string; args: string[] } {
	const script = process.argv[1];
	if (script && existsSync(script) && /^(node|bun)(\.exe)?$/i.test(basename(process.execPath))) return { command: process.execPath, args: [script, ...args] };
	return { command: "pi", args };
}

export function childArgs(kind: DelegateKind, choice: ModelChoice, spec: string, files: readonly string[]): string[] {
	const fileLine = files.length ? `\n\nFiles named by the other agent: ${files.join(", ")}` : "";
	return [
		"--mode", "json", "-p", "--no-session",
		"--no-extensions", "--no-skills", "--no-context-files",
		"--model", choice.model,
		"--thinking", choice.effort,
		"--tools", CHILD_TOOLS[kind].join(","),
		`${SPEC_HEADER}\n\nTask:\n${spec}${fileLine}`,
	];
}

/** Runs one child Pi and collects its final reply and the usage of every call it made. */
export function runChild(args: string[], opts: { cwd: string; timeoutSeconds: number; signal?: AbortSignal; env?: NodeJS.ProcessEnv }): Promise<ChildResult> {
	const started = Date.now();
	return new Promise((resolve) => {
		const calls: ChildUsage[] = [];
		const rawUsage: ChildResult["rawUsage"] = [];
		let report = "";
		let lastStop: string | null = null;
		let lastError: string | null = null;
		let buffer = "";
		let stderr = "";
		let done = false;
		const inv = piInvocation(args);
		const proc = spawn(inv.command, inv.args, { cwd: opts.cwd, shell: false, stdio: ["ignore", "pipe", "pipe"], env: opts.env ?? process.env });
		const finish = (error: string | null) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			opts.signal?.removeEventListener("abort", onAbort);
			const ok = error === null && lastStop !== "error" && lastStop !== "aborted" && report.trim() !== "";
			resolve({ ok, report, error: error ?? (ok ? null : lastError ?? (report.trim() ? null : `no report (stderr: ${stderr.slice(-300)})`)), calls, seconds: (Date.now() - started) / 1000, rawUsage });
		};
		const onLine = (line: string) => {
			if (!line.trim()) return;
			let ev: { type?: string; message?: Record<string, unknown> };
			try {
				ev = JSON.parse(line);
			} catch {
				return;
			}
			const m = ev.message;
			if (ev.type !== "message_end" || !m || m.role !== "assistant") return;
			const u = (m.usage ?? {}) as Record<string, unknown>;
			const n = (k: string) => (typeof u[k] === "number" && Number.isFinite(u[k]) ? (u[k] as number) : 0);
			const cost = (u.cost ?? {}) as Record<string, unknown>;
			const provider = String(m.provider ?? "");
			const model = String(m.model ?? "");
			calls.push({ provider, model, input: n("input"), output: n("output"), cacheRead: n("cacheRead"), cacheWrite: n("cacheWrite"), costUsd: typeof cost.total === "number" ? cost.total : 0 });
			rawUsage.push({ provider, model, usage: m.usage });
			lastStop = typeof m.stopReason === "string" ? m.stopReason : null;
			lastError = typeof m.errorMessage === "string" ? m.errorMessage : null;
			if (Array.isArray(m.content)) {
				const text = m.content
					.filter((b) => typeof b === "object" && b !== null && (b as { type?: unknown }).type === "text")
					.map((b) => String((b as { text?: unknown }).text ?? ""))
					.join("\n");
				if (text.trim()) report = text;
			}
		};
		proc.stdout.on("data", (d: Buffer) => {
			const lines = (buffer + d.toString()).split("\n");
			buffer = lines.pop() ?? "";
			lines.forEach(onLine);
		});
		proc.stderr.on("data", (d: Buffer) => {
			stderr = (stderr + d.toString()).slice(-4000);
		});
		proc.on("error", (e) => finish(`could not start the sub-agent: ${e.message}`));
		proc.on("close", (code) => {
			if (buffer.trim()) onLine(buffer);
			finish(code === 0 ? null : `sub-agent exited with code ${code}`);
		});
		const kill = (why: string) => {
			if (proc.exitCode === null) proc.kill("SIGTERM");
			setTimeout(() => proc.exitCode === null && proc.kill("SIGKILL"), 5000).unref();
			finish(why);
		};
		const timer = setTimeout(() => kill(`sub-agent stopped after ${opts.timeoutSeconds} s (policy timeout)`), opts.timeoutSeconds * 1000);
		const onAbort = () => kill("sub-agent aborted");
		if (opts.signal?.aborted) onAbort();
		else opts.signal?.addEventListener("abort", onAbort, { once: true });
	});
}
