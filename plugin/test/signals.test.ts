import { test } from "node:test";
import assert from "node:assert/strict";
import { computeSignals, signalValue, type PiMessageLike } from "../src/signals.ts";

// Builders for Pi-shaped messages, with a clock that moves 1 s per message.
/** One successful edit: after it, calls without progress are counted (they are not before the first change). */
const started = (b: { tool(name: string, args: Record<string, unknown>): number }) => b.tool("edit", { path: "start.py" });

function builder(task = "task") {
	let clock = 0;
	let n = 0;
	const msgs: PiMessageLike[] = [{ role: "user", content: task, timestamp: (clock += 1000) }];
	return {
		msgs,
		/** The model calls `name`; the tool answers `text`. Returns the result's timestamp. */
		tool(name: string, args: Record<string, unknown>, text = "ok", isError = false): number {
			const id = `c${++n}`;
			msgs.push({
				role: "assistant",
				provider: "groq",
				model: "openai/gpt-oss-120b",
				content: [{ type: "toolCall", id, name, arguments: args }],
				usage: { input: 1000, output: 100, cacheRead: 0, cacheWrite: 0, cost: { total: 0.001 } },
				timestamp: (clock += 1000),
			});
			msgs.push({ role: "toolResult", toolCallId: id, toolName: name, content: [{ type: "text", text }], isError, timestamp: (clock += 1000) });
			return clock;
		},
		bash(command: string, text = "", exitCode = 0): number {
			return this.tool("bash", { command }, exitCode === 0 ? text : `${text}\nCommand exited with code ${exitCode}`, exitCode !== 0);
		},
	};
}
const value = (s: ReturnType<typeof computeSignals>, name: keyof ReturnType<typeof computeSignals>["evidence"]) => signalValue(s.evidence[name]);

function session() {
	const b = builder("Fix the timezone bug in freezegun.");
	b.tool("read", { path: "freezegun/api.py" });
	b.bash("python -m pytest tests/test_datetimes.py", "2 failed, 10 passed", 1);
	for (let i = 0; i < 3; i++) b.tool("edit", { path: "freezegun/api.py" });
	b.bash("ls nope", "No such file", 2);
	return b;
}

test("counts failed commands, failing test runs, repeated edits and touched files", () => {
	const s = computeSignals(session().msgs, 8);
	assert.equal(s.callIndex, 6);
	assert.equal(value(s, "failed_commands"), 1); // the failed `ls`; the failing pytest counts only as a test failure
	assert.equal(value(s, "failing_test_runs"), 1);
	assert.equal(value(s, "same_file_edits"), 3);
	assert.equal(value(s, "calls_without_progress"), 1); // one call (the failed ls) since the last edit
	assert.ok(s.touchedPaths.includes("freezegun/api.py"));
	assert.ok(s.touchedPaths.includes("tests/test_datetimes.py"));
	assert.equal(s.taskText, "Fix the timezone bug in freezegun.");
	assert.equal(s.calls.length, 6);
	assert.equal(s.calls[0].model, "groq/openai/gpt-oss-120b");
	assert.equal(s.lastCallAt, s.calls[5].at);
	assert.equal(s.latestAt, 13_000);
});

test("evidence carries the time of the tool result it came from", () => {
	const b = builder();
	const t1 = b.bash("make build", "", 2);
	const t2 = b.bash("make build", "", 2);
	const s = computeSignals(b.msgs, 8);
	assert.deepEqual(s.evidence.failed_commands, [[t1, t2]]);
	assert.equal(signalValue(s.evidence.failed_commands, t1), 1, "only events after a given time count");
});

test("the window limits what counts: old failures drop out", () => {
	const s = computeSignals(session().msgs, 2);
	assert.equal(value(s, "failed_commands"), 1);
	assert.equal(value(s, "failing_test_runs"), 0);
	assert.equal(value(s, "same_file_edits"), 1);
});

