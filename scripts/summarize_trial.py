#!/usr/bin/env python3
"""Summarise one Harbor smoke run from its own files (numbers are computed here, never typed).

Usage: python3 scripts/summarize_trial.py <run-dir>      e.g. runs/smoke/oracle
Reads: Harbor's per-trial result.json (<run-dir>/trial/ or <run-dir>/jobs/*/*/), run_result.txt
and pull.log (our timing scripts), df_after.txt (docker system df -v), and mem_samples.csv
(run_oracle.sh: epoch,container,mem,cpu without a header; scripts/run_smoke.sh: with a header and
a cgroup peak column). Memory samples count only if they come from the trial's own containers and
fall inside the trial's start..finish time.
"""
import csv, json, re, sys
from datetime import datetime
from pathlib import Path

d = Path(sys.argv[1])
# trial/ is the copy committed to git (jobs/ is git-ignored); use it when present.
candidates = [d / "trial" / "result.json"] if (d / "trial" / "result.json").exists() \
    else sorted(d.glob("jobs/*/*/result.json"))
trial_files = [p for p in candidates if p.exists() and "trial_name" in json.loads(p.read_text())]
if len(trial_files) != 1:
    sys.exit(f"expected exactly one trial result.json under {d}, found {len(trial_files)}")
r = json.loads(trial_files[0].read_text())

t = lambda s: datetime.fromisoformat(s.replace("Z", "+00:00"))
def secs(phase):
    p = r.get(phase) or {}
    if not p.get("started_at") or not p.get("finished_at"):
        return "not recorded"
    return f"{(t(p['finished_at']) - t(p['started_at'])).total_seconds():.1f} s"

print(f"task: {r['task_name']}")
reward = (r.get("verifier_result") or {}).get("rewards", {}).get("reward")
print(f"reward: {reward}  exception: {r.get('exception_info')}")
for phase in ["environment_setup", "agent_setup", "agent_execution", "verifier"]:
    print(f"{phase}: {secs(phase)}")
start, end = t(r["started_at"]).timestamp(), t(r["finished_at"]).timestamp()
print(f"trial total (Harbor): {end - start:.1f} s")
print(f"our wall clock: {(d / 'run_result.txt').read_text().strip()}")
if (d / "pull.log").exists():
    m = re.search(r"pull_seconds=(\d+)", (d / "pull.log").read_text())
    print(f"image pull (before the run, separate): {m.group(1) if m else '?'} s")
for line in (d / "df_after.txt").read_text().splitlines():
    if line.startswith("swerebench/") or line.startswith("Build cache usage"):
        print(f"disk after: {' '.join(line.split())}")

UNITS = {"B": 1 / 2**20, "KiB": 1 / 1024, "MiB": 1, "GiB": 1024, "kB": 1e3 / 2**20, "MB": 1e6 / 2**20, "GB": 1e9 / 2**20}
def mib(usage):  # "13.49MiB / 8GiB" -> 13.49
    m = re.match(r"\s*([\d.]+)\s*([A-Za-z]+)", usage)
    return float(m.group(1)) * UNITS[m.group(2)] if m and m.group(2) in UNITS else None

trial = r["trial_name"].lower()
kept, peaks = [], []
for row in csv.reader(open(d / "mem_samples.csv")):
    if len(row) < 3 or row[0] == "epoch":
        continue
    try:
        ts = float(row[0])
    except ValueError:
        continue
    if trial not in row[1].lower() or not (start <= ts <= end):
        continue
    kept.append(mib(row[2]))
    if len(row) >= 5 and row[4].strip().isdigit():
        peaks.append(int(row[4]) / 2**20)
kept = [k for k in kept if k is not None]
print(f"memory samples of the trial's containers, inside the trial: {len(kept)}")
if kept:
    print(f"memory, highest sample: {max(kept):.1f} MiB")
if peaks:
    print(f"memory, cgroup peak: {max(peaks):.1f} MiB")
