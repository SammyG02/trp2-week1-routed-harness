// Property tests: thousands of random policies, sessions, saved states and inputs, checking the
// promises the router makes on EVERY decision, not just on hand-picked examples. Random numbers are
// seeded: a failure message names the seed, so it can be replayed exactly.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BUILT_IN_RULES, decide, floorFor, NEVER_SWITCHED, parsePolicy, parsePrices, type Decision, type Policy } from "../src/policy.ts";
import { computeSignals, signalValue } from "../src/signals.ts";
import { SIGNAL_NAMES, type CallUsage, type EngineAdvice, type Evidence, type SessionFeatures, type SignalName } from "../src/types.ts";
import { assertPlainJson, policyPath, pricesPath, rng } from "./helpers.ts";

const EFFORTS = ["off", "minimal", "low", "medium", "high", "xhigh"];
const PATHS = ["src/a.py", "payments/ledger.py", "lib/auth/token.py", "auth", "docs/", "src/oauth/x.py", "payments", "./auth/x", "/testbed/payments/y.py", "tests/test_a.py", "", "x".repeat(5000)];

/** A random valid policy (as YAML, so parsePolicy is exercised too) and prices for its models. */
function randomPolicy(r: ReturnType<typeof rng>): { policy: Policy; prices: ReturnType<typeof parsePrices>; text: string } {
	const n = r.int(1, 5);
	const tiers = Array.from({ length: n }, (_, i) => {
		const sameModel = i > 0 && r.chance(0.2); // sometimes the same model at another effort
		return { model: sameModel ? `p/m${i - 1}` : `p/m${i}`, effort: EFFORTS[(i + r.int(0, 2)) % EFFORTS.length] };
	});
	// Keep tier choices distinct.
	const seen = new Set<string>();
	for (const [i, t] of tiers.entries()) {
		while (seen.has(`${t.model} ${t.effort}`)) t.effort = EFFORTS[(EFFORTS.indexOf(t.effort) + 1) % EFFORTS.length];
		if (seen.size === EFFORTS.length * n) throw new Error("unreachable");
		seen.add(`${t.model} ${t.effort}`);
		void i;
	}
	const ids = ["A-ONE", "B-TWO", "C-THREE", "D-FOUR", "E-FIVE", "F-SIX", "G-SEVEN", "H-EIGHT", "I-NINE"];
	let next = 0;
	const floors = Array.from({ length: r.int(1, 3) }, () => `  - {id: ${ids[next++]}, paths: [${JSON.stringify(r.pick(["payments/**", "**/payments/**", "auth/**", "**/auth/**", "docs/**", "*.md"]))}], min_tier: ${r.int(1, n)}}`);
	const ups = Array.from({ length: r.int(0, 4) }, () => `  - {id: ${ids[next++]}, signal: ${r.pick(SIGNAL_NAMES)}, at_least: ${r.int(1, 4)}}`);
	const text = [
		`version: "${r.int(0, 9)}.${r.int(0, 9)}"`,
		"tiers:",
		...tiers.map((t, i) => `  ${i + 1}: {model: ${t.model}, effort: ${t.effort}}`),
		`start_tier: ${r.int(1, n)}`,
		`cost_ceiling_per_task_usd: ${r.pick([0, 0.001, 0.05, 1, 100])}`,
		`latency_target_seconds: ${r.pick([1, 60, 0.5])}`,
		`signal_window_calls: ${r.int(1, 10)}`,
		`engine: {name: ${r.pick(["rules", "jev"])}, model: openrouter/typesafe/jev-1.14, min_confidence: ${r.pick([0, 0.3, 0.6, 1])}}`,
		floors.length ? "floors:\n" + floors.join("\n") : "",
		ups.length ? "step_up:\n" + ups.join("\n") : "",
		r.chance(0.8) ? `step_down: [{id: DOWN, calm_calls_at_least: ${r.int(0, 8)}, pays_back_within_calls: ${r.int(0, 10)}}]` : "",
		r.chance(0.8) ? `no_switch: [{id: HOLD, min_calls_between_switches: ${r.int(0, 5)}}]` : "",
	].join("\n");
	const models = [...new Set(tiers.map((t) => t.model))];
	const pricesText =
		"models:\n" +
		models
			.map(
				(m) =>
					`  ${m}: {input: ${r.pick([0, 0.1, 1, 15])}, output: ${r.pick([0, 0.5, 5, 75])}, cache_read: ${r.pick([0, 0.01, 0.5])}, cache_write_multiplier: ${r.pick([1, 1.25, 2])}, cache_ttl_seconds: ${r.pick([0, 300, 3600])}, min_cache_tokens: ${r.pick([0, 1024, 4096])}, effort_change_resets_cache: ${r.chance(0.5)}, uncached_tail_tokens: ${r.pick([0, 2050])}}`,
			)
			.join("\n");
	return { policy: parsePolicy(text), prices: parsePrices(pricesText), text };
}

