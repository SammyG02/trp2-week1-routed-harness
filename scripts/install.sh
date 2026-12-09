#!/usr/bin/env bash
# Installs the Copperline router into the pinned Pi version.
#
#   scripts/install.sh            install for this user (Pi's settings in ~/.pi/agent)
#
# What it does:
#   1. checks that `pi --version` is the pinned version (installs it with npm if `pi` is missing);
#   2. installs the plugin's one runtime dependency (yaml, exact version from package-lock.json);
#   3. runs the plugin's type check and tests;
#   4. `pi install ./plugin`: Pi then loads the router in every session, as the model
#      `copperline/auto` (select it with `/model copperline/auto` or `pi --model copperline/auto`).
# The policy Pi uses is policy/copperline.policy.yaml in this repository (or $COPPERLINE_POLICY).
# Remove with: pi remove ./plugin
#
# Safety: this only installs. Run Pi itself in a container (the brief: Pi has no permission
# prompts and plugins run with full access); scripts/run.sh does that through Harbor.
set -euo pipefail

PI_VERSION="1.8.0"
PKG="@earendil-works/pi-coding-agent"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

if ! command -v pi >/dev/null 2>&1; then
  echo "pi not found: installing $PKG@$PI_VERSION with npm" >&2
  npm install -g --ignore-scripts "$PKG@$PI_VERSION"
fi
GOT="$(pi --version | tail -1)"
if [ "$GOT" != "$PI_VERSION" ]; then
  echo "Pi $GOT is installed; the router is built and tested on Pi $PI_VERSION." >&2
  echo "Install it with: npm install -g --ignore-scripts $PKG@$PI_VERSION" >&2
  exit 1
fi

cd "$ROOT/plugin"
npm ci --no-audit --no-fund
npm test
pi install "$ROOT/plugin"

# Check that Pi now sees the router.
pi --list-models copperline | grep -q "auto" || { echo "Pi does not list copperline/auto after install" >&2; exit 1; }
echo "Installed: Pi $PI_VERSION now offers the model copperline/auto (policy: $ROOT/policy/copperline.policy.yaml)."
