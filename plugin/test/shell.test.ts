import { test } from "node:test";
import assert from "node:assert/strict";
import { parseShell } from "../src/shell.ts";
import { argumentRoles, exitCodeOf, isRealFailure, isTestRun, outputShowsTestFailure, pathsNamed, writesFiles } from "../src/commands.ts";
import { inWorkspace } from "../src/signals.ts";

const programs = (cmd: string) => parseShell(cmd).map((c) => c.program);
const paths = (cmd: string) => parseShell(cmd).flatMap(pathsNamed);
const isTest = (cmd: string) => parseShell(cmd).some(isTestRun);
const writes = (cmd: string) => parseShell(cmd).some((c) => writesFiles(c, (p) => inWorkspace(p, "/testbed")));

test("splits lists, pipes, subshells and command substitutions", () => {
	assert.deepEqual(programs("cd a && ls | head -3; (pwd) || echo $(date) `whoami` & wait"), ["cd", "ls", "head", "pwd", "echo", "date", "whoami", "wait"]);
	assert.deepEqual(parseShell("echo 'a  b' \"c \\\"d\\\"\" e\\ f")[0].args, ["a  b", 'c "d"', "e f"]);
	assert.deepEqual(programs("ls # cd payments"), ["ls"], "a comment is not a command");
	assert.deepEqual(programs("ls \\\n  -la"), ["ls"], "a line continuation joins lines");
});

test("redirections: files kept, fd copies and here-strings dropped", () => {
	const [c] = parseShell("cmd > out.txt 2>&1 < in.txt >> log 2>/dev/null &> all <<< 'text' >| forced");
	assert.deepEqual(c.redirects, [
		{ op: ">", target: "out.txt" },
		{ op: "<", target: "in.txt" },
		{ op: ">>", target: "log" },
		{ op: ">", target: "/dev/null" },
		{ op: "&>", target: "all" },
		{ op: ">", target: "forced" },
	]);
	assert.deepEqual(c.args, []);
});

test("wrappers and their options are removed to find the real program", () => {
	const cases: [string, string, string[]][] = [
		["FOO=1 BAR=2 pytest -x", "pytest", ["-x"]],
		["timeout 60 pytest", "pytest", []],
		["timeout -s KILL -k 5 60 pytest -q", "pytest", ["-q"]],
		["sudo -u bob env -u HOME nice -n 5 python -m pytest tests", "pytest", ["tests"]],
		["python3 -u -W ignore -X dev -m pytest", "pytest", []],
		["python -mpytest -q", "pytest", ["-q"]],
		["python -c 'import pytest'", "python", ["-c", "import pytest"]],
		["uv run --with pytest-cov --python 3.11 pytest -x", "pytest", ["-x"]],
		["poetry run -- tox", "tox", []],
		["xargs -n 1 -I {} grep x", "grep", ["x"]],
		["/usr/bin/env python3 ./manage.py test", "python3", ["./manage.py", "test"]],
		["", "", []],
	];
	for (const [cmd, program, args] of cases) {
		const c = parseShell(cmd)[0] ?? { program: "", args: [] };
		assert.equal(c.program, program, cmd);
		assert.deepEqual(c.args, args, cmd);
	}
});

test("here-documents are data: the body is not read as commands, and quotes inside it are harmless", () => {
	const cmds = parseShell("cat > f.py <<'EOF'\nimport os\nprint('don't')\nif a > b: pass\nEOF\npytest -x\necho done");
	assert.deepEqual(cmds.map((c) => c.program), ["cat", "pytest", "echo"]);
	assert.deepEqual(cmds[0].heredocs, ["import os\nprint('don't')\nif a > b: pass"]);
	assert.deepEqual(cmds[0].redirects, [{ op: ">", target: "f.py" }]);
	// <<- strips leading tabs from the delimiter line; two here-documents on one line, in order.
	const two = parseShell("paste <<A <<-B\none\nA\n\ttwo\n\tB\nls");
	assert.deepEqual(two[0].heredocs, ["one", "\ttwo"]);
	assert.equal(two[1].program, "ls");
	// An unterminated here-document takes the rest of the text as its body.
	assert.deepEqual(parseShell("cat <<EOF\nno end")[0].heredocs, ["no end"]);
	// A Windows line ending on the delimiter line still ends the body.
	assert.deepEqual(parseShell("cat <<EOF\r\nx\r\nEOF\r\nls").map((c) => c.program), ["cat", "ls"]);
});

test("arithmetic is not a here-document", () => {
	assert.deepEqual(programs("echo $((1<<n))\nls payments"), ["echo", "ls"]);
	assert.deepEqual(programs("(( x = 1 << n ))\nls payments"), ["ls"]);
	assert.deepEqual(programs("((cd a; ls); pwd)"), ["cd", "ls", "pwd"], "nested subshells are not arithmetic");
});