const allIds = (p: Policy) => new Set([...p.floors.map((f) => f.id), ...p.stepUp.map((u) => u.id), ...(p.stepDown ? [p.stepDown.id, `${p.stepDown.id}:BLOCKED`] : []), ...(p.minGap ? [p.minGap.id] : []), ...Object.values(BUILT_IN_RULES)]);

/** The promises checked on every decision. `prev` = the state passed in, if it was a valid one. */
function checkDecision(p: Policy, f: SessionFeatures, prev: Record<string, unknown> | null, d: Decision, where: string) {
	const n = p.tiers.length;
	const msg = (s: string) => `${where}: ${s}\n${JSON.stringify({ prev, d: { ...d, considered: d.considered?.tier } })}`;
	// Always a tier that exists, with its model.
	assert.ok(Number.isInteger(d.tier) && d.tier >= 1 && d.tier <= n, msg("tier out of range"));
	assert.deepEqual(d.choice, p.tiers[d.tier - 1], msg("choice is not the tier's model"));
	assert.equal(d.nextState.tier, d.tier, msg("next state tier"));
	// Never below a floor: the ones the paths trigger now, and the ones remembered.
	assert.ok(d.tier >= floorFor(p, Array.isArray(f.touchedPaths) ? f.touchedPaths : []).minTier, msg("below a floor of the current paths"));
	assert.ok(d.tier >= d.floorTier, msg("below the remembered floor"));
	// Plain JSON, unchanged by a round trip.
	assertPlainJson(d, where);
	assert.deepEqual(JSON.parse(JSON.stringify(d.nextState)), d.nextState, msg("state changes in JSON"));
	// Rule ids: each at most once, each known.
	assert.equal(new Set(d.rulesFired).size, d.rulesFired.length, msg("a rule id twice"));
	const known = allIds(p);
	for (const id of d.rulesFired) assert.ok(known.has(id) || d.nextState.floorIds.includes(id), msg(`unknown rule id ${id}`));
	// State fields in range.
	const s = d.nextState;
	assert.ok(Number.isInteger(s.calmCalls) && s.calmCalls >= 0 && s.calmCalls <= NEVER_SWITCHED, msg("calmCalls"));
	assert.ok(Number.isInteger(s.callsSinceSwitch) && s.callsSinceSwitch >= 0 && s.callsSinceSwitch <= NEVER_SWITCHED, msg("callsSinceSwitch"));
	assert.ok(s.costSoFarUsd >= 0, msg("cost"));

	const forced = d.rulesFired.includes(BUILT_IN_RULES.stateTierOutOfRange);
	assert.equal(d.fromTier === null, prev === null, msg("fromTier null exactly on a first call / reset"));
	assert.equal(d.switched, d.fromTier !== null && (d.tier !== d.fromTier || forced), msg("switched flag"));
	if (d.fromTier === null) return;
	// Every move is priced, against the tier it moves to.
	if (d.tier !== d.fromTier) {
		assert.equal(d.considered?.tier, d.tier, msg("a move without a price"));
		assert.deepEqual(d.considered?.choice, d.choice, msg("priced against another model"));
	}
	// Down: only one tier, only by the step-down rule.
	if (d.tier < d.fromTier) {
		assert.equal(d.tier, d.fromTier - 1, msg("down more than one tier"));
		assert.ok(p.stepDown && d.rulesFired.includes(p.stepDown.id), msg("down without the step-down rule"));
	}
	// Up beyond the floor: only by confident advice or a step-up rule, within budget.
	if (d.tier > d.fromTier && d.tier > d.floorTier) {
		assert.ok(d.rulesFired.includes(BUILT_IN_RULES.engineAdvice) || p.stepUp.some((u) => d.rulesFired.includes(u.id)), msg("up without a reason"));
		assert.ok(d.costSoFarUsd < p.costCeilingPerTaskUsd, msg("up past the cost ceiling"));
	}
	if (!prev) return;
	// Minimum gap: no change other than a floor (or repairing an out-of-range tier).
	if (p.minGap && typeof prev.callsSinceSwitch === "number" && prev.callsSinceSwitch < p.minGap.minCallsBetweenSwitches && d.tier !== d.fromTier && !forced) {
		assert.equal(d.tier, d.floorTier, msg("switched inside the minimum gap"));
	}
	// Remembered things never go backwards (fields a damaged state lacks are not compared).
	const was = (k: string) => (typeof prev[k] === "number" ? (prev[k] as number) : -Infinity);
	assert.ok(d.floorTier >= Math.min(n, was("floorTier")), msg("floor forgotten"));
	assert.ok(d.costSoFarUsd >= was("costSoFarUsd"), msg("money spent went down"));
	assert.ok(s.stepUpAt >= was("stepUpAt"), msg("evidence un-used"));
	assert.ok(s.costCountedThrough >= was("costCountedThrough"), msg("cost clock went back"));
}

