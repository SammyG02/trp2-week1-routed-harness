#!/usr/bin/env bash
# Runs A, B and Best on every held-out id: the three configurations of one task at the same time (they share
# the task's image), one task after another, while the next task's image is pulled in the background.
#
#   scripts/run_heldout.sh <ids-file> <out-root> [--dry-run]
#
# - Each configuration runs through scripts/run.sh, exactly as it would alone (same agent, pacer, limits).
# - Images are pulled before the task starts: Harbor gives the environment 6 minutes to start, and a pull on
#   this PC can take 10 (KNOWN_GAPS G4; a timeout here was EnvironmentStartTimeoutError in tuning).
# - Infrastructure errors: a run that ended with an exception before any model call is moved aside to
#   <out-root>/<config>/<id>.infra-<n> (kept, listed in RESULTS.md, never counted) and run again, at most twice.
#   A run in which the model was called is never run again, whatever its outcome.
# - Everything is logged to <out-root>/heldout.log.
set -uo pipefail

[ $# -ge 2 ] || { echo "usage: $0 <ids-file> <out-root> [--dry-run]" >&2; exit 2; }
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
IDS_FILE="$1"
OUT="$(realpath -m "$2")"
DRY="${3:-}"
PY="${HARBOR_PYTHON:-$HOME/.local/share/uv/tools/harbor/bin/python}"
mkdir -p "$OUT"
LOG="$OUT/heldout.log"
log() { echo "$(date -u +%FT%TZ) $*" | tee -a "$LOG"; }

mapfile -t IDS < <("$PY" -c 'import re,sys
seen=[]
for t in re.findall(r"\b[A-Za-z0-9][A-Za-z0-9_.-]*__[A-Za-z0-9_.-]+-\d+(?:_[A-Za-z]+)*\b", open(sys.argv[1]).read()):
    if t not in seen: seen.append(t)
for t in seen: print(t)' "$IDS_FILE")   # prints nothing when there are no ids
[ ${#IDS[@]} -gt 0 ] || { echo "no task ids in $IDS_FILE" >&2; exit 2; }
log "held-out run: ${#IDS[@]} ids from $IDS_FILE -> $OUT (commit $(git -C "$ROOT" rev-parse --short HEAD))"

# Money: one spend cap per run for every configuration, set so that even if A and Best hit it on every task
# (B costs ~0.03), every task's three runs fit in what can still be spent, less a small reserve:
#   cap = (budget - reserve) / (tasks x 2.1), at most MAX_CAP. SPEND_CAP_USD overrides it.
# Before each task the budget is read again; if it no longer covers that task's worst case, the run stops.
RESERVE=0.30; MAX_CAP=0.75
BUDGET="$("$PY" "$ROOT/scripts/openrouter_budget.py")" || { log "cannot read the OpenRouter budget"; exit 2; }
if [ -z "${SPEND_CAP_USD:-}" ]; then
  SPEND_CAP_USD="$("$PY" -c 'import sys; b,r,n,m=map(float,sys.argv[1:]); print(f"{max(0.0, min(m, (b - r) / (n * 2.1))):.2f}")' "$BUDGET" "$RESERVE" "${#IDS[@]}" "$MAX_CAP")"
fi
export SPEND_CAP_USD
log "budget $BUDGET USD for ${#IDS[@]} tasks; spend cap per run $SPEND_CAP_USD USD (worst case per task $("$PY" -c 'import sys; print(f"{2.1*float(sys.argv[1]):.2f}")' "$SPEND_CAP_USD") USD)"
"$PY" -c 'import sys; sys.exit(0 if float(sys.argv[1]) >= 0.10 else 1)' "$SPEND_CAP_USD" || { log "spend cap below 0.10 USD: too little money for this many tasks; stopping before any run"; exit 3; }
covers_next() { "$PY" -c 'import sys; sys.exit(0 if float(sys.argv[1]) >= 2.1*float(sys.argv[2]) else 1)' "$("$PY" "$ROOT/scripts/openrouter_budget.py")" "$SPEND_CAP_USD"; }

image_of() { local id="$1"; echo "swerebench/sweb.eval.x86_64.$(echo "${id/__/_1776_}" | tr 'A-Z' 'a-z'):latest"; }
pull() {
  local img; img="$(image_of "$1")"
  if docker image inspect "$img" >/dev/null 2>&1; then return 0; fi
  [ "$DRY" = "--dry-run" ] && { log "would pull $img"; return 0; }
  log "pull $img"
  local t0=$SECONDS
  if docker pull -q "$img" >>"$OUT/pull.log" 2>&1; then log "pulled $img in $((SECONDS - t0)) s"; else log "PULL FAILED $img"; fi
}

# 0 model calls and an exception = infrastructure error (the agent never reached the model).
infra_error() {
  "$PY" - "$1" <<'EOF'
import json, sys
from pathlib import Path
d = Path(sys.argv[1])
res = [p for p in sorted(d.glob("jobs/*/*/result.json")) if "trial_name" in json.loads(p.read_text())]
if not res:
    sys.exit(0 if (d / "harbor.log").exists() else 1)   # ran but no trial result: infrastructure
r = json.loads(res[-1].read_text())
reward = ((r.get("verifier_result") or {}).get("rewards") or {}).get("reward")
calls = 0
for f in res[-1].parent.glob("agent/pi/sessions/*.jsonl"):
    for line in f.read_text().splitlines():
        m = json.loads(line).get("message") or {}
        if m.get("role") == "assistant":
            calls += 1
sys.exit(0 if (reward is None and r.get("exception_info") and calls == 0) else 1)
EOF
}

run_one() {  # config id
  local cfg="$1" id="$2" tries=0 f
  f="$(mktemp)"; echo "$id" > "$f"
  while :; do
    if [ "$DRY" = "--dry-run" ]; then log "would run $cfg $id"; break; fi
    "$ROOT/scripts/run.sh" "$cfg" "$f" "$OUT" >>"$OUT/$cfg.log" 2>&1
    if infra_error "$OUT/$cfg/$id" && [ $tries -lt 2 ]; then
      tries=$((tries + 1))
      mv "$OUT/$cfg/$id" "$OUT/$cfg/$id.infra-$tries"
      log "INFRA $cfg $id: moved to $id.infra-$tries, running again"
      continue
    fi
    log "done $cfg $id: $(tr '\n' ' ' < "$OUT/$cfg/$id/run_result.txt" 2>/dev/null)"
    break
  done
  rm -f "$f"
}

pull "${IDS[0]}"
for i in "${!IDS[@]}"; do
  id="${IDS[$i]}"
  pull "$id"                                     # usually already there
  next=""; [ $((i + 1)) -lt ${#IDS[@]} ] && next="${IDS[$((i + 1))]}"
  [ -n "$next" ] && { pull "$next" & PULL_PID=$!; }
  if [ "$DRY" != "--dry-run" ] && ! covers_next; then
    log "STOP before task $((i + 1))/${#IDS[@]} $id: the budget left no longer covers a task's worst case"
    [ -n "$next" ] && wait "$PULL_PID"
    break
  fi
  log "task $((i + 1))/${#IDS[@]} $id: A, B and Best"
  run_one A "$id" & a=$!
  run_one B "$id" & b=$!
  run_one Best "$id" & c=$!
  wait $a $b $c
  [ -n "$next" ] && wait "$PULL_PID"
done
log "all ${#IDS[@]} ids done"
