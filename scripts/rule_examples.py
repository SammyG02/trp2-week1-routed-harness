#!/usr/bin/env python3
"""For every rule id in the policy (and the router's built-in ids), how often it fired in the decision records
and one example (file:line, call number), to explain each rule from the traces. Rules that never fired are listed.

Usage: scripts/rule_examples.py <dir> [<dir> ...]
"""
import json, sys
from collections import defaultdict
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
pol = yaml.safe_load((ROOT / "policy/copperline.policy.yaml").read_text())
ids = [r["id"] for k in ("floors", "step_up", "step_down", "no_switch") for r in (pol.get(k) or [])]
ids += [f"{r['id']}:BLOCKED" for r in (pol.get("step_down") or [])]
ids += ["START-TIER", "ENGINE-ADVICE", "ENGINE-LOW-CONFIDENCE-IGNORED", "ENGINE-ADVICE-INVALID", "COST-CEILING",
        "DIRECT-KEEP-MODEL", "RETRY-SAME-MODEL", "ROUTER-OFF"]
if pol.get("delegate"):
    ids.append(pol["delegate"]["id"])

count, example = defaultdict(int), {}
for d in sys.argv[1:]:
    p = Path(d)
    for f in sorted(x for x in p.rglob("*.jsonl") if "/sessions/" not in str(x)):
        for n, line in enumerate(f.read_text().splitlines(), 1):
            rec = json.loads(line)
            fired = rec.get("rulesFired") or ([rec["rule"]] if rec.get("type") == "delegate_route" and rec.get("rule") else [])
            for r in fired:
                count[r] += 1
                if r not in example:
                    sw = f", {rec.get('fromTier')} -> {rec.get('tier')}" if rec.get("type") == "decision" and rec.get("fromTier") is not None else ""
                    example[r] = f"{f}:{n} (call {rec.get('callNumber', rec.get('callIndex', '-'))}{sw})"
print("| Rule | Times fired | Example |\n|---|---|---|")
for r in ids + sorted(set(count) - set(ids)):
    print(f"| `{r}` | {count.get(r, 0)} | {example.get(r, 'never fired in these runs')} |")