test("no progress yet: exploring before the first change does not count (v0.7.0)", () => {
	const b = builder();
	for (let i = 0; i < 40; i++) b.tool("read", { path: "a.py" });
	assert.equal(value(computeSignals(b.msgs, 8), "calls_without_progress"), 0);
});

test("after the first change, every call without progress counts", () => {
	const b = builder();
	b.tool("read", { path: "a.py" });
	b.tool("edit", { path: "a.py" });
	for (let i = 0; i < 4; i++) b.tool("read", { path: "a.py" });
	assert.equal(value(computeSignals(b.msgs, 8), "calls_without_progress"), 4);
});

test("a command killed or timed out (no exit code) is a failed command", () => {
	const b = builder();
	b.tool("bash", { command: "sleep 999" }, "Command timed out after 60 seconds", true);
	assert.equal(value(computeSignals(b.msgs, 8), "failed_commands"), 1);
});

// ---- regression tests from code reviews 1 and 2 ----

test("#1 a passing run that prints '0 failed' is not a failing test run", () => {
	const b = builder();
	b.bash("cargo test", "test result: ok. 10 passed; 0 failed");
	assert.equal(value(computeSignals(b.msgs, 8), "failing_test_runs"), 0);
});

test("#6 a failing test run counts once, as a failing test run only", () => {
	const b = builder();
	b.bash("pytest", "1 failed", 1);
	const s = computeSignals(b.msgs, 8);
	assert.equal(value(s, "failing_test_runs"), 1);
	assert.equal(value(s, "failed_commands"), 0);
});

test("#8 piped test output is judged by its summary line, not by bare words like 'Error:'", () => {
	const b = builder();
	b.bash("pytest -q | tail -3", "FAILED tests/test_a.py::test_x\n1 failed, 3 passed");
	b.bash("npm test", "test logs: Error: expected 2 to equal 3 (from a test that checks errors)\n12 passed");
	const s = computeSignals(b.msgs, 8);
	assert.equal(value(s, "failing_test_runs"), 1);
});

test("#3 paths used through bash are seen (sed -i, cd)", () => {
	const b = builder();
	b.bash("sed -i 's/x/y/' payments/ledger.py");
	b.bash("cd auth && cat token.py");
	const s = computeSignals(b.msgs, 8);
	assert.ok(s.touchedPaths.includes("payments/ledger.py"));
	assert.ok(s.touchedPaths.includes("auth/")); // `cd auth` = the folder auth/
	assert.ok(!s.touchedPaths.includes("-i"));
});

test("R2#3 a search word is not a folder: grep -rn \"auth\" django/ touches django/ only", () => {
	const b = builder();
	b.bash('grep -rn "auth" django/');
	assert.deepEqual(computeSignals(b.msgs, 8).touchedPaths, ["django/"]);
});

test("R2#6 paths given to Pi's grep, find and ls tools are seen", () => {
	const b = builder();
	b.tool("grep", { pattern: "charge", path: "payments/" });
	b.tool("find", { pattern: "*.py", path: "src/auth" });
	b.tool("ls", { path: "lib" });
	const s = computeSignals(b.msgs, 8);
	assert.ok(s.touchedPaths.includes("payments/"));
	assert.ok(s.touchedPaths.includes("src/auth"));
	assert.ok(s.touchedPaths.includes("lib"));
	assert.ok(!s.touchedPaths.includes("*.py"), "find's pattern is a file-name pattern, not a location");
});

test("R2#10 one file under three spellings counts as one file", () => {
	const b = builder();
	for (const p of ["freezegun/api.py", "./freezegun/api.py", "/testbed/freezegun/api.py"]) b.tool("edit", { path: p });
	const s = computeSignals(b.msgs, 8, "/testbed");
	assert.equal(value(s, "same_file_edits"), 3);
	assert.deepEqual(s.touchedPaths, ["freezegun/api.py"]);
});

