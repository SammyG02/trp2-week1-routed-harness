// The Pi extension (index.ts) and the features builder (features.ts), with a fake Pi: no model is
// called. Checks what Pi would see: the model returned for each kind of request, the state, the
// trace file, and the /route command.

import { strict as assert } from "node:assert";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import copperline, { receipt, splitModel, type PiLike } from "../src/index.ts";
import { buildFeatures } from "../src/features.ts";
import { explainDecision, pinnedEstimateUsd, taskReceipt, receiptText } from "../src/receipt.ts";
import { priceOf } from "../src/cost.ts";
import { assertPlainJson, live as real } from "./helpers.ts";

type Route = Parameters<PiLike["registerVirtualModel"]>[0]["route"];

function fakePi(opts: { off?: boolean; entries?: unknown[] } = {}) {
	const dir = mkdtempSync(join(tmpdir(), "copperline-trace-"));
	process.env.COPPERLINE_TRACE_DIR = dir;
	if (opts.off) process.env.COPPERLINE_OFF = "1";
	else delete process.env.COPPERLINE_OFF;
	let route: Route | null = null;
	let handler: ((args: string, ctx: { ui: { notify(t: string, l: string): void } }) => unknown) | null = null;
	const events: Record<string, (e: unknown, ctx: never) => unknown> = {};
	const pi: PiLike = {
		on(name, h) {
			events[name] = h as (e: unknown, ctx: never) => unknown;
		},
		registerVirtualModel(def) {
			route = def.route;
		},
		registerCommand(_name, def) {
			handler = def.handler as typeof handler;
		},
	};
	copperline(pi);
	const ctx = {
		cwd: "/testbed",
		modelRegistry: { find: (provider: string, id: string) => ({ provider, id }) },
		sessionManager: { getSessionId: () => "s1", getEntries: () => opts.entries ?? [] },
	};
	const notes: string[] = [];
	return {
		route: (req: Parameters<Route>[0]) => route!(req, ctx),
		command: (args: string) => handler!(args, { ui: { notify: (t: string) => void notes.push(t) } }),
		notes,
		events: () => Object.keys(events),
		emit: (name: string) => events[name]?.({}, { ...ctx, ui: { notify: (t: string) => void notes.push(t) } } as never),
		trace: () => {
			const f = join(dir, "s1.jsonl");
			return existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
		},
	};
}

const tier = (n: number) => splitModel(real.policy.tiers[n - 1].model);
const user = (text: string) => ({ role: "user", content: text, timestamp: 1_000 });

test("X1 first call: start tier, plugin_loaded then a decision in the trace, state is plain JSON", async () => {
	const p = fakePi();
	const r = await p.route({ reason: "user", messages: [user("Fix the date parsing bug.")] });
	assert.deepEqual(r.model, tier(real.policy.startTier));
	assertPlainJson(r.state, "state");
	const t = p.trace();
	assert.equal(t[0].type, "plugin_loaded");
	assert.equal(t[0].policyVersion, real.policy.version);
	assert.equal(t[1].type, "decision");
	assert.ok(t[1].rulesFired.includes("START-TIER"));
});

test("X2 a session that names auth/ goes to the floor tier, whatever the start tier", async () => {
	const p = fakePi();
	const msgs = [
		user("Fix the login bug."),
		{ role: "assistant", provider: "google", model: "x", content: [{ type: "toolCall", id: "c1", name: "read", arguments: { path: "app/auth/views.py" } }], usage: { input: 100, output: 10, cacheRead: 0, cacheWrite: 0 }, timestamp: 2_000 },
		{ role: "toolResult", toolCallId: "c1", toolName: "read", content: [{ type: "text", text: "..." }], isError: false, timestamp: 2_001 },
	];
	const r = await p.route({ reason: "continuation", messages: msgs, state: undefined });
	const floor = real.policy.floors.find((f) => f.id === "FLOOR-PAYMENTS-AUTH")!;
	assert.deepEqual(r.model, tier(floor.minTier));
	assert.ok(p.trace().at(-1).rulesFired.includes("FLOOR-PAYMENTS-AUTH"));
});

test("X3 retry stays on the failed model and keeps the state; direct keeps the model in use", async () => {
	const p = fakePi();
	const st = { tier: 2 };
	const failed = { model: { provider: "openrouter", id: "openai/gpt-oss-120b" }, thinkingLevel: "medium" };
	const r = await p.route({ reason: "retry", failed, state: st, messages: [user("x")] });
	assert.deepEqual(r.model, failed.model);
	assert.equal(r.state, st);
	const prev = { model: { provider: "google", id: "gemini-3.5-flash-lite" }, thinkingLevel: "low" };
	const d = await p.route({ reason: "direct", previous: prev, messages: [user("x")] });
	assert.deepEqual(d.model, prev.model);
	assert.equal(d.state, undefined);
});

