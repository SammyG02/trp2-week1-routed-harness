// POLICY.md says what the live policy file says (final rubric: every rule in POLICY.md matches the code).
// The code applies each section of the policy file (policy.ts); this test checks that POLICY.md, written for
// non-engineers, states the same values, rule by rule. Change one without the other and this fails.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { live } from "./helpers.ts";

test("POLICY.md states every value of the live policy file, rule by rule", () => {
	// Line breaks inside a sentence do not matter.
	const md = readFileSync(new URL("../../POLICY.md", import.meta.url), "utf8").replace(/\s+/g, " ");
	const p = live.policy;
	const has = (s: string, what: string) => assert.ok(md.includes(s), `POLICY.md should say ${JSON.stringify(s)} (${what})`);
	has(`version ${p.version}`, "version, in the title");
	has(`| ${p.version} |`, "version history row");
	assert.equal(p.startTier, 1);
	has("A task starts on tier 1", "start_tier");
	has(`at least ${Math.round(p.engine.minConfidence * 100)}% sure`, "engine.min_confidence");
	const words: Record<string, (n: number, w: number) => string> = {
		failed_commands: (n, w) => `${n} shell commands really failed in the last ${w} steps`,
		failing_test_runs: (n, w) => `${n} test runs reported failures in the last ${w} steps`,
		same_file_edits: (n, w) => `the same file was edited ${n} times in the last ${w} steps`,
		calls_without_progress: (n) => `${n} steps in a row changed no file and passed no test`,
	};
	for (const r of p.stepUp) {
		has("`" + r.id + "`", "step-up rule id");
		has(words[r.signal](r.atLeast, p.signalWindowCalls), `${r.id}: at_least ${r.atLeast}, window ${p.signalWindowCalls}`);
	}
	assert.ok(p.stepDown);
	has("(`" + p.stepDown.id + "`). After " + p.stepDown.calmCallsAtLeast + " calm steps", "step_down.calm_calls_at_least");
	has(`pays for itself within ${p.stepDown.paysBackWithinCalls} steps`, "step_down.pays_back_within_calls");
	assert.ok(p.minGap);
	has("(`" + p.minGap.id + "`). At least " + p.minGap.minCallsBetweenSwitches + " steps between two switches", "no_switch");
	has("spent $" + p.costCeilingPerTaskUsd.toFixed(2) + " at list prices", "cost_ceiling_per_task_usd");
	has(`**Target time per model call: ${p.latencyTargetSeconds} seconds.**`, "latency_target_seconds");
	for (const f of p.floors) {
		has("`" + f.id + "`", "floor id");
		has(`tier ${f.minTier}. Nothing can go below this`, `${f.id}.min_tier`);
		for (const dir of new Set(f.paths.map((x) => x.replace(/^\*\*\//, "").replace(/\/\*\*$/, "/")))) has("`" + dir + "`", `${f.id} path ${dir}`);
	}
	assert.ok(p.delegate);
	has("(`" + p.delegate.id + "`)", "delegate id");
	has(`At most ${p.delegate.maxPerTask} sub-tasks per task, ${p.delegate.timeoutSeconds / 60} minutes each`, "delegate limits");
	has(`| search across files | ${p.delegate.byKind.search} |`, "delegate.tiers.search");
	has(`| review a change | ${p.delegate.byKind.review} |`, "delegate.tiers.review");
	has(`| a small, exactly described edit | ${p.delegate.byKind.edit} |`, "delegate.tiers.edit");
	assert.equal(p.tiers.length, 2, "POLICY.md's model table lists two tiers");
	assert.ok(p.tiers[0].model.endsWith("deepseek-v4.1-flash") && p.tiers[1].model.endsWith("gemini-4-hydrogen"));
	has(`| 1 (cheap) | DeepSeek V4.1 Flash | DeepSeek | ${p.tiers[0].effort} |`, "tier 1 model and effort");
	has(`| 2 (strong) | Gemini 4 Hydrogen | Google | ${p.tiers[1].effort} |`, "tier 2 model and effort");
});
