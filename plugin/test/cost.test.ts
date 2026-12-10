import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateSwitch, type ModelPrice } from "../src/cost.ts";

// Prices shaped like the brief's example ("Prompt caching prices A"): cache read 0.05 x input,
// cache write 1.25 x input, the cheap model at one fifth of the frontier price.
const frontier: ModelPrice = { input: 5, output: 25, cacheRead: 0.25, cacheWriteMultiplier: 1.25, cacheTtlSeconds: 300, minCacheTokens: 1024, effortChangeResetsCache: true, uncachedTailTokens: 0 };
const cheap: ModelPrice = { input: 1, output: 5, cacheRead: 0.05, cacheWriteMultiplier: 1.25, cacheTtlSeconds: 300, minCacheTokens: 1024, effortChangeResetsCache: true, uncachedTailTokens: 0 };
const noReset: ModelPrice = { ...cheap, effortChangeResetsCache: false };
const prices = { "a/frontier": frontier, "b/cheap": cheap, "c/noreset": noReset };
const F = { model: "a/frontier", effort: "medium" } as const;
const C = { model: "b/cheap", effort: "medium" } as const;

const base = { prefixTokens: 60_000, newTokens: 0, expectedOutputTokens: 0, secondsSinceLastCall: 10, compactedSinceLastCall: false, prices };

test("brief's 60k example: staying costs 3,000 token-equivalents, switching 15,000 (5x dearer)", () => {
	const e = estimateSwitch({ ...base, current: F, candidate: C });
	assert.equal(e.cacheWarm, true);
	const tokenEquivalents = (usd: number) => (usd / frontier.input) * 1_000_000;
	assert.ok(Math.abs(tokenEquivalents(e.stayUsd) - 3_000) < 1e-6);
	assert.ok(Math.abs(tokenEquivalents(e.switchUsd) - 15_000) < 1e-6);
	assert.ok(Math.abs(e.switchUsd / e.stayUsd - 5) < 1e-9);
	// The switch pays back over later calls: extra 0.06 $ / saving 0.012 $ per call = 5 calls.
	assert.equal(e.paybackCalls, 5);
});

test("after an idle gap longer than the cache lifetime, staying is cold too", () => {
	const e = estimateSwitch({ ...base, secondsSinceLastCall: 301, current: F, candidate: C });
	assert.equal(e.cacheWarm, false);
	assert.match(e.coldReason!, /idle/);
	assert.ok(e.switchUsd < e.stayUsd);
	assert.equal(e.paybackCalls, 0);
});

test("a compaction is a cache reset", () => {
	const e = estimateSwitch({ ...base, compactedSinceLastCall: true, current: F, candidate: C });
	assert.equal(e.cacheWarm, false);
	assert.match(e.coldReason!, /compaction/);
});

test("first call is always cold", () => {
	const e = estimateSwitch({ ...base, secondsSinceLastCall: null, current: F, candidate: F });
	assert.equal(e.coldReason, "first call");
});

test("effort change keeps the cache only where the provider says so", () => {
	const resets = estimateSwitch({ ...base, current: C, candidate: { ...C, effort: "high" } });
	assert.ok(resets.switchUsd > resets.stayUsd, "provider that resets: effort change costs a cache write");
	const N = { model: "c/noreset", effort: "medium" } as const;
	const keeps = estimateSwitch({ ...base, current: N, candidate: { ...N, effort: "high" } });
	assert.equal(keeps.switchUsd, keeps.stayUsd);
});

test("switching to a model that is not cheaper per call never pays back", () => {
	const e = estimateSwitch({ ...base, current: C, candidate: F });
	assert.equal(e.paybackCalls, "never"); // a word, so it survives JSON (review 2 #9)
});

test("#4 a prefix below the cache minimum is never priced at cache rates", () => {
	const e = estimateSwitch({ ...base, prefixTokens: 500, current: F, candidate: C });
	// 500 tokens < 1,024 minimum: plain input price on every call, no read discount, no write surcharge.
	assert.ok(Math.abs(e.stayUsd - 500 * frontier.input / 1e6) < 1e-12);
	assert.ok(Math.abs(e.switchUsd - 500 * cheap.input / 1e6) < 1e-12);
	assert.ok(Math.abs(e.switchWarmPerCallUsd - 500 * cheap.input / 1e6) < 1e-12);
});

// ---- accounting and robustness ----

import { listCostUsd, MAX_TOKENS, requestInputUsd } from "../src/cost.ts";

