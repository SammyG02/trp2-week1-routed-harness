#!/usr/bin/env python3
"""Build RESULTS.md from the run files: A, B and Best on every held-out id. Nothing is typed in by hand.

Usage:
  scripts/make_results.py <ids-file> <runs-root> [--out RESULTS.md] [--traces traces/]

<ids-file>   HELDOUT.md (or any file): every token shaped like owner__repo-123 (or owner__repo-123_interface) is a task id, in order.
<runs-root>  folder holding <config>/<id>/ as written by scripts/run.sh (A, B, Best).
--traces     also write <dir>/<id>.jsonl: the Best run's decision records, each with the task outcome.

What each figure is (also printed under the table):
- passed: tasks whose verifier reward is 1, out of every held-out id. A task with no finished run counts
  as not passed and is named. Runs moved aside as <id>.infra-<n> (infrastructure errors, run again) are
  listed, never counted.
- cost: what the provider charged for each call (Pi's usage.cost.total when the provider reported it,
  as OpenRouter does), else the list price in policy/prices.yaml. The split into cached input, uncached
  input (with cache writes) and output prices each call's tokens at list price and scales the three parts
  so they add up to what was charged. Best also pays for its helpers (sub-tasks) and engine questions,
  from its decision records. Cost per passed task = all the configuration's spend / tasks passed.
- cache hit rate: cached input tokens / all input tokens, over every call.
- latency per call: Pi's durationMs minus the time the call waited for the request pacer (agent/pi.txt);
  median over every call of the configuration.
- wall clock per task: Harbor's agent_execution time (agent start to agent end); environment setup is
  left out because it is mostly pulling the task image, which depends on our network (KNOWN_GAPS G4).
- switches: changes of the model that answered, between consecutive calls of a task (Pi's session file).
"""
import argparse, json, re, statistics, sys
from datetime import datetime
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
CONFIGS = ["A", "B", "Best"]
ID_RE = re.compile(r"\b[A-Za-z0-9][A-Za-z0-9_.-]*__[A-Za-z0-9_.-]+-\d+(?:_[A-Za-z]+)*\b")


def read_ids(path: Path) -> list[str]:
    ids: list[str] = []
    for tok in ID_RE.findall(path.read_text()):
        if tok not in ids:
            ids.append(tok)
    return ids


def ts(s: str) -> float:
    return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()


def pacer_waits(pi_txt: Path | None, n_calls: int) -> list[int]:
    """Pacer wait (ms) per call, in order; zeros if the log cannot be matched to the calls."""
    waits = [0] * n_calls
    if not pi_txt or not pi_txt.exists():
        return waits
    k, pending = 0, 0
    for line in pi_txt.read_text(errors="replace").splitlines():
        if line.startswith("[pacer] waited "):
            try:
                pending += int(line.split()[2])
            except (IndexError, ValueError):
                pass
        elif '"type":"message_end","message":{"role":"assistant"' in line:
            if k < n_calls:
                waits[k] = pending
            k, pending = k + 1, 0
    return waits if k == n_calls else [0] * n_calls


def call_costs(u: dict, model: str, prices: dict) -> dict:
    """Paid cost of one call and its split (cached, uncached, output), scaled to what was charged."""
    p = prices.get(model)
    inp, cr, cw, out = (u.get(k) or 0 for k in ("input", "cacheRead", "cacheWrite", "output"))
    cost = u.get("cost") or {}
    if p:
        parts = {"cached": cr * p["cache_read"] / 1e6,
                 "uncached": (inp * p["input"] + cw * p["input"] * p.get("cache_write_multiplier", 1)) / 1e6,
                 "output": out * p["output"] / 1e6}
    else:
        parts = {"cached": cost.get("cacheRead", 0), "uncached": cost.get("input", 0) + cost.get("cacheWrite", 0),
                 "output": cost.get("output", 0)}
    listed = sum(parts.values())
    paid = cost.get("total") if cost.get("totalFromProvider") and isinstance(cost.get("total"), (int, float)) else listed
    scale = paid / listed if listed > 0 else 0.0
    return {"paid": paid, "list": listed, **{k: v * scale for k, v in parts.items()}}


FETCH = re.compile(r"curl|wget|git clone|git ls-remote|pip3? download|urlopen|pypi\.org|github\.com|githubusercontent")


def upstream_fetches(sessions: list[Path], task_id: str) -> list[str]:
    """Shell commands that fetched the task's own project from the internet (its repository or its released
    packages): `<session file>:<line>` for each. The task containers have internet access (KNOWN_GAPS G25)."""
    project = re.sub(r"-\d+(_interface)?$", "", task_id.split("__", 1)[-1]).lower()
    found = []
    for f in sessions:
        for n, line in enumerate(f.read_text().splitlines(), 1):
            m = json.loads(line).get("message") or {}
            if m.get("role") != "assistant":
                continue
            for c in m.get("content") or []:
                cmd = str((c.get("arguments") or {}).get("command", "")) if c.get("type") == "toolCall" else ""
                if FETCH.search(cmd) and project in cmd.lower():
                    found.append(f"{f}:{n}")
    return found


