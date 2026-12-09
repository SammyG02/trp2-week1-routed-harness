// Level 2 routing (delegate.ts): which tier runs a sub-task, the floors, and what the child receives.

import { strict as assert } from "node:assert";
import { test } from "node:test";
import { childArgs, pathsInSpec, routeDelegate, SPEC_HEADER } from "../src/delegate.ts";
import { parsePolicy } from "../src/policy.ts";
import { live } from "./helpers.ts";

const policy = live.policy;

test("D1 the live policy routes search and edit to tier 1, review to the top tier", () => {
	assert.ok(policy.delegate);
	assert.equal(routeDelegate(policy, "search", "Find where parse_date is called", []).tier, 1);
	assert.equal(routeDelegate(policy, "edit", "Rename foo to bar in utils.py", []).tier, 1);
	assert.equal(routeDelegate(policy, "review", "Review the change", []).tier, policy.tiers.length);
});

test("D2 a spec or file under a floor path raises the tier to the floor", () => {
	const floor = policy.floors.find((f) => f.id === "FLOOR-PAYMENTS-AUTH")!;
	const viaFile = routeDelegate(policy, "search", "Find the token check", ["app/auth/tokens.py"]);
	assert.equal(viaFile.tier, floor.minTier);
	assert.deepEqual(viaFile.floorIds, ["FLOOR-PAYMENTS-AUTH"]);
	assert.match(viaFile.rule, /:FLOOR$/);
	const viaSpec = routeDelegate(policy, "edit", "In payments/ledger.py, fix the rounding.", []);
	assert.equal(viaSpec.tier, floor.minTier);
});

test("D3 path-like words in a spec", () => {
	assert.deepEqual(pathsInSpec("Look at `src/a.py`, then tests/test_a.py and config.yaml."), ["src/a.py", "tests/test_a.py", "config.yaml"]);
});

test("D4 the child gets only the header, the spec and the files; read-only tools for search", () => {
	const a = childArgs("search", { model: "openrouter/x/y", effort: "low" }, "Find X", ["a.py"]);
	assert.deepEqual(a.slice(0, 7), ["--mode", "json", "-p", "--no-session", "--no-extensions", "--no-skills", "--no-context-files"]);
	assert.equal(a[a.indexOf("--model") + 1], "openrouter/x/y");
	assert.equal(a[a.indexOf("--tools") + 1], "read,grep,find,ls");
	const prompt = a[a.length - 1];
	assert.ok(prompt.startsWith(SPEC_HEADER));
	assert.match(prompt, /Task:\nFind X/);
	assert.match(prompt, /a\.py/);
	assert.ok(childArgs("edit", { model: "m/x", effort: "low" }, "s", [])[12].includes("edit"));
});

test("D5 the policy's delegate section is checked: tiers must exist, kinds are fixed", () => {
	const base = "version: t\ntiers:\n  1: {model: a/b, effort: low}\n  2: {model: a/c, effort: medium}\nstart_tier: 1\ncost_ceiling_per_task_usd: 1\nlatency_target_seconds: 60\nsignal_window_calls: 8\nengine: {name: rules, min_confidence: 0.6}\nfloors: [{id: F, paths: ['auth/**'], min_tier: 2}]\n";
	assert.equal(parsePolicy(base).delegate, null);
	const ok = parsePolicy(base + "delegate: {id: D, max_per_task: 2, timeout_seconds: 60, tiers: {search: 1, review: 2, edit: 1}}\n");
	assert.deepEqual(ok.delegate?.byKind, { search: 1, review: 2, edit: 1 });
	assert.throws(() => parsePolicy(base + "delegate: {id: D, max_per_task: 2, timeout_seconds: 60, tiers: {search: 3, review: 2, edit: 1}}\n"));
	assert.throws(() => parsePolicy(base + "delegate: {id: D, max_per_task: 2, timeout_seconds: 60, tiers: {search: 1, review: 2, edit: 1, plan: 1}}\n"));
});