test("a past call is priced from Pi's token split (input excludes cache reads and writes)", () => {
	const call = { at: 1, model: "a/frontier", input: 2_000, output: 1_000, cacheRead: 50_000, cacheWrite: 8_000, piCostUsd: 99 };
	const expected = (2_000 * 5 + 50_000 * 0.25 + 8_000 * 5 * 1.25 + 1_000 * 25) / 1e6;
	assert.ok(Math.abs(listCostUsd(call, prices) - expected) < 1e-12);
	// A model missing from prices.yaml falls back to Pi's own figure; names like __proto__ are not prices.
	assert.equal(listCostUsd({ ...call, model: "x/unknown" }, prices), 99);
	assert.equal(listCostUsd({ ...call, model: "__proto__" }, prices), 99);
});

test("the uncached tail of a cached prefix is billed at the input price", () => {
	const tail: ModelPrice = { ...frontier, uncachedTailTokens: 2_000 };
	const usd = requestInputUsd(tail, 60_000, 60_000);
	assert.ok(Math.abs(usd - (58_000 * 0.25 + 2_000 * 5) / 1e6) < 1e-12);
});

test("bad or absurd token counts give finite, non-negative costs", () => {
	for (const n of [NaN, -1, Infinity, -Infinity, 1e300, Number.MAX_VALUE, "7" as never, null as never]) {
		const e = estimateSwitch({ ...base, prefixTokens: n, newTokens: n, expectedOutputTokens: n, current: F, candidate: C });
		for (const v of [e.stayUsd, e.switchUsd, e.stayWarmPerCallUsd, e.switchWarmPerCallUsd]) assert.ok(Number.isFinite(v) && v >= 0, `${n}: ${v}`);
		assert.ok(e.paybackCalls === "never" || Number.isFinite(e.paybackCalls));
		const c = listCostUsd({ at: 1, model: "a/frontier", input: n, output: n, cacheRead: n, cacheWrite: n, piCostUsd: n }, prices);
		assert.ok(Number.isFinite(c) && c >= 0);
	}
	assert.equal(MAX_TOKENS, 1e12);
});

test("an unknown model in a switch estimate is a clear error, not a NaN", () => {
	assert.throws(() => estimateSwitch({ ...base, current: F, candidate: { model: "x/none", effort: "low" } }), /No price for model "x\/none"/);
});

test("R4-5 a switch that is cheaper only for the next call (our cache went cold) never pays back", () => {
	// Current model: cheap cache reads, cold now. Candidate: cheaper input, dearer cache reads.
	const cur: ModelPrice = { ...frontier, cacheRead: 0.05 };
	const cand: ModelPrice = { ...cheap, input: 2, cacheRead: 1.5 };
	const pr = { "a/cur": cur, "b/cand": cand };
	const e = estimateSwitch({ ...base, prices: pr, secondsSinceLastCall: 301, current: { model: "a/cur", effort: "medium" }, candidate: { model: "b/cand", effort: "medium" } });
	assert.ok(e.switchUsd < e.stayUsd, "the next call alone is cheaper");
	assert.ok(e.switchWarmPerCallUsd > e.stayWarmPerCallUsd, "every later call is dearer");
	assert.equal(e.paybackCalls, "never");
});

test("switching BACK to a model used recently reads its last prompt from its cache (tuning set 1, experiments/estimate-check/)", async () => {
	const { estimateSwitch } = await import("../src/cost.ts");
	const { real } = await import("./helpers.ts");
	const [t1, , t3] = real.policy.tiers;
	const base = { prefixTokens: 49_000, newTokens: 600, expectedOutputTokens: 200, secondsSinceLastCall: 5, compactedSinceLastCall: false, current: t3, candidate: t1, prices: real.prices };
	const cold = estimateSwitch(base);
	assert.equal(cold.switchCachedTokens, 0, "never used: nothing cached");
	const back = estimateSwitch({ ...base, candidateLastCall: { secondsAgo: 30, promptTokens: 44_000 } });
	assert.equal(back.switchCachedTokens, 44_000);
	assert.ok(back.switchUsd < cold.switchUsd);
	const tooOld = estimateSwitch({ ...base, candidateLastCall: { secondsAgo: real.prices[t1.model].cacheTtlSeconds + 1, promptTokens: 44_000 } });
	assert.equal(tooOld.switchCachedTokens, 0, "past its cache lifetime");
	const bigger = estimateSwitch({ ...base, candidateLastCall: { secondsAgo: 1, promptTokens: 10_000_000 } });
	assert.equal(bigger.switchCachedTokens, 49_600, "never more than the whole prompt");
});

