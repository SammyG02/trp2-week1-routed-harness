// Shared test helpers (not a test file: the test glob is test/*.test.ts).

import { fileURLToPath } from "node:url";
import { decide, loadPolicy, NEVER_SWITCHED, type Decision, type Policy } from "../src/policy.ts";
import { computeSignals, type PiMessageLike } from "../src/signals.ts";
import type { ModelPrice } from "../src/cost.ts";
import type { EngineAdvice, Evidence, RouterState, SessionFeatures, SignalName } from "../src/types.ts";

const root = (p: string) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
/** Rule-logic tests run on a fixed three-tier policy (test/fixtures/policy-3tier.yaml, policy v0.2.0). */
export const real = loadPolicy(fileURLToPath(new URL("./fixtures/policy-3tier.yaml", import.meta.url)), root("policy/prices.yaml"));
/** The live policy file, as the plugin loads it. */
export const live = loadPolicy(root("policy/copperline.policy.yaml"), root("policy/prices.yaml"));
export const policyPath = root("policy/copperline.policy.yaml");
export const pricesPath = root("policy/prices.yaml");

/** Seeded random numbers (mulberry32), so a failing random test can be replayed from its seed. */
export function rng(seed: number) {
	let a = seed >>> 0;
	const next = () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	return {
		next,
		int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
		pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)],
		chance: (p: number) => next() < p,
	};
}

export function evidence(o: Partial<Record<SignalName, Evidence>> = {}): Record<SignalName, Evidence> {
	return { failed_commands: [[]], failing_test_runs: [[]], same_file_edits: [], calls_without_progress: [[]], ...o };
}

/** Event times 1..n (ms) after `from`. */
export const times = (n: number, from = 0) => Array.from({ length: n }, (_, i) => from + i + 1);

export function features(o: Partial<SessionFeatures> = {}): SessionFeatures {
	return {
		callIndex: 10,
		evidence: evidence(),
		touchedPaths: ["src/utils.py"],
		taskText: "Fix the date parsing bug.",
		prefixTokens: 30_000,
		newTokens: 2_000,
		avgOutputTokens: 500,
		secondsSinceLastCall: 5,
		compactedSinceLastCall: false,
		latestAt: 1_000,
		calls: [],
		...o,
	};
}

export function state(tier: number, o: Partial<RouterState> = {}): RouterState {
	return { tier, calmCalls: 0, callsSinceSwitch: NEVER_SWITCHED, floorTier: 1, floorIds: [], costSoFarUsd: 0, costCountedThrough: -1, stepUpAt: -1, ...o };
}

export const advice = (tier: number, confidence: number): EngineAdvice => ({ tier, confidence, reason: "test" });

/** Runs decide() call after call, carrying the state through JSON as Pi does. */
export function run(fs: SessionFeatures[], start: RouterState | null, adv: EngineAdvice | ((i: number) => EngineAdvice) = advice(1, 0.4), p = real) {
	let st: unknown = start;
	return fs.map((f, i) => {
		const d = decide({ policy: p.policy, prices: p.prices, state: st, features: f, advice: typeof adv === "function" ? adv(i) : adv });
		st = JSON.parse(JSON.stringify(d.nextState));
		return d;
	});
}

/**
 * A simulated Pi session: before each model call it computes the signals from the messages, decides,
 * then appends the model's answer (a tool call, answered by the chosen model) and the tool result.
 * State goes through JSON between calls, as Pi stores it.
 */
export class Sim {
	msgs: PiMessageLike[];
	t = 1_000;
	state: unknown = null;
	decisions: Decision[] = [];
	/** Every assistant message ever produced (compaction removes them from `msgs`, not from here). */
	allCalls: PiMessageLike[] = [];
	private n = 0;
	private compacted = false;
	private p: { policy: Policy; prices: Record<string, ModelPrice> };
	private adv: () => EngineAdvice | null;
	constructor(task = "Fix the bug.", p: { policy: Policy; prices: Record<string, ModelPrice> } = real, adv: () => EngineAdvice | null = () => advice(1, 0.4)) {
		this.p = p;
		this.adv = adv;
		this.msgs = [{ role: "user", content: task, timestamp: this.t }];
	}
	/** One model call that answers with `tool`; returns the decision made for it. */
	step(tool: { name: string; args: Record<string, unknown>; result?: string; isError?: boolean }, gapSeconds = 5): Decision {
		const s = computeSignals(this.msgs, this.p.policy.signalWindowCalls, "/testbed");
		const f: SessionFeatures = {
			callIndex: s.callIndex,
			evidence: s.evidence,
			touchedPaths: s.touchedPaths,
			taskText: s.taskText,
			prefixTokens: 30_000,
			newTokens: 1_000,
			avgOutputTokens: s.avgOutputTokens,
			secondsSinceLastCall: s.lastCallAt === null ? null : gapSeconds,
			compactedSinceLastCall: this.compacted,
			latestAt: s.latestAt,
			calls: s.calls,
		};
		const d = decide({ policy: this.p.policy, prices: this.p.prices, state: this.state, features: f, advice: this.adv() });
		this.state = JSON.parse(JSON.stringify(d.nextState));
		this.decisions.push(d);
		this.compacted = false;
		const id = `call${++this.n}`;
		const slash = d.choice.model.indexOf("/");
		this.t += gapSeconds * 1000;
		const a: PiMessageLike = {
			role: "assistant",
			provider: d.choice.model.slice(0, slash),
			model: d.choice.model.slice(slash + 1),
			content: [{ type: "toolCall", id, name: tool.name, arguments: tool.args }],
			usage: { input: 1_000, output: 300, cacheRead: 29_000, cacheWrite: 0, cost: { total: 0 } },
			timestamp: this.t,
		};
		this.msgs.push(a);
		this.allCalls.push(a);
		this.t += 1;
		this.msgs.push({ role: "toolResult", toolCallId: id, toolName: tool.name, content: [{ type: "text", text: tool.result ?? "ok" }], isError: tool.isError === true, timestamp: this.t });
		return d;
	}
	/** Pi's compaction: old messages replaced by a summary; the last `keep` messages stay. */
	compact(keep: number) {
		this.t += 1;
		const kept = this.msgs.slice(1).slice(-keep);
		// Keep tool results together with their calls, as Pi cuts at turn boundaries.
		while (kept.length && kept[0].role === "toolResult") kept.shift();
		this.msgs = [this.msgs[0], { role: "user", content: "Summary of earlier work.", timestamp: this.t }, ...kept];
		this.compacted = true;
	}
}

/** Fails if any number inside `v` is NaN or infinite, or `v` holds undefined/functions. */
export function assertPlainJson(v: unknown, where = "value"): void {
	const walk = (x: unknown, path: string) => {
		if (typeof x === "number" && !Number.isFinite(x)) throw new Error(`${where}: ${path} is ${x}`);
		if (x === undefined || typeof x === "function" || typeof x === "bigint" || typeof x === "symbol") throw new Error(`${where}: ${path} is ${typeof x}`);
		if (Array.isArray(x)) x.forEach((y, i) => walk(y, `${path}[${i}]`));
		else if (x && typeof x === "object") for (const [k, y] of Object.entries(x)) walk(y, `${path}.${k}`);
	};
	walk(v, "");
}
