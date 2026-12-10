#!/usr/bin/env python3
"""Checks each predicted scenario against the run files, and scores PREDICTIONS.md with the Brier score.

Usage:
  scripts/score_predictions.py check <runs-root> [<runs-root> ...]
      For each scenario's "counts as happened if" test in PREDICTIONS.md, lists what the run files show.
  scripts/score_predictions.py score [--commit 3be0950] [--failures FAILURES.md]
      Reads the chances from PREDICTIONS.md as committed at the interim (git show <commit>:PREDICTIONS.md),
      and what happened from FAILURES.md's table "| Scenario | Happened | Evidence |" (1 or 0 per scenario),
      and prints the Brier score: the mean over scenarios of (chance - happened)^2. Lower is better.

The tests (PREDICTIONS.md, "Counts as happened if"):
  S1  the plugin ran with a policy that has no floors.
  S2  a Pi session stopped because the provider answered 429 for a per-minute limit, and Pi did not retry.
  S3  for some model, Pi reports 0 cached tokens on every call of a task with 5 or more calls, while the
      provider did use its cache (OpenRouter's generation record shows cached tokens).
"""
import json, re, statistics, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INTERIM_COMMIT = "3be0950"


def sessions(roots):
    for r in roots:
        for f in sorted(Path(r).rglob("agent/pi/sessions/*.jsonl")):
            msgs = [json.loads(l).get("message") or {} for l in f.read_text().splitlines() if l.strip()]
            yield f, [m for m in msgs if m.get("role") == "assistant"]


def check(roots):
    # S1: every Best run's plugin_loaded record, and whether its policy had floors (the loader refuses one
    # without since plugin 0.3.0; for older plugins, look for decisions that applied a floor).
    loaded, floors_fired = [], 0
    for r in roots:
        for f in sorted(Path(r).rglob("agent/copperline/*.jsonl")):
            for line in f.read_text().splitlines():
                rec = json.loads(line)
                if rec.get("type") == "plugin_loaded":
                    loaded.append((str(f), rec.get("pluginVersion"), rec.get("policyVersion")))
                elif rec.get("type") == "decision" and any(str(x).startswith("FLOOR-") for x in rec.get("rulesFired") or []):
                    floors_fired += 1
    old = [x for x in loaded if x[1] in ("0.1.0", "0.2.0")]
    print(f"S1: {len(loaded)} Best sessions loaded the plugin; {len(old)} on a plugin older than 0.3.0 (those would have "
          f"loaded a policy without floors without a warning); decisions where a floor rule fired: {floors_fired}. "
          "Happened only if a loaded policy had no floors: check policy/ at the commit of each run.")

    # S2: sessions whose last answer is a 429-type error (Pi's errorMessage), with no answer after it.
    s2 = []
    for f, calls in sessions(roots):
        if calls and calls[-1].get("stopReason") == "error":
            msg = str(calls[-1].get("errorMessage") or "")
            if re.search(r"\b429\b|rate.?limit|quota|too many requests", msg, re.I):
                s2.append((str(f), msg[:160]))
    print(f"S2: sessions that ended on a 429 / rate-limit / quota error: {len(s2)}")
    for f, m in s2:
        print(f"    {f}: {m}")

    # S3: sessions with >= 5 answered calls and 0 cached tokens on every call, per model.
    s3 = []
    for f, calls in sessions(roots):
        by = {}
        for m in calls:
            u = m.get("usage") or {}
            if (u.get("input") or 0) + (u.get("cacheRead") or 0) <= 0:
                continue
            by.setdefault(f"{m.get('provider')}/{m.get('model')}", []).append((u.get("cacheRead") or 0, m.get("responseId")))
        for model, xs in by.items():
            if len(xs) >= 5 and all(c == 0 for c, _ in xs):
                s3.append((str(f), model, len(xs), [rid for _, rid in xs if rid][:3]))
    print(f"S3: (session, model) pairs with >= 5 calls and 0 cached tokens on every call: {len(s3)}")
    for f, model, n, ids in s3:
        print(f"    {f}: {model}, {n} calls; check OpenRouter's cached tokens for e.g. {ids} "
              "(scripts/openrouter_hosts.py records nativeCached)")


def score(commit, failures):
    text = subprocess.run(["git", "-C", str(ROOT), "show", f"{commit}:PREDICTIONS.md"], capture_output=True, text=True, check=True).stdout
    chances = {m.group(1): float(m.group(2)) for m in re.finditer(r"^\| (S\d) `[^|]*\|[^|]*\| \*\*([0-9.]+)\*\* \|", text, re.M)}
    if not chances:
        sys.exit("no chances found in PREDICTIONS.md")
    ftext = Path(failures).read_text()
    happened = {m.group(1): int(m.group(2)) for m in re.finditer(r"^\| (S\d)\b[^|]*\| *([01]) *\|", ftext, re.M)}
    missing = sorted(set(chances) - set(happened))
    if missing:
        sys.exit(f"FAILURES.md gives no 1/0 for {missing}")
    rows = [(s, chances[s], happened[s], (chances[s] - happened[s]) ** 2) for s in sorted(chances)]
    print(f"PREDICTIONS.md at {commit}; outcomes from {failures}\n")
    print("| Scenario | Chance | Happened | (chance − happened)² |\n|---|---|---|---|")
    for s, p, o, b in rows:
        print(f"| {s} | {p:.2f} | {o} | {b:.4f} |")
    print(f"\n**Brier score: {statistics.mean(b for *_, b in rows):.4f}** (mean of the last column; 0 is perfect; "
          f"always saying 0.5 would score 0.25)")


if __name__ == "__main__":
    if len(sys.argv) >= 3 and sys.argv[1] == "check":
        check(sys.argv[2:])
    elif len(sys.argv) >= 2 and sys.argv[1] == "score":
        args = sys.argv[2:]
        commit = args[args.index("--commit") + 1] if "--commit" in args else INTERIM_COMMIT
        failures = args[args.index("--failures") + 1] if "--failures" in args else str(ROOT / "FAILURES.md")
        score(commit, failures)
    else:
        sys.exit(__doc__)
