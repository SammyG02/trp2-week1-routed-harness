#!/usr/bin/env bash
# One SWE-rebench task through Harbor, measured: wall clock, memory of the task's own containers,
# and Docker disk use before/after. Replaces runs/smoke/oracle/run_oracle.sh (kept as the record of
# the P1.2 run) with three fixes: memory is sampled only for the task's containers (not every
# container on the machine), every second, plus the container's true peak from its cgroup; and the
# sampler is stopped and waited for before the end is recorded, so no sample lands after the run.
#
# Usage: scripts/run_smoke.sh <out-dir> <task> <agent> [more harbor args...]
#   e.g. scripts/run_smoke.sh runs/smoke/pi swe-rebench/spulec__freezegun-582 pi --ak version=1.8.0
# Pull the task image first (its time is measured separately, gap G4).
# Never overwrites: refuses to run if <out-dir> already holds a run.
set -uo pipefail

if [ $# -lt 3 ]; then
  echo "usage: $0 <out-dir> <task> <agent> [more harbor args...]" >&2
  exit 2
fi
OUT="$(realpath -m "$1")"
TASK="$2"
AGENT="$3"
shift 3
if [ -e "$OUT/harbor.log" ]; then
  echo "refusing: $OUT already holds a run (nothing is overwritten)" >&2
  exit 2
fi
mkdir -p "$OUT"
cd "$OUT" || exit 2

# Docker container names are lower case; Harbor's contain the task id (e.g.
# spulec__freezegun-582__uusyqbs__env-main-1).
TASK_ID="$(printf '%s' "${TASK#*/}" | tr '[:upper:]' '[:lower:]')"
STOP="$OUT/.sampler_stop"

docker system df -v > df_before.txt 2>&1
echo "epoch,container,mem_usage,cpu,cgroup_memory_peak_bytes" > mem_samples.csv

(
  while [ ! -e "$STOP" ]; do
    ts="$(date +%s.%N)"
    docker ps --format '{{.Names}}' | grep -F -- "$TASK_ID" | while read -r name; do
      line="$(docker stats --no-stream --format '{{.Name}},{{.MemUsage}},{{.CPUPerc}}' "$name" 2>/dev/null)"
      peak="$(docker exec "$name" cat /sys/fs/cgroup/memory.peak 2>/dev/null || true)"
      [ -n "$line" ] && echo "$ts,$line,$peak"
    done >> mem_samples.csv
    sleep 1
  done
) &
SAMPLER=$!

date -u +%FT%TZ > run_start.txt
s=$(date +%s)
harbor run -d swe-rebench/swe-rebench-leaderboard -i "$TASK" \
  -a "$AGENT" -e docker -n 1 -r 0 -o "$OUT/jobs" --job-name smoke -y "$@" \
  > harbor.log 2>&1
rc=$?
e=$(date +%s)
touch "$STOP"
wait "$SAMPLER" # the last sample is written before the end is recorded
echo "exit=$rc wall_seconds=$((e-s)) end=$(date -u +%FT%TZ)" > run_result.txt
docker system df -v > df_after.txt 2>&1
cat run_result.txt
