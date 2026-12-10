#!/usr/bin/env python3
"""Explains routing decisions from the decision records, the way the final interview asks: which model ran,
why, and what staying on the previous model would have cost. Every number comes from the trace.

Usage:
  scripts/explain_decision.py <trace.jsonl> <callNumber>          one decision
  scripts/explain_decision.py --random 5 [--seed 1] <dir> [...]   five decisions drawn from every trace under the dirs

A decision's own call is reported by the next decision of the same session (`previousCallUsage`), so the real
cost of the call can be set against the estimate made before it.
"""
import json, random, sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
WHY = {}
_policy = yaml.safe_load((ROOT / "policy/copperline.policy.yaml").read_text())
for section in ("floors", "step_up"):
    for r in _policy.get(section) or []:
        WHY[r["id"]] = r.get("why", "")
for section in ("step_down", "no_switch"):
    for r in _policy.get(section) or []:
        WHY[r["id"]] = r.get("why", "")
        WHY[r["id"] + ":BLOCKED"] = "the step down was weighed and not taken (not calm long enough, does not pay back, or a floor)"
WHY.update({
    "START-TIER": "the first call of a task runs on the start tier",
    "ENGINE-ADVICE": "the engine was confident enough to ask for another tier",
    "ENGINE-LOW-CONFIDENCE-IGNORED": "the engine advised another tier, but not confidently enough, so it was ignored",
    "ENGINE-ADVICE-INVALID": "the engine's answer was unusable and was ignored",
    "COST-CEILING": "the task's budget is spent, so no more stepping up",
    "DIRECT-KEEP-MODEL": "a request outside the task's work (e.g. a compaction summary) stays on the model in use",
    "RETRY-SAME-MODEL": "Pi retried a failed call; it stays on the same model and cache",
})


def decisions(path: Path):
    recs = [json.loads(l) for l in path.read_text().splitlines() if l.strip()]
    return [r for r in recs if r.get("type") == "decision" and "callIndex" in r]


def short(model: str) -> str:
    return model.split("/")[-1]


def explain(path: Path, ds: list, k: int) -> str:
    d = ds[k]
    nxt = ds[k + 1] if k + 1 < len(ds) else None
    lines = [f"{path} : call {d.get('callNumber', d['callIndex'])} (policy {d.get('policyVersion')}, engine {d.get('engine')})"]
    if d.get("fromTier") is None:
        move = f"first call: started on tier {d['tier']}"
    elif d.get("switched"):
        move = f"SWITCHED from tier {d['fromTier']} ({short(d.get('previous') or '?')}) to tier {d['tier']}"
    else:
        move = f"stayed on tier {d['tier']}"
    lines.append(f"  Which model ran: {short(d['model'])} ({d.get('effort')}), {move}.")
    fired = d.get("rulesFired") or []
    lines.append("  Why: " + ("; ".join(f"{r} = {WHY.get(r, '(see POLICY.md)')}" for r in fired) if fired else "no rule fired, so nothing changed."))
    a = d.get("advice") or {}
    s = d.get("signals") or {}
    lines.append(f"  The engine advised tier {a.get('tier')} at confidence {a.get('confidence')} ({a.get('reason')}); "
                 f"signals: {', '.join(f'{k}={v}' for k, v in s.items())}; floor tier {d.get('floorTier')}; "
                 f"spent so far ${d.get('costSoFarUsd', 0):.4f}.")
    c = d.get("cache") or {}
    alt = d.get("considered") or ((d.get("estimates") or [None])[0])
    if alt:
        e = alt["estimate"]
        pb = e["paybackCalls"]
        pb = "never pays back" if pb == "never" else ("cheaper at once" if pb == 0 else f"pays back after {pb} calls")
        lines.append(f"  Estimate before deciding (list prices): prompt {c.get('prefixTokens', 0) + c.get('newTokens', 0)} tokens "
                     f"({c.get('prefixTokens')} cacheable, cache {'warm' if e['cacheWarm'] else 'cold: ' + str(e['coldReason'])}). "
                     f"Next call ${e['stayUsd']:.5f} staying on tier {d.get('fromTier')}, ${e['switchUsd']:.5f} on tier {alt['tier']}; {pb}.")
        if d.get("switched"):
            lines.append(f"  What staying on the previous model would have cost: about ${e['stayUsd']:.5f} for this call (estimate).")
        else:
            lines.append(f"  It stayed, so this call cost what staying costs; switching to tier {alt['tier']} was priced at ${e['switchUsd']:.5f}.")
    elif d.get("fromTier") is None:
        lines.append("  No estimate: the first call has no model in use and nothing cached to stay on.")
    else:
        lines.append(f"  No estimate in this record: plugin {d.get('pluginVersion')} priced only a switch it weighed, and none was "
                     "weighed here (every decision has been priced since plugin 0.3.0).")
    u = (nxt or {}).get("previousCallUsage")
    if u and u.get("model") == d["model"]:
        lines.append(f"  What the call really cost: {u.get('input')} new + {u.get('cacheRead')} cached input tokens, {u.get('output')} output; "
                     f"${u.get('listCostUsd', 0):.5f} at list prices, ${u.get('piCostUsd', 0):.5f} charged"
                     + (f"; {u['durationMs'] / 1000:.1f} s" if isinstance(u.get('durationMs'), (int, float)) else "") + ".")
        if (nxt.get("cache") or {}).get("compactedBeforeLastCall"):
            lines.append("  Note: Pi compacted after this decision, so the call ran on the compacted context (DESIGN.md §6).")
    else:
        lines.append("  What the call really cost: not in the trace (the last call of the session; see the receipt).")
    if d.get("switchLoses"):
        sl = d["switchLoses"]
        lines.append(f"  What the switch lost: {sl['warmCacheTokensLost']} warm cached tokens"
                     + (f" (cache was cold anyway: {sl['cacheColdAnyway']})" if sl.get("cacheColdAnyway") else "")
                     + f"; {sl['thinkingBlocksNotSent']} thinking blocks of other models that Pi does not send to the new one.")
    return "\n".join(lines)


def main():
    args = sys.argv[1:]
    if not args:
        sys.exit(__doc__)
    if args[0] == "--random":
        n = int(args[1])
        rest = args[2:]
        seed = None
        if rest[:1] == ["--seed"]:
            seed, rest = int(rest[1]), rest[2:]
        pool = []
        for d in rest:
            p = Path(d)
            for f in sorted(p.rglob("agent/copperline/*.jsonl")) + sorted(p.glob("*.jsonl")):
                ds = decisions(f)
                pool += [(f, ds, k) for k in range(len(ds))]
        if not pool:
            sys.exit("no decisions found")
        for f, ds, k in random.Random(seed).sample(pool, min(n, len(pool))):
            print(explain(f, ds, k) + "\n")
    else:
        f, num = Path(args[0]), int(args[1])
        ds = decisions(f)
        k = next((i for i, d in enumerate(ds) if d.get("callNumber", d["callIndex"]) == num), None)
        if k is None:
            sys.exit(f"no call {num} in {f}")
        print(explain(f, ds, k))


if __name__ == "__main__":
    main()