test("bash -c: the inner script's commands follow the shell command", () => {
	assert.deepEqual(programs("bash -c 'cd auth && pytest'"), ["bash", "cd", "pytest"]);
	assert.deepEqual(programs("sh -o pipefail -ec \"make test\""), ["sh", "make"]);
	assert.deepEqual(programs("bash script.sh -c x"), ["bash"], "a script file, not -c");
	// Deep nesting stops at a fixed depth instead of recursing forever.
	let cmd = "ls";
	for (let i = 0; i < 20; i++) cmd = `bash -c ${JSON.stringify(cmd)}`;
	assert.ok(parseShell(cmd).length <= 6);
});

test("argument roles: patterns and option values are not paths", () => {
	assert.deepEqual(argumentRoles(parseShell("grep -rn -e auth --include=*.py -A 3 src/")[0]), ["option", "option", "pattern", "option", "option", "value", "plain"]);
	assert.deepEqual(argumentRoles(parseShell("awk -F, '{print $1}' data.csv")[0]), ["option", "pattern", "plain"]);
	assert.deepEqual(argumentRoles(parseShell("grep -f patterns.txt -- -x.py")[0]), ["option", "path", "option", "plain"]);
});

test("paths named by commands", () => {
	assert.deepEqual(paths("grep -rn 'auth' django/"), ["django/"]);
	assert.deepEqual(paths("cd payments && ls"), ["payments/"]);
	assert.deepEqual(paths("find -L payments -name '*.py' -path '*/auth/*'"), ["payments"]);
	assert.deepEqual(paths("sed -n 's/a\\/b/c/p' src/x.py"), ["src/x.py"]);
	assert.deepEqual(paths("curl https://x.org/payments/a -o out/a.json"), ["out/a.json"]);
	assert.deepEqual(paths("python manage.py test auth"), [], "bare words of non-file programs are not paths");
	assert.deepEqual(paths("./payments/run.sh --fast"), ["./payments/run.sh"]);
	assert.deepEqual(paths("git diff auth/models.py"), ["auth/models.py"]);
	assert.deepEqual(paths("echo x > payments/log.txt"), ["payments/log.txt"]);
	assert.deepEqual(paths("python - <<'EOF'\nopen('payments/ledger.py').read()\nEOF"), ["payments/ledger.py"]);
});

test("test runs: the runner must be the program", () => {
	for (const yes of ["pytest", "python -m pytest -x", "npm test", "npm run test:unit", "go test ./...", "cargo test", "cargo nextest run", "make test", "./gradlew :app:test", "python manage.py test", "python -m django test", "tox -e py311", "python tests/runtests.py"]) assert.ok(isTest(yes), yes);
	for (const no of ["grep -rn pytest .", "pip install pytest", "cat test.py", "npm install", "go build", "make", "echo pytest", "python setup.py install"]) assert.ok(!isTest(no), no);
});

test("test failure summaries", () => {
	for (const yes of ["== 1 failed, 2 passed ==", "FAILED (failures=1)", "--- FAIL: TestX", "FAIL\tpkg 0.1s", "test result: FAILED. 1 passed; 2 failed", "2 errors in 0.5s"]) assert.ok(outputShowsTestFailure(yes), yes);
	for (const no of ["0 failed", "10 passed; 0 failed", "2 xfailed", "Error: in a log line", "AssertionError raised as expected"]) assert.ok(!outputShowsTestFailure(no), no);
});

test("real failures: exit 1 means 'no' for grep, diff and test", () => {
	const f = (cmd: string, code: number | null) => isRealFailure(parseShell(cmd), code);
	assert.equal(f("grep x f", 1), false);
	assert.equal(f("cat a | grep x", 1), false);
	assert.equal(f("[ -f x ]", 1), false);
	assert.equal(f("git diff --exit-code", 1), false);
	assert.equal(f("grep x f", 2), true);
	assert.equal(f("ls nope", 1), true);
	assert.equal(f("anything", null), true);
	assert.equal(f("anything", 0), false);
	assert.equal(exitCodeOf("out: Command exited with code 3\nmore\nCommand exited with code 1"), 1);
	assert.equal(exitCodeOf("no code"), null);
});

test("writes files: in-place edits, patches, copies and redirections into the workspace", () => {
	for (const yes of ["sed -i 's/a/b/' x.py", "sed -i.bak -e s/a/b/ x.py", "perl -pi -e 's/a/b/' x.py", "patch -p1 < fix.diff", "git apply fix.diff", "cp a.py b.py", "echo x > out.txt", "cat >> /testbed/notes.md <<EOF\nx\nEOF", "tee -a log.txt"])
		assert.ok(writes(yes), yes);
	for (const no of ["sed -n 1,5p x.py", "perl -Ilib t.pl", "sed -e 's/i/x/' f", "echo x > /dev/null", "cp a.py /tmp/b.py", "cat x.py", "ls > /tmp/list", "echo hi"]) assert.ok(!writes(no), no);
});

test("the parser and path finder never throw, whatever the input", () => {
	const nasty = ["'", '"', "\\", "$(", "`", "<<", "<<EOF", "((", "))", "$((", "&>", ">&", "|&", "\u0000", "￿", "#", "\n\n", "a=b", "--", "-", "sudo", "bash -c", "python -m"];
	for (const a of nasty) for (const b of nasty) for (const c of nasty) {
		const cmd = a + " x " + b + "y" + c;
		const cmds = parseShell(cmd);
		for (const sc of cmds) {
			assert.equal(typeof sc.program, "string");
			assert.ok(Array.isArray(sc.args) && sc.args.every((x) => typeof x === "string"));
			pathsNamed(sc);
			isTestRun(sc);
			writesFiles(sc, () => true);
		}
	}
	assert.deepEqual(parseShell(undefined as never), []);
	assert.deepEqual(parseShell(42 as never), []);
});