// ---- regression tests from code review 3 ----

test("R3#3 a sed expression and a URL are not paths", () => {
	const b = builder();
	b.bash("sed -i 's/auth\\/old/auth\\/new/' src/app.py");
	b.bash("curl -s https://pay.example.com/payments/charge");
	assert.deepEqual(computeSignals(b.msgs, 8).touchedPaths, ["src/app.py"]);
});

test("R3#4 grep finding nothing (exit 1) is not a failure; grep's real errors (exit 2) are", () => {
	const b = builder();
	b.bash("grep -rn TODO src/", "", 1);
	b.bash("git diff --quiet", "", 1);
	b.bash("grep -rn TODO missing/", "grep: missing/: No such file or directory", 2);
	assert.equal(value(computeSignals(b.msgs, 8), "failed_commands"), 1);
});

test("R3#5 a test run is recognised by the program that runs, not by a word in the command", () => {
	const b = builder();
	b.bash("grep -rn pytest .", "", 2);
	b.bash("pip install pytest", "network error", 1);
	const s = computeSignals(b.msgs, 8);
	assert.equal(value(s, "failing_test_runs"), 0);
	assert.equal(value(s, "failed_commands"), 2);
	const c = builder();
	for (const cmd of ["python3 -u -m pytest tests", "timeout -s KILL 600 pytest -x", "uv run --with pytest-cov pytest", "bash -lc 'cd /testbed && tox -e py311'", "./runtests.py"]) c.bash(cmd, "", 1);
	assert.equal(value(computeSignals(c.msgs, 8), "failing_test_runs"), 5);
});

test("R3#8 file_path / filePath arguments count the same as path, for edits and touched paths", () => {
	const b = builder();
	b.tool("edit", { file_path: "a.py" });
	b.tool("write", { filePath: "a.py" });
	b.tool("edit", { path: "a.py" });
	const s = computeSignals(b.msgs, 8);
	assert.equal(value(s, "same_file_edits"), 3);
	assert.deepEqual(s.touchedPaths, ["a.py"]);
});

// ---- regression tests for problems found while fixing review 3 ----

test("R4 a here-document is data: its text does not break the command, its paths are seen, and it writes", () => {
	const b = builder();
	b.tool("read", { path: "x.py" });
	b.bash("cat > payments/new.py <<'EOF'\n# don't break\nif a > b:\n    pytest = 1\nEOF\nls");
	const s = computeSignals(b.msgs, 8);
	assert.ok(s.touchedPaths.includes("payments/new.py"));
	assert.ok(!s.touchedPaths.includes("b:"), "a > b inside the body is not a redirection");
	assert.equal(value(s, "calls_without_progress"), 0, "writing a file is progress");
	assert.equal(value(s, "failing_test_runs"), 0);
});

test("R4 perl -Ilib is not an in-place edit; perl -pi is", () => {
	const b = builder();
	started(b);
	b.tool("read", { path: "x.py" });
	b.bash("perl -Ilib script.pl");
	assert.equal(value(computeSignals(b.msgs, 8), "calls_without_progress"), 2);
	b.bash("perl -pi -e 's/a/b/' x.py");
	assert.equal(value(computeSignals(b.msgs, 8), "calls_without_progress"), 0);
});

test("R4 messages of unexpected shapes are skipped, not a crash", () => {
	const junk = [null, 3, "x", [], { role: "assistant", content: "text" }, { role: "toolResult", toolCallId: 5 }, { role: "assistant", content: [{ type: "toolCall", id: 1 }], usage: { input: -5, output: NaN } }];
	const s = computeSignals(junk as never, 8);
	assert.equal(s.callIndex, 2);
	assert.ok(s.calls.every((c) => c.input === 0 && c.output === 0));
	assert.doesNotThrow(() => computeSignals(null as never, NaN));
});

// ---- regression tests from code review 4 ----

