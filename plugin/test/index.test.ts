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
import { assertPlainJson, real } from "./helpers.ts";

type Route = Parameters<PiLike["registerVirtualModel"]>[0]["route"];

function fakePi(opts: { off?: boolean } = {}) {
	const dir = mkdtempSync(join(tmpdir(), "copperline-trace-"));
	process.env.COPPERLINE_TRACE_DIR = dir;
	if (opts.off) process.env.COPPERLINE_OFF = "1";
	else delete process.env.COPPERLINE_OFF;
	let route: Route | null = null;
	let handler: ((args: string, ctx: { ui: { notify(t: string, l: string): void } }) => unknown) | null = null;
	const pi: PiLike = {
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
		sessionManager: { getSessionId: () => "s1" },
	};
	const notes: string[] = [];
	return {
		route: (req: Parameters<Route>[0]) => route!(req, ctx),
		command: (args: string) => handler!(args, { ui: { notify: (t: string) => void notes.push(t) } }),
		notes,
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
	assert.deepEqual(r.model, tier(3));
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

test("X4 /route off keeps the model in use; /route on routes again; /route prints a receipt", async () => {
	const p = fakePi();
	await p.route({ reason: "user", messages: [user("x")] });
	await p.command("");
	assert.match(p.notes.at(-1)!, /^copperline\/auto → /);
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
		choice: real.policy.tiers[0], switched: true, rulesFired: ["DOWN-CALM-AND-PAYS"], considered: null, costSoFarUsd: 0.01, floorTier: 1,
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
