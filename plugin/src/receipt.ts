// What the engineer sees: a plain-words line per routing decision (/route), and a receipt at the
// end of each task (model mix, cost, cache hit rate, and an ESTIMATE of what staying pinned to
// configuration A's model would have cost).
//
// All money is US dollars at list prices (policy/prices.yaml), from the token counts the provider
// reported to Pi for each call.

import { listCostUsd, priceOf, requestInputUsd, type ModelPrice } from "./cost.ts";
import type { Decision, Policy } from "./policy.ts";
import type { CallUsage } from "./types.ts";

const PER_TOKEN = 1 / 1_000_000;
const short = (model: string) => model.split("/").pop() ?? model;

/** Built-in rule ids (policy.ts, index.ts) in plain words. Rules from the policy file use their `why`. */
const BUILT_IN: Record<string, string> = {
	"START-TIER": "first call of the task, so it starts on the policy's start tier",
	"ENGINE-ADVICE": "the engine was confident another tier fits better",
	"ENGINE-LOW-CONFIDENCE-IGNORED": "the engine suggested another tier but was not sure enough, so it was ignored",
	"ENGINE-ADVICE-INVALID": "the engine's answer was unusable and was ignored",
	"COST-CEILING": "the task has spent its budget, so the router does not step up any more",
	"NO-STEP-DOWN-RULE": "the engine suggested going down, but the policy has no step-down rule",
	"STATE-TIER-OUT-OF-RANGE": "the saved tier no longer exists in the policy; moved to the nearest one",
	"STATE-INVALID-RESET": "the router's saved state was unreadable, so it started over",
	"ROUTER-OFF": "routing is off (/route off), so the call stays on the model in use",
	"RETRY-SAME-MODEL": "Pi is retrying a failed call, so it stays on the same model (and its cache)",
	"DIRECT-KEEP-MODEL": "a call outside the task's work (e.g. a compaction summary) stays on the model in use",
};

export function ruleInWords(id: string, policy: Pick<Policy, "why">): string {
	if (id.endsWith(":BLOCKED")) {
		const base = id.slice(0, -":BLOCKED".length);
		return `${base}: a step down was weighed but not taken (not calm long enough, would not pay back, or a floor)`;
	}
	const text = policy.why?.[id] ?? BUILT_IN[id];
	return text ? `${id}: ${text}` : id;
}

/** One decision in plain words, e.g. for /route. */
export function explainDecision(d: Decision, callIndex: number | null, policy: Pick<Policy, "why">): string {
	const move =
		d.fromTier === null
			? `started on tier ${d.tier}`
			: d.tier > d.fromTier
				? `stepped UP from tier ${d.fromTier} to ${d.tier}`
				: d.tier < d.fromTier
					? `stepped DOWN from tier ${d.fromTier} to ${d.tier}`
					: `stayed on tier ${d.tier}`;
	const head = `${callIndex === null ? "Call" : `Call ${callIndex}`}: ${move}, ${short(d.choice.model)} (${d.choice.effort}).`;
	const why = d.rulesFired.length ? d.rulesFired.map((r) => `  - ${ruleInWords(r, policy)}`).join("\n") : "  - no rule fired: nothing changed";
	const lines = [head, why];
	// The switch weighed, else the first other tier priced on every call: what staying cost against it.
	const alt = d.considered ?? (d.estimates ?? [])[0] ?? null;
	if (alt) {
		const e = alt.estimate;
		const payback = e.paybackCalls === "never" ? "never pays back" : e.paybackCalls === 0 ? "cheaper at once" : `pays back after ${e.paybackCalls} calls`;
		lines.push(
			`  - priced before deciding (estimate): next call $${e.stayUsd.toFixed(4)} if it stays, $${e.switchUsd.toFixed(4)} on tier ${alt.tier}` +
				` (cache ${e.cacheWarm ? "warm" : `cold: ${e.coldReason}`}); ${payback}`,
		);
	}
	lines.push(`  - spent so far this task: $${d.costSoFarUsd.toFixed(4)} at list prices`);
	return lines.join("\n");
}

export interface TaskReceipt {
	calls: number;
	switches: number;
	/** Per physical model: calls and list cost. */
	models: Record<string, { calls: number; costUsd: number }>;
	costUsd: number;
	tokens: { uncachedInput: number; cachedInput: number; cacheWrite: number; output: number };
	/** cached input / all input tokens; null if no input was reported. */
	cacheHitRate: number | null;
	/** Call times against the policy's latency target (POLICY.md: measured and reported, no routing effect). */
	latency: { targetSeconds: number | null; timedCalls: number; medianCallSeconds: number | null; callsOverTarget: number | null };
	/** Configuration A's model: the policy's highest tier. */
	pinnedModel: string;
	/** ESTIMATE: the same calls, all on pinnedModel. See pinnedEstimateUsd. */
	pinnedEstimateUsd: number | null;
	pinnedEstimateNote: string;
}