test("time grows in proportion to the input, even for pathological inputs", () => {
	const big = 200_000;
	const inputs = [
		"(".repeat(big),
		"((".repeat(big / 2) + "x",
		"a".repeat(big),
		"1".repeat(big),
		"a/".repeat(big / 2),
		"http:".repeat(big / 5),
		"'".repeat(big),
		'"\\'.repeat(big / 2),
		"$(".repeat(big / 2),
		"cat <<EOF\n" + "a/b ".repeat(big / 4) + "\nEOF",
		"x <<A <<B <<C\n".repeat(big / 15),
		"grep " + "-e x ".repeat(big / 5),
	];
	for (const cmd of inputs) {
		const start = performance.now();
		for (const c of parseShell(cmd)) {
			pathsNamed(c);
			isTestRun(c);
		}
		outputShowsTestFailure(cmd);
		exitCodeOf(cmd);
		const ms = performance.now() - start;
		assert.ok(ms < 1500, `${JSON.stringify(cmd.slice(0, 20))}... took ${ms.toFixed(0)} ms`);
	}
});

// ---- regression tests from code review 4 ----

test("R4-1 shell keywords (if/then/do/{/!) do not hide the command after them", () => {
	assert.deepEqual(programs("if pytest -x; then echo ok; else echo no; fi"), ["pytest", "echo", "echo"]);
	assert.deepEqual(programs("for f in a b; do python -m pytest $f; done"), ["for", "pytest"]);
	assert.deepEqual(programs("while read f; do grep x \"$f\"; done < list.txt"), ["read", "grep", ""], "the `done < list.txt` remainder keeps its redirection");
	assert.ok(isTest("if pytest -x; then echo ok; fi"));
	assert.deepEqual(paths("{ cd payments; ls; }"), ["payments/"]);
	assert.deepEqual(paths("! cd payments"), ["payments/"]);
	// The status of a loop is its last command's, not the `done` remainder's.
	assert.equal(isRealFailure(parseShell("while read f; do grep x \"$f\"; done < list.txt"), 1), false);
});

test("R4-2 nested subshells are commands, not arithmetic", () => {
	assert.deepEqual(programs("((cd payments; rm x); (ls))"), ["cd", "rm", "ls"]);
	assert.ok(paths("echo $((cd payments; ls) | wc -l)").includes("payments/"));
	assert.deepEqual(programs("((cd payments && rm x))"), ["cd", "rm"], "two words in a row are a command, not arithmetic");
	// Real arithmetic stays arithmetic.
	assert.deepEqual(programs("(( i++ )); (( a || b )) && ls"), ["ls"]);
	assert.deepEqual(parseShell("echo $(( (a+b) * 2 ))")[0].args, ["$(( (a+b) * 2 ))"]);
});

test("R4-3 bash -c is read after long options and option values", () => {
	for (const cmd of ["bash --login -c 'cd payments && ls'", "bash --norc --noprofile -c 'cd payments && ls'", "bash -O extglob -c 'cd payments && ls'", "bash --rcfile x.rc -c 'cd payments && ls'"]) assert.ok(paths(cmd).includes("payments/"), cmd);
});

test("R4-4 `command -v pytest` is a lookup, not a test run; `command pytest` runs pytest", () => {
	assert.ok(!isTest("command -v pytest"));
	assert.ok(!isTest("command -V pytest"));
	assert.ok(isTest("command pytest -x"));
});

test("R4-6 printed text and commit messages are not paths; git -C names a folder", () => {
	assert.deepEqual(paths("echo 'see payments/ledger.py'"), []);
	assert.deepEqual(paths("printf '%s\\n' auth/x > notes/out.txt"), ["notes/out.txt"]);
	assert.deepEqual(paths("git commit -m 'fix auth/login'"), []);
	assert.deepEqual(paths("git commit -am 'fix auth/login' src/a.py"), ["src/a.py"]);
	assert.deepEqual(paths("git commit --message='fix auth/login'"), []);
	assert.deepEqual(paths("git -C payments diff ledger.py"), ["payments/", "ledger.py"]);
	assert.equal(isRealFailure(parseShell("git -C payments diff --quiet"), 1), false);
});

test("R4-7 a program's output sent to a file is a log, not a change", () => {
	for (const no of ["python repro.py > out.log 2>&1", "ls > files.txt", "pytest > result.txt", "grep -rn x . > hits.txt"]) assert.ok(!writes(no), no);
	for (const yes of ["cat > f.py <<EOF\nx\nEOF", "echo x >> notes.md", "sed 's/a/b/' a.py > b.py", "python - > gen.py <<EOF\nprint(1)\nEOF"]) assert.ok(writes(yes), yes);
});
