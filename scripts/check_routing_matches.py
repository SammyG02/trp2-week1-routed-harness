"""Checks that every routing decision's model is the model Pi recorded for that call.

For each router trace (Harbor runs: <trial>/agent/copperline/*.jsonl; experiments: trace*.jsonl next to a
session file), pairs decision N (by callIndex, task calls only) with the N-th assistant message in Pi's
session file and compares provider/model. Prints mismatches and a total.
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
    runs = total = bad = 0
    for root in roots:
        for tr, sessions in pairs(root):
            if len(sessions) != 1:
                continue
            answers = []
            for line in open(sessions[0]):
                m = json.loads(line).get("message", {})
                if m.get("role") == "assistant":
                    answers.append(f"{m['provider']}/{m['model']}")
            runs += 1
            for line in open(tr):
                d = json.loads(line)
                if d.get("type") != "decision" or d.get("reason") == "direct" or "callIndex" not in d:
                    continue
                i = d["callIndex"]
                if i < len(answers):
                    total += 1
                    if d["model"] != answers[i]:
                        bad += 1
                        print(f"MISMATCH {tr} call {i}: routed {d['model']}, answered by {answers[i]}")
    print(f"traces {runs}, decisions checked {total}, mismatches {bad}")

main(sys.argv[1:] or ["runs", "experiments"])