test("X7 context integrity: routing never changes what Pi sends, only which model sends it", async () => {
	const p = fakePi();
	// Only agent_settled (the receipt) is subscribed; no handler that could rewrite a request (e.g. Pi's "context").
	assert.deepEqual(p.events(), ["agent_settled"]);
	const msgs = [
		user("Fix the date parsing bug in auth/tokens.py."),
		{ role: "assistant", provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", content: [{ type: "thinking", thinking: "look first" }, { type: "toolCall", id: "c1", name: "bash", arguments: { command: "pytest -x" } }], usage: { input: 900, output: 40, cacheRead: 0, cacheWrite: 0 }, timestamp: 2_000 },
		{ role: "toolResult", toolCallId: "c1", toolName: "bash", content: [{ type: "text", text: "1 failed\nCommand exited with code 1" }], isError: true, timestamp: 2_001 },
	];
	const before = structuredClone(msgs);
	const prev = { model: tier(1), thinkingLevel: "low" };
	let state: unknown;
	for (const reason of ["user", "continuation", "continuation", "direct"] as const) {
		const r = await p.route({ reason, messages: msgs, state, previous: prev });
		assert.deepEqual(msgs, before, `${reason}: the messages were changed`);
		assert.deepEqual(Object.keys(r).filter((k) => !["model", "thinkingLevel", "state"].includes(k)), [], `${reason}: route returned more than a model choice`);
		state = r.state ?? state;
	}
});

test("X4 /route off keeps the model in use; /route on routes again; /route prints a receipt", async () => {
	const p = fakePi();
	await p.route({ reason: "user", messages: [user("x")] });
	await p.command("");
	assert.match(p.notes.at(-1)!, /^Latest routing decisions/);
	assert.match(p.notes.at(-1)!, /Call 0: started on tier \d/);
	assert.match(p.notes.at(-1)!, /START-TIER: first call of the task/);
	assert.match(p.notes.at(-1)!, /Copperline receipt: /);
	await p.command("off");
	const prev = { model: { provider: "google", id: "gemini-3.5-flash-lite" }, thinkingLevel: "low" };
	const r = await p.route({ reason: "user", previous: prev, messages: [user("Fix the login bug in auth/views.py")] });
	assert.deepEqual(r.model, prev.model);
	assert.deepEqual(p.trace().at(-1).rulesFired, ["ROUTER-OFF"]);
	await p.command("on");
	const r2 = await p.route({ reason: "user", previous: prev, messages: [user("x")] });
	assert.notEqual(p.trace().at(-1).rulesFired[0], "ROUTER-OFF");
	assert.ok(r2.model);
});

test("X5 COPPERLINE_OFF=1 starts with routing off", async () => {
	const p = fakePi({ off: true });
	const r = await p.route({ reason: "user", messages: [user("x")] });
	assert.deepEqual(r.model, tier(real.policy.startTier));
	assert.deepEqual(p.trace().at(-1).rulesFired, ["ROUTER-OFF"]);
	delete process.env.COPPERLINE_OFF;
});

test("X6 receipt names the model, the rules and the engine", () => {
	const p = fakePi();
	void p;
	const text = receipt({
		policyVersion: "0.2.0", engine: "rules", advice: { tier: 1, confidence: 0.7, reason: "calm" }, fromTier: 2, tier: 1,
		choice: real.policy.tiers[0], switched: true, rulesFired: ["DOWN-CALM-AND-PAYS"], considered: null, estimates: [], costSoFarUsd: 0.01, otherSpendUsd: 0, floorTier: 1,
		nextState: { tier: 1, calmCalls: 0, callsSinceSwitch: 0, floorTier: 1, floorIds: [], costSoFarUsd: 0.01, costCountedThrough: 1, stepUpAt: -1 },
	});
	assert.match(text, /tier 1 \(was 2\)/);
	assert.match(text, /DOWN-CALM-AND-PAYS/);
	assert.match(text, /engine rules: tier 1/);
});

test("F1 features: cache prefix from the last answer's usage, new tokens after it, compaction makes it cold", () => {
	const answer = { role: "assistant", provider: "google", model: "x", content: [{ type: "text", text: "ok" }], usage: { input: 1_000, output: 200, cacheRead: 9_000, cacheWrite: 0 }, timestamp: 5_000 };
	const after = { role: "user", content: "x".repeat(400), timestamp: 6_000 };
	const f = buildFeatures([user("task"), answer, after], { windowCalls: 8, workspaceRoot: null, nowMs: 8_000 });
	assert.equal(f.prefixTokens, 10_000);
	assert.equal(f.newTokens, 200 + 100);
	assert.equal(f.secondsSinceLastCall, 3);
	assert.equal(f.compactedSinceLastCall, false);
	const c = buildFeatures([user("task"), answer, { role: "compactionSummary", summary: "s".repeat(40), tokensBefore: 9, timestamp: 7_000 }], { windowCalls: 8, workspaceRoot: null, nowMs: 8_000 });
	assert.equal(c.compactedSinceLastCall, true);
	assert.equal(c.prefixTokens, 0);
	const first = buildFeatures([user("y".repeat(40))], { windowCalls: 8, workspaceRoot: null, nowMs: 8_000 });
	assert.equal(first.prefixTokens, 0);
	assert.equal(first.secondsSinceLastCall, null);
	assert.equal(first.newTokens, 10);
});

// ---- receipts and plain words ----
const hydrogen = "openrouter/google/gemini-4-hydrogen";
const oss = "openrouter/openai/gpt-oss-120b";
const calls = [
	{ at: 0, model: oss, input: 10_000, output: 100, cacheRead: 0, cacheWrite: 0, piCostUsd: 0 },
	{ at: 10_000, model: hydrogen, input: 1_000, output: 100, cacheRead: 10_000, cacheWrite: 0, piCostUsd: 0 },
];

test("R1 pinned-to-A estimate by hand: cold first call, then the previous prompt read from cache", () => {
	const p = priceOf(real.prices, hydrogen);
	// call 1: 10,000 x 1.50 + 100 x 7.50 = 15,750 micro-$
	// call 2: 11,000 tokens, 10,000 cached, 2,050 of them in the uncached tail:
	//         7,950 x 0.075 + 2,050 x 1.50 + 1,000 x 1.50 + 100 x 7.50 = 5,921.25 micro-$
	assert.ok(Math.abs(pinnedEstimateUsd(calls, p) - 0.02167125) < 1e-12);
	// a gap longer than the cache lifetime makes call 2 cold: 11,000 x 1.50 + 750 = 17,250
	const late = [calls[0], { ...calls[1], at: (p.cacheTtlSeconds + 1) * 1000 }];
	assert.ok(Math.abs(pinnedEstimateUsd(late, p) - (0.01575 + 0.01725)) < 1e-12);
});

test("R2 task receipt: model mix, switches, cache hit rate, labelled estimate", () => {
	const r = taskReceipt(calls, real.prices, real.policy);
	assert.equal(r.calls, 2);
	assert.equal(r.switches, 1);
	assert.deepEqual(Object.keys(r.models).sort(), [hydrogen, oss].sort());
	assert.ok(Math.abs(r.cacheHitRate! - 10_000 / 21_000) < 1e-12);
	assert.equal(r.pinnedModel, real.policy.tiers.at(-1)!.model);
	const text = receiptText(r);
	assert.match(text, /2 model calls, 1 model switches/);
	assert.match(text, /cache hit rate 48%/);
	assert.match(text, /ESTIMATE, staying pinned to/);
});

test("R3 plain words use the policy's why for its own rules and say when a switch was priced", () => {
	const est = { cacheWarm: true, coldReason: null, stayUsd: 0.001, switchUsd: 0.03, switchCachedTokens: 0, stayWarmPerCallUsd: 0.001, switchWarmPerCallUsd: 0.004, paybackCalls: "never" as const };
	const text = explainDecision(
		{
			policyVersion: "0.3.0", engine: "rules", advice: null, fromTier: 1, tier: 2, choice: real.policy.tiers[1], switched: true,
			rulesFired: ["FLOOR-PAYMENTS-AUTH"], considered: { tier: 2, choice: real.policy.tiers[1], estimate: est }, estimates: [{ tier: 2, choice: real.policy.tiers[1], estimate: est }], costSoFarUsd: 0.002, otherSpendUsd: 0, floorTier: 2,
			nextState: { tier: 2, calmCalls: 0, callsSinceSwitch: 0, floorTier: 2, floorIds: ["FLOOR-PAYMENTS-AUTH"], costSoFarUsd: 0.002, costCountedThrough: 1, stepUpAt: -1 },
		},
		3,
		real.policy,
	);
	assert.match(text, /Call 3: stepped UP from tier 1 to 2/);
	assert.match(text, /FLOOR-PAYMENTS-AUTH: Mistakes in payments or login code/);
	assert.match(text, /\$0\.0010 if it stays, \$0\.0300 on tier 2 \(cache warm\); never pays back/);
});

test("R4 the trace records the previous call's reported usage, and agent_settled writes the receipt", async () => {
	const answer = { role: "assistant", provider: "openrouter", model: "openai/gpt-oss-120b", content: [{ type: "text", text: "ok" }], usage: { input: 1_000, output: 50, cacheRead: 4_000, cacheWrite: 0 }, timestamp: 5_000 };
	const msgs = [user("Fix the date parsing bug."), answer, user("go on")];
	const p = fakePi({ entries: msgs.map((m) => ({ type: "message", message: m })) });
	await p.route({ reason: "user", messages: msgs });
	const d = p.trace().at(-1);
	assert.equal(d.previousCallUsage.model, oss);
	assert.equal(d.previousCallUsage.cacheRead, 4_000);
	assert.ok(d.previousCallUsage.listCostUsd > 0);
	await p.emit("agent_settled");
	const r = p.trace().at(-1);
	assert.equal(r.type, "receipt");
	assert.equal(r.calls, 1);
	assert.ok(typeof r.pinnedEstimateUsd === "number");
	assert.match(p.notes.at(-1)!, /^Copperline receipt: 1 model calls/);
});