/**
 * ESTIMATE of what the same calls would have cost on one model. Same input and output token
 * counts per call (a different model would not produce the same session, so this is only a
 * yardstick). Cache: the previous call's whole prompt is assumed cached if it came within the
 * model's cache lifetime, as a session pinned to one model would have it.
 */
export function pinnedEstimateUsd(calls: CallUsage[], price: ModelPrice): number {
	let total = 0;
	let prevTokens = 0;
	let prevAt: number | null = null;
	for (const c of calls) {
		const tokens = Math.max(0, c.input) + Math.max(0, c.cacheRead) + Math.max(0, c.cacheWrite);
		const warm = prevAt !== null && (c.at - prevAt) / 1000 <= price.cacheTtlSeconds;
		total += requestInputUsd(price, warm ? Math.min(prevTokens, tokens) : 0, tokens) + Math.max(0, c.output) * price.output * PER_TOKEN;
		prevTokens = tokens;
		prevAt = c.at;
	}
	return total;
}

/** Median of the calls' durations in seconds, how many were timed, and how many went over the target. */
export function latencyOf(calls: CallUsage[], targetSeconds: number | null): TaskReceipt["latency"] {
	const secs = calls.map((c) => c.durationMs).filter((d): d is number => typeof d === "number" && Number.isFinite(d) && d >= 0).map((d) => d / 1000).sort((a, b) => a - b);
	const n = secs.length;
	const median = n === 0 ? null : n % 2 ? secs[(n - 1) / 2] : (secs[n / 2 - 1] + secs[n / 2]) / 2;
	return { targetSeconds, timedCalls: n, medianCallSeconds: median, callsOverTarget: targetSeconds === null ? null : secs.filter((s) => s > targetSeconds).length };
}

export function taskReceipt(calls: CallUsage[], prices: Record<string, ModelPrice>, policy: Pick<Policy, "tiers"> & Partial<Pick<Policy, "latencyTargetSeconds">>): TaskReceipt {
	const models: TaskReceipt["models"] = {};
	const tokens = { uncachedInput: 0, cachedInput: 0, cacheWrite: 0, output: 0 };
	let costUsd = 0;
	let switches = 0;
	calls.forEach((c, i) => {
		const cost = listCostUsd(c, prices);
		costUsd += cost;
		const m = (models[c.model] ??= { calls: 0, costUsd: 0 });
		m.calls += 1;
		m.costUsd += cost;
		tokens.uncachedInput += Math.max(0, c.input);
		tokens.cachedInput += Math.max(0, c.cacheRead);
		tokens.cacheWrite += Math.max(0, c.cacheWrite);
		tokens.output += Math.max(0, c.output);
		if (i > 0 && calls[i - 1].model !== c.model) switches += 1;
	});
	const allInput = tokens.uncachedInput + tokens.cachedInput + tokens.cacheWrite;
	const pinnedModel = policy.tiers[policy.tiers.length - 1].model;
	let pinned: number | null = null;
	try {
		pinned = pinnedEstimateUsd(calls, priceOf(prices, pinnedModel));
	} catch {
		pinned = null;
	}
	return {
		calls: calls.length,
		switches,
		models,
		costUsd,
		tokens,
		cacheHitRate: allInput > 0 ? tokens.cachedInput / allInput : null,
		latency: latencyOf(calls, policy.latencyTargetSeconds ?? null),
		pinnedModel,
		pinnedEstimateUsd: pinned,
		pinnedEstimateNote: "estimate: same token counts per call on the pinned model, previous prompt cached if within its cache lifetime",
	};
}

export function receiptText(r: TaskReceipt): string {
	const pct = (x: number | null) => (x === null ? "n/a" : `${Math.round(x * 100)}%`);
	const mix = Object.entries(r.models)
		.map(([m, v]) => `${short(m)} ${v.calls} calls $${v.costUsd.toFixed(4)}`)
		.join("; ");
	const lines = [
		`Copperline receipt: ${r.calls} model calls, ${r.switches} model switches`,
		`model mix: ${mix || "none"}`,
		`cost: $${r.costUsd.toFixed(4)} at list prices; cache hit rate ${pct(r.cacheHitRate)}` +
			` (cached ${r.tokens.cachedInput}, uncached ${r.tokens.uncachedInput}, cache writes ${r.tokens.cacheWrite}, output ${r.tokens.output} tokens)`,
		r.latency.medianCallSeconds === null
			? "call time: not reported"
			: `call time: median ${r.latency.medianCallSeconds.toFixed(1)} s over ${r.latency.timedCalls} calls` +
				(r.latency.targetSeconds === null ? "" : `; ${r.latency.callsOverTarget} over the ${r.latency.targetSeconds} s target`) +
				" (includes any wait for the request pacer)",
		r.pinnedEstimateUsd === null
			? `staying pinned to ${short(r.pinnedModel)}: no price known`
			: `ESTIMATE, staying pinned to ${short(r.pinnedModel)} (configuration A): $${r.pinnedEstimateUsd.toFixed(4)} (${r.pinnedEstimateNote})`,
	];
	return lines.join("\n");
}