/** A random session for a policy: evidence, paths and calls grow over time; compaction drops
 * old messages; advice is sometimes broken; saved state is sometimes damaged. */
function randomSession(seed: number, calls: number) {
	const r = rng(seed);
	const P = randomPolicy(r);
	const { policy, prices } = P;
	let clock = 1;
	const ev: Record<SignalName, number[][]> = { failed_commands: [[]], failing_test_runs: [[]], same_file_edits: [[], []], calls_without_progress: [[]] };
	let touched: string[] = [];
	let usage: CallUsage[] = [];
	let st: unknown = null;
	let prev: Record<string, unknown> | null = null;
	let lastSwitchIndex = -Infinity;
	for (let i = 0; i < calls; i++) {
		clock += r.int(1, 5);
		// New evidence, later than everything before.
		for (const name of SIGNAL_NAMES) if (r.chance(0.25)) ev[name][r.int(0, ev[name].length - 1)].push(clock);
		if (r.chance(0.15)) ev.calls_without_progress[0] = []; // progress
		// The window: old events drop out.
		if (r.chance(0.2)) for (const name of SIGNAL_NAMES) for (const g of ev[name]) g.shift();
		if (r.chance(0.2)) touched.push(r.pick(PATHS));
		const compacted = r.chance(0.05);
		if (compacted) {
			touched = [];
			usage = [];
			for (const name of SIGNAL_NAMES) ev[name] = ev[name].map(() => []);
		}
		const f: SessionFeatures = {
			callIndex: i,
			evidence: JSON.parse(JSON.stringify(ev)) as Record<SignalName, Evidence>,
			touchedPaths: [...touched],
			taskText: "task",
			prefixTokens: r.pick([0, 500, 30_000, 200_000]),
			newTokens: r.pick([0, 1_000, 20_000]),
			avgOutputTokens: r.pick([0, 300, 5_000]),
			secondsSinceLastCall: i === 0 ? null : r.pick([1, 60, 400, 9_000]),
			compactedSinceLastCall: compacted,
			latestAt: clock,
			calls: [...usage],
		};
		const adv: EngineAdvice = r.chance(0.1)
			? (r.pick([null, { tier: NaN, confidence: 1 }, { tier: 2, confidence: 7 }, "x", { tier: 1e9, confidence: 1 }]) as never)
			: { tier: r.int(-1, policy.tiers.length + 1), confidence: r.next(), reason: "random" };
		// Damage the saved state now and then.
		if (r.chance(0.02)) {
			st = r.pick([null, "junk", { tier: "2" }, { tier: r.int(-3, 9) }, { tier: 1.5, floorTier: 99 }]);
			prev = st as Record<string, unknown>;
		}
		const prevValid = st !== null && typeof st === "object" && typeof (st as { tier?: unknown }).tier === "number";
		const d = decide({ policy, prices, state: st, features: f, advice: adv });
		checkDecision(policy, f, prevValid ? prev : null, d, `seed ${seed} call ${i}`);
		// Pure: the same inputs give the same decision.
		assert.deepEqual(decide({ policy, prices, state: st, features: f, advice: adv }), d, `seed ${seed} call ${i}: not deterministic`);
		if (d.switched) lastSwitchIndex = i;
		st = JSON.parse(JSON.stringify(d.nextState));
		prev = st as Record<string, unknown>;
		usage.push({ at: clock, model: d.choice.model, input: r.int(0, 50_000), output: r.int(0, 3_000), cacheRead: r.int(0, 100_000), cacheWrite: 0, piCostUsd: r.next() });
	}
	void lastSwitchIndex;
}

