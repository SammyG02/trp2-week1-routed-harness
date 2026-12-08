#!/usr/bin/env bash
# P1.2 smoke test: one SWE-rebench task with Harbor's oracle agent (applies the reference
# solution, then runs the task's tests). No model calls, no keys used. Measures wall-clock,
# memory of the task container (sampled every 5 s), and Docker disk use before/after.
# Run after the base image is pulled (pull time is measured separately in pull.log).
set -uo pipefail
OUT="$(cd "$(dirname "$0")" && pwd)"
TASK="swe-rebench/spulec__freezegun-582"
cd "$OUT"

docker system df -v > df_before.txt 2>&1

( while true; do
    docker stats --no-stream --format '{{.Name}},{{.MemUsage}},{{.CPUPerc}}' 2>/dev/null \
      | sed "s/^/$(date +%s),/" >> mem_samples.csv
    sleep 5
  done ) &
SAMPLER=$!

date -u +%FT%TZ > run_start.txt
s=$(date +%s)
harbor run -d swe-rebench/swe-rebench-leaderboard -i "$TASK" \
  -a oracle -e docker -n 1 -r 0 -o "$OUT/jobs" --job-name oracle-smoke -y \
  > harbor.log 2>&1
rc=$?
e=$(date +%s)
kill $SAMPLER 2>/dev/null
echo "exit=$rc wall_seconds=$((e-s)) end=$(date -u +%FT%TZ)" > run_result.txt
docker system df -v > df_after.txt 2>&1
cat run_result.txt