def one_run(d: Path, prices: dict) -> dict:
    """Everything one task's run gives: outcome, calls, costs, times. d = <runs-root>/<config>/<id>."""
    r: dict = {"dir": str(d), "status": "no run"}
    trials = [p for p in sorted(d.glob("jobs/*/*/result.json"))]
    trials = [p for p in trials if "trial_name" in json.loads(p.read_text())]
    if not trials:
        return r
    t = trials[-1].parent
    res = json.loads((t / "result.json").read_text())
    reward = ((res.get("verifier_result") or {}).get("rewards") or {}).get("reward")
    exc = res.get("exception_info")
    r.update(trial=str(t), reward=reward, exception=(exc or {}).get("exception_type") if isinstance(exc, dict) else exc)
    r["status"] = "passed" if reward == 1 else ("failed" if reward is not None else ("error" if r["exception"] else "no verdict"))
    ae = res.get("agent_execution") or {}
    r["agentSeconds"] = ts(ae["finished_at"]) - ts(ae["started_at"]) if ae.get("started_at") and ae.get("finished_at") else None

    sessions = sorted(t.glob("agent/pi/sessions/*.jsonl"))
    calls = []
    for f in sessions:
        for line in f.read_text().splitlines():
            m = (json.loads(line).get("message") or {})
            if m.get("role") == "assistant" and isinstance(m.get("usage"), dict):
                calls.append(m)
    waits = pacer_waits(t / "agent/pi.txt", len(calls))
    tot = {"paid": 0.0, "list": 0.0, "cached": 0.0, "uncached": 0.0, "output": 0.0}
    tok = {"input": 0, "cacheRead": 0, "cacheWrite": 0, "output": 0}
    lat, models, switches = [], [], 0
    for i, m in enumerate(calls):
        model = f"{m.get('provider')}/{m.get('model')}"
        c = call_costs(m["usage"], model, prices)
        for k in tot:
            tot[k] += c[k]
        for k in tok:
            tok[k] += m["usage"].get(k) or 0
        if isinstance(m.get("durationMs"), (int, float)):
            lat.append(max(0, m["durationMs"] - waits[i]) / 1000)
        answered = (m["usage"].get("input") or 0) + (m["usage"].get("cacheRead") or 0) > 0
        if answered:
            if models and models[-1] != model:
                switches += 1
            models.append(model)
    r.update(calls=len(calls), tokens=tok, cost=tot, latencies=lat, switches=switches,
             models=sorted(set(models)), fetches=upstream_fetches(sessions, d.name))

    # Best: helpers and engine questions, and the decision records.
    other, decisions, trace_files = 0.0, [], sorted(t.glob("agent/copperline/*.jsonl"))
    for f in trace_files:
        for line in f.read_text().splitlines():
            rec = json.loads(line)
            if rec.get("type") == "engine_usage":
                other += rec.get("costUsd") or 0
            elif rec.get("type") == "delegate_end":
                other += rec.get("costUsd") or 0
            elif rec.get("type") == "decision":
                decisions.append(rec)
    pi_txt = t / "agent/pi.txt"
    capped = pi_txt.exists() and "[spend-cap] stopped" in pi_txt.read_text(errors="replace")
    r.update(otherCost=other, decisions=len([x for x in decisions if "callIndex" in x]),
             traceFiles=[str(f) for f in trace_files], capped=capped)
    return r


def fmt_usd(x):
    return "—" if x is None else f"${x:.4f}"