test("decision promises hold on 1,500 random sessions (random policies, evidence, compaction, damaged state)", () => {
	for (let seed = 1; seed <= 1500; seed++) randomSession(seed, 40);
});

test("the same evidence never steps up twice (random sessions)", () => {
	for (let seed = 1; seed <= 300; seed++) {
		const r = rng(seed * 7919);
		const { policy, prices } = randomPolicy(r);
		if (!policy.stepUp.length) continue;
		// Fixed evidence, many calls: at most one step-up from it, whatever the rest does.
		const evidence = Object.fromEntries(SIGNAL_NAMES.map((n) => [n, [Array.from({ length: r.int(0, 6) }, (_, i) => i + 1)]])) as Record<SignalName, Evidence>;
		let st: unknown = { tier: 1, calmCalls: 0, callsSinceSwitch: NEVER_SWITCHED, floorTier: 1, floorIds: [], costSoFarUsd: 0, costCountedThrough: -1, stepUpAt: -1 };
		let stepUps = 0;
		for (let i = 0; i < 30; i++) {
			const d = decide({ policy, prices, state: st, features: { callIndex: 5 + i, evidence, touchedPaths: [], taskText: "", prefixTokens: 1000, newTokens: 100, avgOutputTokens: 100, secondsSinceLastCall: 5, compactedSinceLastCall: false, latestAt: 6 + i, calls: [] }, advice: { tier: 1, confidence: 0, reason: "" } });
			if (policy.stepUp.some((u) => d.rulesFired.includes(u.id)) && !(policy.minGap && d.rulesFired.includes(policy.minGap.id))) stepUps++;
			st = JSON.parse(JSON.stringify(d.nextState));
		}
		assert.ok(stepUps <= 1, `seed ${seed}: ${stepUps} step-ups from one set of evidence`);
	}
});

test("parsePolicy: any mutation of the real policy file either loads as a valid policy or fails with 'Policy error'", () => {
	const lines = readFileSync(policyPath, "utf8").split("\n");
	const junk = ["-1", "0", "1.5", "x", "[]", "{}", "null", "1e999", "'", "true", "999999999999", "constructor", "__proto__", '"', "[1, 2", "{a: 1}", "-", "~"];
	for (let seed = 1; seed <= 3000; seed++) {
		const r = rng(seed);
		const ls = [...lines];
		for (let k = r.int(1, 3); k > 0; k--) {
			const i = r.int(0, ls.length - 1);
			const op = r.int(0, 4);
			if (op === 0) ls.splice(i, 1);
			else if (op === 1) ls.splice(i, 0, ls[i]);
			else if (op === 2 && ls[i].includes(":")) ls[i] = ls[i].slice(0, ls[i].indexOf(":") + 1) + " " + r.pick(junk);
			else if (op === 3) ls.splice(i, 0, `${r.pick(["extra", "tiers", "floors", "  - id", "    min_tier"])}: ${r.pick(junk)}`);
			else ls[i] = ls[i].replace(/\d+/, String(r.int(-2, 9)));
		}
		const text = ls.join("\n");
		let p: Policy;
		try {
			p = parsePolicy(text);
		} catch (e) {
			assert.match((e as Error).message, /^Policy error: /, `seed ${seed}: unexpected error ${(e as Error).stack}\n${text}`);
			continue;
		}
		// Loaded: it must be valid in every way decide() relies on.
		const n = p.tiers.length;
		assert.ok(n >= 1, `seed ${seed}`);
		for (const t of p.tiers) assert.ok(/^[^/\s]+\/\S+$/.test(t.model) && EFFORTS.includes(t.effort), `seed ${seed}`);
		assert.ok(Number.isInteger(p.startTier) && p.startTier >= 1 && p.startTier <= n, `seed ${seed}`);
		assert.ok(Number.isFinite(p.costCeilingPerTaskUsd) && p.costCeilingPerTaskUsd >= 0, `seed ${seed}`);
		assert.ok(Number.isInteger(p.signalWindowCalls) && p.signalWindowCalls >= 1, `seed ${seed}`);
		assert.ok(p.engine.minConfidence >= 0 && p.engine.minConfidence <= 1, `seed ${seed}`);
		for (const f of p.floors) assert.ok(Number.isInteger(f.minTier) && f.minTier >= 1 && f.minTier <= n && f.paths.length > 0, `seed ${seed}`);
		for (const u of p.stepUp) assert.ok(SIGNAL_NAMES.includes(u.signal) && Number.isInteger(u.atLeast) && u.atLeast >= 1, `seed ${seed}`);
		const ids = [...p.floors.map((f) => f.id), ...p.stepUp.map((u) => u.id), p.stepDown?.id, p.minGap?.id].filter(Boolean);
		assert.equal(new Set(ids).size, ids.length, `seed ${seed}: duplicate ids`);
	}
});

