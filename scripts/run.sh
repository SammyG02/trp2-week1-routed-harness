#!/usr/bin/env bash
# Runs one configuration through Harbor on a list of SWE-rebench task ids, one task at a time.
#
#   scripts/run.sh <A|B|Best> <ids-file> [out-root]
#
#   A     Pi pinned to the strongest model in the pool (the policy's highest tier), default effort
#   B     Pi pinned to the cheapest model in the pool (the policy's tier 1), default effort
#   Best  Pi with the Copperline router (model copperline/auto, engine named in the policy)
#
# <ids-file>: one task id per line (e.g. spulec__freezegun-582); blank lines and # comments skipped.
# Output: <out-root>/<config>/<id>/ (default out-root: runs/), one folder per task, made by
# scripts/run_smoke.sh (Harbor's job folder, wall clock, memory and disk samples). For Best the
# router's decision records and receipt come back in .../agent/copperline/<session>.jsonl.
# An existing task folder is never overwritten: that task is skipped with a note.
#
# All three configurations run the same way: Pi 1.8.0 from the local bundle (harbor_ext/bundled_pi.py),
# max_turns 80, the same request pacer (12 a minute), Docker. Only the model differs.
# Best uses the policy's engine; COPPERLINE_ENGINE=<rules|jev> overrides it for the run.
# Keys: OPENROUTER_API_KEY and GEMINI_API_KEY from the environment, passed to Harbor as ${...}
# references, so no key value is written to the run files.
set -euo pipefail

if [ $# -lt 2 ]; then
  echo "usage: $0 <A|B|Best> <ids-file> [out-root]" >&2
  exit 2
fi
CONFIG="$1"
IDS="$2"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_ROOT="$(realpath -m "${3:-$ROOT/runs}")"
POLICY="${COPPERLINE_POLICY:-$ROOT/policy/copperline.policy.yaml}"
PY="${HARBOR_PYTHON:-$HOME/.local/share/uv/tools/harbor/bin/python}"
BUNDLE="$ROOT/vendor/pi-bundle-1.8.0-node22.23.5-linux-x64.tar.gz"

[ -f "$IDS" ] || { echo "ids file not found: $IDS" >&2; exit 2; }

# Keys: from the environment, else from the repo's git-ignored .env. Carriage returns are removed (a .env
# saved on Windows ends each line with one, and a key with it fails authentication).
if [ -z "${OPENROUTER_API_KEY:-}" ] && [ -f "$ROOT/.env" ]; then
  set -a; . <(tr -d '\r' < "$ROOT/.env"); set +a
fi
export OPENROUTER_API_KEY="${OPENROUTER_API_KEY//$'\r'/}" GEMINI_API_KEY="${GEMINI_API_KEY:-}"
GEMINI_API_KEY="${GEMINI_API_KEY//$'\r'/}"
[ -n "$OPENROUTER_API_KEY" ] || { echo "OPENROUTER_API_KEY is not set (environment or .env)" >&2; exit 2; }
[ -f "$BUNDLE" ] || { echo "Pi bundle missing: build it with scripts/build_pi_bundle.sh" >&2; exit 2; }

# The models come from the policy file, so A and B always match the pool Best routes over.
tier_model() { "$PY" -c 'import sys,yaml; t=yaml.safe_load(open(sys.argv[1]))["tiers"]; k=sorted(t, key=int); print(t[k[0] if sys.argv[2]=="low" else k[-1]]["model"])' "$POLICY" "$1"; }

COMMON=(--ak version=1.8.0 --ak max_turns=80 --ak pace_rpm=12 --ak "pi_bundle=$BUNDLE"
        --ae 'OPENROUTER_API_KEY=${OPENROUTER_API_KEY}' --ae 'GEMINI_API_KEY=${GEMINI_API_KEY}')
# Optional spend cap per run, the same for every configuration (scripts/run_heldout.sh sets it; KNOWN_GAPS G18).
if [ -n "${SPEND_CAP_USD:-}" ]; then COMMON+=(--ak "spend_cap_usd=$SPEND_CAP_USD"); echo "spend cap per run: $SPEND_CAP_USD USD"; fi
case "$CONFIG" in
  A)    AGENT=harbor_ext.bundled_pi:BundledPi; MODEL="$(tier_model high)"; EXTRA=() ;;
  B)    AGENT=harbor_ext.bundled_pi:BundledPi; MODEL="$(tier_model low)";  EXTRA=() ;;
  Best) AGENT=harbor_ext.routed_pi:RoutedPi;   MODEL=copperline/auto;      EXTRA=(--ak "policy=$POLICY")
        [ -n "${COPPERLINE_ENGINE:-}" ] && EXTRA+=(--ak "engine=$COPPERLINE_ENGINE") ;;
  *) echo "config must be A, B or Best" >&2; exit 2 ;;
esac

echo "config $CONFIG: model $MODEL (policy $POLICY)"
export PYTHONPATH="$ROOT${PYTHONPATH:+:$PYTHONPATH}"
grep -vE '^\s*(#|$)' "$IDS" | while read -r id; do
  id="${id%%[[:space:]]*}"
  out="$OUT_ROOT/$CONFIG/$id"
  if [ -e "$out/harbor.log" ]; then
    echo "skip $id: $out already holds a run"
    continue
  fi
  echo "run $CONFIG $id -> $out"
  "$ROOT/scripts/run_smoke.sh" "$out" "swe-rebench/$id" "$AGENT" -m "$MODEL" "${COMMON[@]}" "${EXTRA[@]}" || true
done
