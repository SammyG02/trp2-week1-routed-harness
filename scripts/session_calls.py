#!/usr/bin/env python3
"""Per-call numbers from one Pi session file (agent/pi/sessions/*.jsonl), for the world's props.

Usage: scripts/session_calls.py <run-dir>
Finds the single session file under <run-dir> and prints, from the assistant messages' `usage`:
calls, calls per minute of agent time, prompt size per call (input + cacheRead), the cached share
of prompt tokens, output per call, and call latency (durationMs). Nothing is typed in by hand.
"""
import json, statistics, sys
from pathlib import Path

run = Path(sys.argv[1])
# trial/ is the copy committed to git (jobs/ is git-ignored); use it when present.
base = run / "trial" if (run / "trial").is_dir() else run
files = sorted(base.rglob("agent/pi/sessions/*.jsonl"))
if len(files) != 1:
    sys.exit(f"expected exactly one Pi session file under {run}, found {len(files)}")

calls = []
for line in files[0].read_text().splitlines():
    rec = json.loads(line)
    msg = rec.get("message") or {}
    if msg.get("role") == "assistant" and "usage" in msg:
        calls.append(msg)

if not calls:
    sys.exit("no assistant messages with usage")

u = [c["usage"] for c in calls]
prompt = [x["input"] + x["cacheRead"] for x in u]
cached = sum(x["cacheRead"] for x in u)
out = [x["output"] for x in u]
dur = [c["durationMs"] for c in calls if "durationMs" in c]
t0, t1 = calls[0]["timestamp"] - calls[0].get("durationMs", 0), calls[-1]["timestamp"]
minutes = (t1 - t0) / 60000

print(f"session file: {files[0]}")
print(f"model: {sorted({c.get('provider','?') + '/' + c.get('model','?') for c in calls})}")
print(f"calls: {len(calls)}  over {minutes:.1f} min of agent time -> {len(calls)/minutes:.1f} calls/min")
print(f"prompt tokens per call (input + cacheRead): mean {statistics.mean(prompt):.0f}, "
      f"median {statistics.median(prompt):.0f}, max {max(prompt)}")
print(f"cached share of prompt tokens: {cached}/{sum(prompt)} = {10000*cached/sum(prompt):.0f} bp")
print(f"calls with any cacheRead: {sum(1 for x in u if x['cacheRead'] > 0)}/{len(u)}")
print(f"output tokens per call: mean {statistics.mean(out):.0f}, median {statistics.median(out):.0f}, max {max(out)}")
if dur:
    print(f"call latency ms: mean {statistics.mean(dur):.0f}, median {statistics.median(dur):.0f}, max {max(dur)}")
# message.timestamp is when Pi starts the turn, before any pacer wait (harbor_ext/paced_pi.py);
# durationMs includes that wait. Pi's log (agent/pi.txt) prints each "[pacer] waited N ms" line
# after turn_start and before that turn's assistant message, so add each wait to its call.
waits = [0] * len(calls)
logs = sorted(base.rglob("agent/pi.txt"))
if len(logs) == 1:
    k, pending = 0, 0
    for line in logs[0].read_text().splitlines():
        if line.startswith("[pacer] waited "):
            pending += int(line.split()[2])
        elif '"type":"message_end","message":{"role":"assistant"' in line:
            if k < len(waits):
                waits[k] = pending
            k, pending = k + 1, 0
    if k != len(calls):
        print(f"warning: {k} assistant messages in pi.txt vs {len(calls)} in the session; pacer waits not matched")
        waits = [0] * len(calls)
sends = sorted(c["timestamp"] + w for c, w in zip(calls, waits))
busiest = max(sum(1 for t in sends if s0 <= t < s0 + 60000) for s0 in sends)
print(f"pacer waits: {sum(1 for w in waits if w)} calls held, {sum(waits) / 1000:.1f} s in all")
print(f"busiest 60 s window of request sends: {busiest} requests")
# Token load per minute (Gemini's free tier also limits tokens per minute; the pacer counts only requests).
sent = sorted(zip((c["timestamp"] + w for c, w in zip(calls, waits)), (p + o for p, o in zip(prompt, out))))
busiest_tok = max(sum(n for t, n in sent if s0 <= t < s0 + 60000) for s0, _ in sent)
print(f"busiest 60 s window of tokens sent (prompt + output): {busiest_tok}")
answered = [p for p in prompt if p > 0]  # a call that ended in an error reports 0 tokens
print(f"prompt tokens, first vs last answered call: {answered[0]} -> {answered[-1]} (prompts grow as the task goes on)")
print(f"cost reported by Pi (list prices): ${sum(x['cost']['total'] for x in u):.4f}")
print(f"stop reasons: {sorted({c.get('stopReason') for c in calls})}")
