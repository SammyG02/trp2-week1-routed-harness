#!/usr/bin/env python3
"""Checks that every routing decision's model is the model Pi recorded for that call.

For each router trace (Harbor runs: <trial>/agent/copperline/*.jsonl; experiments: trace*.jsonl next to a
session file), pairs the routed requests in order with the answers in Pi's session file and compares
provider/model. Prints mismatches and a total.
Usage: python3 scripts/check_routing_matches.py [root ...]   (default: runs experiments)
"""
import glob, json, os, sys

def pairs(root):
    for tr in glob.glob(f"{root}/**/agent/copperline/*.jsonl", recursive=True):
        agent = os.path.dirname(os.path.dirname(tr))
        yield tr, glob.glob(f"{agent}/pi/sessions/*.jsonl")
    for tr in glob.glob(f"{root}/**/trace*.jsonl", recursive=True) + glob.glob(f"{root}/**/traces/*.jsonl", recursive=True):
        d = os.path.dirname(tr)
        if d.endswith("traces"):
            d = os.path.dirname(d)
        yield tr, glob.glob(f"{d}/session*.jsonl") + glob.glob(f"{d}/sessions/*.jsonl")

def main(roots):
    """Pairs by order: every routed request (user, continuation or retry; not "direct", which is Pi's own
    summary request) gets exactly one answer in Pi's session file, a failed one included. Pairing by callIndex
    breaks after a compaction (it counts the answers left in the context) and after a failed call."""
    runs = total = bad = 0
    for root in roots:
        for tr, sessions in pairs(root):
            if len(sessions) != 1:
                continue
            answers = []
            for line in open(sessions[0]):
                m = json.loads(line).get("message", {})
                if m.get("role") == "assistant":
                    answers.append((f"{m['provider']}/{m['model']}", m.get("stopReason")))
            routed = [d for d in map(json.loads, open(tr)) if d.get("type") == "decision" and d.get("reason") != "direct"]
            runs += 1
            if len(routed) != len(answers):
                print(f"COUNT {tr}: {len(routed)} routed requests, {len(answers)} answers (a run cut off mid-call, or a request routed outside the task)")
            for k, (d, (model, stop)) in enumerate(zip(routed, answers)):
                total += 1
                if d["model"] != model:
                    bad += 1
                    print(f"MISMATCH {tr} request {k} (callIndex {d.get('callIndex')}, {d['reason']}): routed {d['model']}, answered by {model} ({stop})")
    print(f"traces {runs}, routed requests checked {total}, mismatches {bad}")

main(sys.argv[1:] or ["runs", "experiments"])