def fmt_s(x):
    return "—" if x is None else f"{x:.1f} s"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("ids")
    ap.add_argument("runs")
    ap.add_argument("--out", default="RESULTS.md")
    ap.add_argument("--traces", default=None)
    a = ap.parse_args()
    ids = read_ids(Path(a.ids))
    if not ids:
        sys.exit(f"no task ids found in {a.ids}")
    runs = Path(a.runs)
    prices = yaml.safe_load((ROOT / "policy/prices.yaml").read_text())["models"]
    data = {c: {i: one_run(runs / c / i, prices) for i in ids} for c in CONFIGS}
    reruns = {c: {i: sorted(p.name for p in (runs / c).glob(f"{i}.infra-*")) for i in ids} for c in CONFIGS}

    summary = {}
    for c in CONFIGS:
        rs = list(data[c].values())
        passed = sum(1 for r in rs if r["status"] == "passed")
        cost = {k: sum(r.get("cost", {}).get(k, 0) for r in rs) for k in ("paid", "list", "cached", "uncached", "output")}
        other = sum(r.get("otherCost", 0) for r in rs)
        total = cost["paid"] + other
        tok = {k: sum(r.get("tokens", {}).get(k, 0) for r in rs) for k in ("input", "cacheRead", "cacheWrite", "output")}
        all_in = tok["input"] + tok["cacheRead"] + tok["cacheWrite"]
        lat = [x for r in rs for x in r.get("latencies", [])]
        wall = [r["agentSeconds"] for r in rs if r.get("agentSeconds") is not None]
        per = (lambda x: x / passed) if passed else (lambda x: None)
        summary[c] = dict(passed=passed, total=total, paidCalls=cost["paid"], listCalls=cost["list"], perPassed=per(total), cached=per(cost["cached"]),
                          uncached=per(cost["uncached"]), output=per(cost["output"]), other=per(other),
                          hit=tok["cacheRead"] / all_in if all_in else None,
                          lat=statistics.median(lat) if lat else None, calls=sum(r.get("calls", 0) for r in rs),
                          wall=statistics.median(wall) if wall else None,
                          switches=sum(r.get("switches", 0) for r in rs),
                          missing=[i for i, r in data[c].items() if r["status"] == "no run"])

    L = []
    L.append("# Results: A, B and Best on the held-out tasks\n")
    L.append(f"Generated by `scripts/make_results.py {a.ids} {a.runs}` from the run files; nothing here is typed by hand. "
             f"{len(ids)} held-out ids from `{a.ids}`. A = Pi pinned to the policy's strongest model, B = pinned to the "
             "cheapest, Best = Pi with the Copperline router (rules engine). How each figure is computed is under the table; "
             "the split of cost into cached input, uncached input and output is an estimate (list-price shares scaled to what was paid).\n")
    L.append("| Config | Passed | Cost per passed task | of which cached input | uncached input | output | helpers and engine | Total spend | Cache hit rate | Median latency per call | Median wall clock per task | Switches |")
    L.append("|---|---|---|---|---|---|---|---|---|---|---|---|")
    for c in CONFIGS:
        s = summary[c]
        L.append(f"| {c} | {s['passed']} / {len(ids)} | {fmt_usd(s['perPassed'])} | {fmt_usd(s['cached'])} | {fmt_usd(s['uncached'])} | "
                 f"{fmt_usd(s['output'])} | {fmt_usd(s['other'])} | {fmt_usd(s['total'])} | "
                 f"{'—' if s['hit'] is None else f'{100 * s['hit']:.1f}%'} | {fmt_s(s['lat'])} ({s['calls']} calls) | {fmt_s(s['wall'])} | {s['switches']} |")
    L.append("")

    # What was paid against list price: OpenRouter bills some models at the serving host's price (KNOWN_GAPS G16).
    L.append("## Paid and list price\n")
    L.append("Model calls only (helpers and engine are in the table above). Paid = what the provider charged; list = the same "
             "tokens at the prices in policy/prices.yaml.\n")
    L.append("| Config | Paid | At list price | Paid ÷ list |")
    L.append("|---|---|---|---|")
    for c in CONFIGS:
        s = summary[c]
        ratio = f"{s['paidCalls'] / s['listCalls']:.2f}" if s["listCalls"] else "—"
        L.append(f"| {c} | {fmt_usd(s['paidCalls'])} | {fmt_usd(s['listCalls'])} | {ratio} |")
    L.append("")

    # Runs whose agent fetched the project's own code from the internet (KNOWN_GAPS G25).
    L.append("## Runs that fetched the project's own code from the internet\n")
    L.append("The task containers have internet access. A run is listed when one of its shell commands downloaded the "
             "task's own project (its repository or a released package): first such command and how many. Whether what "
             "it fetched already contained the fix is judged by reading the session, in KNOWN_GAPS G25.\n")
    L.append("| Config | Task | Result | Commands | First one |")
    L.append("|---|---|---|---|---|")
    any_fetch = False
    for c in CONFIGS:
        for i in ids:
            r = data[c][i]
            if r.get("fetches"):
                any_fetch = True
                first = r["fetches"][0].replace(str(runs) + "/", "")
                L.append(f"| {c} | {i} | {r['status']} | {len(r['fetches'])} | `{first}` |")
    if not any_fetch:
        L.append("| — | none | | | |")
    L.append("")

    # Where Best did worse than A, task by task.
    worse_pass = [i for i in ids if data["A"][i]["status"] == "passed" and data["Best"][i]["status"] != "passed"]
    worse_cost = [i for i in ids if "cost" in data["A"][i] and "cost" in data["Best"][i]
                  and data["Best"][i]["cost"]["paid"] + data["Best"][i].get("otherCost", 0) > data["A"][i]["cost"]["paid"]]
    L.append("## Where Best did worse than A\n")
    L.append(f"- **Passed by A, not by Best:** {', '.join(worse_pass) if worse_pass else 'none'}.")
    L.append(f"- **Cost more on Best than on A:** {', '.join(worse_cost) if worse_cost else 'none'}.")
    if summary["Best"]["perPassed"] is not None and summary["A"]["perPassed"] is not None and summary["Best"]["perPassed"] > summary["A"]["perPassed"]:
        L.append("- **Cost per passed task:** Best's is higher than A's.")
    if summary["Best"]["lat"] is not None and summary["A"]["lat"] is not None and summary["Best"]["lat"] > summary["A"]["lat"]:
        L.append("- **Median latency per call:** Best's is higher than A's.")
    L.append("")

    # The same against B (the cheap model alone): the brief asks only about A; this is for openness.
    b_pass = [i for i in ids if data["B"][i]["status"] == "passed" and data["Best"][i]["status"] != "passed"]
    L.append("## Where Best did worse than B\n")
    L.append(f"- **Passed by B, not by Best:** {', '.join(b_pass) if b_pass else 'none'}.")
    if summary["Best"]["total"] is not None and summary["B"]["total"] and summary["Best"]["total"] > summary["B"]["total"]:
        L.append(f"- **Total spend:** Best's is {summary['Best']['total'] / summary['B']['total']:.1f}x B's.")
    L.append("")

    L.append("## Task by task\n")
    L.append("| Task | A | B | Best | Wall clock A / B / Best | Best's switches | Best's decisions |")
    L.append("|---|---|---|---|---|---|---|")
    mark = lambda r: {"passed": "pass", "failed": "fail", "no verdict": "no verdict", "no run": "**no run**",
                      "error": f"**error** ({r.get('exception')})"}[r["status"]] + \
        (f" {fmt_usd(r['cost']['paid'] + r.get('otherCost', 0))}" if "cost" in r else "") + (" (spend cap)" if r.get("capped") else "")
    for i in ids:
        b = data["Best"][i]
        wall = " / ".join(fmt_s(data[c][i].get("agentSeconds")) for c in CONFIGS)
        L.append(f"| {i} | {mark(data['A'][i])} | {mark(data['B'][i])} | {mark(b)} | {wall} | {b.get('switches', '—')} | {b.get('decisions', '—')} |")
    L.append("")
    missing = [(c, i) for c in CONFIGS for i in summary[c]["missing"]]
    rr = [(c, i, n) for c in CONFIGS for i in ids for n in reruns[c][i]]
    L.append("## Runs missing or run again\n")
    L.append(f"- Missing (counted as not passed): {', '.join(f'{c} {i}' for c, i in missing) if missing else 'none'}.")
    errs = [(c, i, data[c][i]["exception"], data[c][i].get("calls", 0)) for c in CONFIGS for i in ids if data[c][i]["status"] == "error"]
    L.append(f"- Ended with an error and no verdict (counted as not passed; one with 0 model calls is an infrastructure error to run "
             f"again): {', '.join(f'{c} {i} ({e}, {n} calls)' for c, i, e, n in errs) if errs else 'none'}.")
    capped = [(c, i) for c in CONFIGS for i in ids if data[c][i].get("capped")]
    L.append(f"- Stopped by the spend cap (KNOWN_GAPS G18; the verifier still judged the code as left): "
             f"{', '.join(f'{c} {i}' for c, i in capped) if capped else 'none'}.")
    L.append(f"- Run again after an infrastructure error (the failed attempt kept as `<id>.infra-<n>`, not counted): "
             f"{', '.join(f'{c} {i} ({n})' for c, i, n in rr) if rr else 'none'}.")
    L.append("")
    L.append("## How each figure is computed\n")
    for line in __doc__.split("What each figure is (also printed under the table):")[1].strip().splitlines():
        L.append(line[2:] if line.startswith("  ") else line)
    Path(a.out).write_text("\n".join(L) + "\n")
    print(f"wrote {a.out}")

    if a.traces:
        out = Path(a.traces)
        out.mkdir(parents=True, exist_ok=True)
        for i in ids:
            b = data["Best"][i]
            if not b.get("traceFiles"):
                continue
            outcome = {"status": b["status"], "reward": b.get("reward")}
            with (out / f"{i}.jsonl").open("w") as w:
                for f in b["traceFiles"]:
                    for line in Path(f).read_text().splitlines():
                        rec = json.loads(line)
                        rec["taskId"] = i
                        rec["taskOutcome"] = outcome
                        w.write(json.dumps(rec) + "\n")
        print(f"wrote traces to {out}/")


if __name__ == "__main__":
    main()