test("features: each model's last call, forgotten after a compaction", async () => {
	const { buildFeatures } = await import("../src/features.ts");
	const ans = (model: string, at: number, input: number) => ({ role: "assistant", provider: "p", model, timestamp: at, usage: { input, output: 1, cacheRead: 0, cacheWrite: 0 }, content: [{ type: "text", text: "x" }] });
	const msgs: unknown[] = [{ role: "user", content: "go", timestamp: 0 }, ans("a", 1000, 100), ans("b", 2000, 200), ans("a", 3000, 300)];
	const f = buildFeatures(msgs, { windowCalls: 8, workspaceRoot: null, nowMs: 5000 });
	assert.deepEqual(f.lastCallByModel, { "p/a": { secondsAgo: 2, promptTokens: 300 }, "p/b": { secondsAgo: 3, promptTokens: 200 } });
	const g = buildFeatures([...msgs.slice(0, 3), { role: "compactionSummary", summary: "s", timestamp: 2500 }, msgs[3]], { windowCalls: 8, workspaceRoot: null, nowMs: 5000 });
	assert.deepEqual(g.lastCallByModel, { "p/a": { secondsAgo: 2, promptTokens: 300 } }, "b's prompt is gone with the compaction");
});

test("compaction is a cache reset even though Pi keeps recent answers AFTER the summary (experiments/compaction/)", async () => {
	const { buildFeatures } = await import("../src/features.ts");
	const ans = (at: number, input: number) => ({ role: "assistant", provider: "p", model: "m", timestamp: at, usage: { input, output: 10, cacheRead: 0, cacheWrite: 0 }, content: [{ type: "text", text: "x" }] });
	// What Pi sends after a compaction at t=5000: the summary first, then the kept messages (older answers).
	const after = [{ role: "compactionSummary", summary: "what happened so far", tokensBefore: 19_000, timestamp: 5000 }, ans(3000, 9000), { role: "toolResult", toolCallId: "a", content: "ok", timestamp: 3100 }];
	const f = buildFeatures(after, { windowCalls: 8, workspaceRoot: null, nowMs: 6000 });
	assert.equal(f.compactedSinceLastCall, true);
	assert.equal(f.prefixTokens, 0, "nothing of the old request is cached");
	// The next call after that one: its answer is newer than the summary, so the cache is warm again.
	const later = [...after, ans(6000, 2000)];
	const g = buildFeatures(later, { windowCalls: 8, workspaceRoot: null, nowMs: 7000 });
	assert.equal(g.compactedSinceLastCall, false);
	assert.equal(g.prefixTokens, 2000);
});

test("compaction is seen in the form the router really receives: a user message with Pi's summary prefix", async () => {
	const { buildFeatures, COMPACTION_SUMMARY_PREFIX } = await import("../src/features.ts");
	const ans = (at: number, input: number) => ({ role: "assistant", provider: "p", model: "m", timestamp: at, usage: { input, output: 10, cacheRead: 0, cacheWrite: 0 }, content: [{ type: "text", text: "x" }] });
	const summary = { role: "user", content: [{ type: "text", text: `${COMPACTION_SUMMARY_PREFIX}\n\n<summary>\nwhat happened\n</summary>` }], timestamp: 5000 };
	const f = buildFeatures([summary, ans(3000, 9000), { role: "toolResult", toolCallId: "a", content: "ok", timestamp: 3100 }], { windowCalls: 8, workspaceRoot: null, nowMs: 6000 });
	assert.equal(f.compactedSinceLastCall, true);
	assert.equal(f.prefixTokens, 0);
	const plain = { role: "user", content: [{ type: "text", text: "Fix the bug in auth/tokens.py" }], timestamp: 5000 };
	assert.equal(buildFeatures([plain, ans(3000, 9000)], { windowCalls: 8, workspaceRoot: null, nowMs: 6000 }).compactedSinceLastCall, false, "an ordinary user message is not a compaction");
});

test("Pi routes before it compacts: the call after the compaction is marked on the next decision", async () => {
	const { buildFeatures, COMPACTION_SUMMARY_PREFIX } = await import("../src/features.ts");
	const ans = (at: number, input: number) => ({ role: "assistant", provider: "p", model: "m", timestamp: at, usage: { input, output: 10, cacheRead: 0, cacheWrite: 0 }, content: [{ type: "text", text: "x" }] });
	const summary = { role: "user", content: [{ type: "text", text: `${COMPACTION_SUMMARY_PREFIX}\n<summary>s</summary>` }], timestamp: 5000 };
	// Kept answer (3000), the summary (5000), then the first call after the compaction (5002).
	const f = buildFeatures([summary, ans(3000, 9000), ans(5002, 7817)], { windowCalls: 8, workspaceRoot: null, nowMs: 6000 });
	assert.equal(f.compactedSinceLastCall, false, "the last call already ran on the compacted context: warm again");
	assert.equal(f.compactedBeforeLastCall, true);
	assert.equal(f.prefixTokens, 7817);
	const g = buildFeatures([summary, ans(3000, 9000), ans(5002, 7817), ans(5100, 8047)], { windowCalls: 8, workspaceRoot: null, nowMs: 6000 });
	assert.equal(g.compactedBeforeLastCall, false, "only the first call after it");
});