test("parsePrices: any mutation of the real prices file either loads with finite prices or fails with 'Policy error'", () => {
	const lines = readFileSync(pricesPath, "utf8").split("\n");
	const junk = ["-1", "1e999", "x", "null", "[]", "true", "1e9", "'", "{}"];
	for (let seed = 1; seed <= 2000; seed++) {
		const r = rng(seed);
		const ls = [...lines];
		const i = r.int(0, ls.length - 1);
		if (r.chance(0.5) && ls[i].includes(":")) ls[i] = ls[i].slice(0, ls[i].indexOf(":") + 1) + " " + r.pick(junk);
		else ls.splice(i, 1);
		try {
			const pr = parsePrices(ls.join("\n"));
			for (const p of Object.values(pr)) for (const v of Object.values(p)) assert.ok(typeof v === "boolean" || (Number.isFinite(v) && v >= 0), `seed ${seed}`);
		} catch (e) {
			assert.match((e as Error).message, /^Policy error: /, `seed ${seed}: ${(e as Error).stack}`);
		}
	}
});

test("computeSignals: random and malformed message lists never crash and give plain numbers", () => {
	const commands = ["pytest -x", "grep -rn x .", "cd payments && ls", "sed -i s/a/b/ f.py", "cat <<EOF\n'\nEOF", "bash -c 'tox'", "'unclosed", "make test | tail", ""];
	for (let seed = 1; seed <= 500; seed++) {
		const r = rng(seed);
		const msgs: unknown[] = [{ role: "user", content: "task", timestamp: 1 }];
		for (let i = 0; i < r.int(0, 40); i++) {
			const id = r.chance(0.9) ? `c${i}` : r.pick([5, null, `c${i - 1}`]);
			const name = r.pick(["bash", "edit", "write", "read", "grep", "find", "ls", "weird"]);
			const args = r.chance(0.9) ? { command: r.pick(commands), path: r.pick(PATHS), file_path: r.pick([undefined, 3, "a.py"]) } : r.pick([null, "x", []]);
			msgs.push({ role: "assistant", content: r.chance(0.95) ? [{ type: "toolCall", id, name, arguments: args }] : "text", usage: r.chance(0.9) ? { input: r.pick([1, -1, NaN, 1e400]), output: 2, cost: { total: r.pick([0.1, "x"]) } } : null, timestamp: r.pick([i * 10, NaN, -5, undefined, 1e308]), provider: "p", model: "m" });
			if (r.chance(0.9)) msgs.push({ role: "toolResult", toolCallId: id, content: r.chance(0.9) ? [{ type: "text", text: r.pick(["ok", "1 failed", "Command exited with code 1", "Command exited with code 2"]) }] : 7, isError: r.chance(0.3), timestamp: i * 10 + 1 });
			if (r.chance(0.05)) msgs.push(r.pick([null, 1, "s", [], { role: 5 }]));
		}
		const s = computeSignals(msgs as never, r.pick([1, 8, 0, NaN, -1]), r.pick([null, "/testbed", "/", ""]));
		assertPlainJson(s, `seed ${seed}`);
		for (const name of SIGNAL_NAMES) assert.ok(Number.isInteger(signalValue(s.evidence[name])), `seed ${seed}`);
		assert.ok(s.touchedPaths.every((p) => typeof p === "string" && p !== ""), `seed ${seed}`);
	}
});