test("R4-1 failing test runs inside if / for are counted", () => {
	const b = builder();
	b.bash("if pytest -x; then echo ok; fi", "1 failed, 2 passed"); // `if` hides pytest's status: the summary tells
	b.bash("for f in a b; do python -m pytest $f; done", "", 1);
	assert.equal(value(computeSignals(b.msgs, 8), "failing_test_runs"), 2);
});

test("R4-4 `command -v pytest` is neither a test run nor progress", () => {
	const b = builder();
	started(b);
	b.tool("read", { path: "x.py" });
	b.bash("command -v pytest", "/usr/bin/pytest");
	const s = computeSignals(b.msgs, 8);
	assert.equal(value(s, "calls_without_progress"), 2);
	assert.equal(value(s, "failing_test_runs"), 0);
});

test("R4-7 a stuck loop of `python repro.py > out.txt` is not progress", () => {
	const b = builder();
	started(b);
	for (let i = 0; i < 6; i++) b.bash("python reproduce.py > out.txt 2>&1; cat out.txt", "Traceback ...");
	assert.equal(value(computeSignals(b.msgs, 8), "calls_without_progress"), 6);
});

test("R4-8 a piped test run is judged by its summary; without one it is neither pass nor fail", () => {
	const b = builder();
	started(b);
	b.tool("read", { path: "x.py" });
	b.bash("pytest tests/ -q 2>&1 | grep -q '1 passed'", "", 1); // grep's status, no summary: unknown
	b.bash("pytest -q | tail -1", "", 0); // tail's status, no summary: unknown
	let s = computeSignals(b.msgs, 8);
	assert.equal(value(s, "failing_test_runs"), 0);
	assert.equal(value(s, "calls_without_progress"), 3, "an unknown result is not progress");
	b.bash("pytest -q | tail -1", "3 passed in 0.2s");
	s = computeSignals(b.msgs, 8);
	assert.equal(value(s, "calls_without_progress"), 0, "a pass summary is progress");
	b.bash("pytest -q | tail -1", "1 failed, 2 passed in 0.2s");
	assert.equal(value(computeSignals(b.msgs, 8), "failing_test_runs"), 1);
});

test("what a switch loses: the warm prefix, and every other model's thinking (Pi sends a model only its own)", async () => {
	const { buildFeatures, switchLosses } = await import("../src/features.ts");
	const ans = (provider: string, model: string, thinking: string) => ({
		role: "assistant", provider, model, timestamp: 1, usage: { input: 100, output: 10, cacheRead: 5000, cacheWrite: 0 },
		content: [{ type: "thinking", thinking, thinkingSignature: "sig" }, { type: "text", text: "ok" }],
	});
	const msgs = [{ role: "user", content: "fix it", timestamp: 0 }, ans("openrouter", "deepseek/flash", "abcd"), ans("openrouter", "google/hydrogen", "xy"), ans("openrouter", "deepseek/flash", "ef")];
	const f = buildFeatures(msgs, { windowCalls: 8, workspaceRoot: null, nowMs: 10 });
	assert.deepEqual(f.thinkingByModel, { "openrouter/deepseek/flash": { blocks: 2, chars: 6 }, "openrouter/google/hydrogen": { blocks: 1, chars: 2 } });
	const toHydrogen = switchLosses(f, "openrouter/google/hydrogen", { cacheWarm: true, coldReason: null });
	assert.deepEqual(toHydrogen, { warmCacheTokensLost: 5100, cacheColdAnyway: null, thinkingBlocksNotSent: 2, thinkingCharsNotSent: 6 });
	const cold = switchLosses(f, "openrouter/deepseek/flash", { cacheWarm: false, coldReason: "first call" });
	assert.equal(cold.warmCacheTokensLost, 0, "a cold cache is not lost by switching");
	assert.equal(cold.cacheColdAnyway, "first call");
	assert.equal(cold.thinkingBlocksNotSent, 1);
});
