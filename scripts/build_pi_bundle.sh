#!/usr/bin/env bash
# Builds one file holding Node and Pi, so a task container needs no download to install Pi.
#
# Why: Harbor's Pi agent installs nvm from GitHub, Node from nodejs.org and Pi from npm inside every
# task container. On the PC used for runs, 3 of 3 installs failed on 8 Dec when the GitHub download
# broke off (runs/smoke/pi-openrouter-free*, "curl 92 ... stream was not closed cleanly"), before
# any model call. harbor_ext/bundled_pi.py copies this file into the container instead.
#
# What goes in:
#   bin/node  the Node 22 binary this dev container already runs (installed by nvm from nodejs.org)
#   Pi        installed fresh into the bundle the same way Harbor does it:
#             npm install -g --ignore-scripts @earendil-works/pi-coding-agent@<version>
# Output (git-ignored): vendor/pi-bundle-<pi>-node<node>-linux-x64.tar.gz and a .json manifest
# with both versions and the file's sha256, which bundled_pi.py checks before and after copying.
#
# Usage: scripts/build_pi_bundle.sh [pi-version]     (default 1.8.0)
set -euo pipefail

PI_VERSION="${1:-1.8.0}"
PKG="@earendil-works/pi-coding-agent"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="$ROOT/vendor"

NODE_BIN="$(command -v node)"
NODE_VERSION="$(node --version)"           # e.g. v22.23.5
case "$NODE_VERSION" in
  v22.*) ;;
  *) echo "need Node 22 (Harbor installs 22); found $NODE_VERSION" >&2; exit 1 ;;
esac
[ "$(uname -m)" = "x86_64" ] || { echo "task images are x86_64; this machine is $(uname -m)" >&2; exit 1; }

NAME="pi-bundle-${PI_VERSION}-node${NODE_VERSION#v}-linux-x64"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

mkdir -p "$STAGE/bin" "$OUT_DIR"
cp "$NODE_BIN" "$STAGE/bin/node"

# --prefix makes "-g" install into the stage: lib/node_modules/<pkg> and the bin/pi link.
# --prefer-offline uses npm's local cache when it has the package (slow network).
PATH="$STAGE/bin:$PATH" npm install -g --prefix "$STAGE" --ignore-scripts --prefer-offline \
  --no-audit --no-fund "$PKG@$PI_VERSION"

# The bundle must work on its own: run it with only the stage's bin on PATH (plus system tools).
GOT="$(env -i HOME="$STAGE" PATH="$STAGE/bin:/usr/bin:/bin" pi --version | tail -1)"
[ "$GOT" = "$PI_VERSION" ] || { echo "bundle runs pi $GOT, expected $PI_VERSION" >&2; exit 1; }

# gzip, not xz: tar and gzip are in every task image we have seen; xz may not be.
tar -czf "$OUT_DIR/$NAME.tar.gz" -C "$STAGE" .
SHA="$(sha256sum "$OUT_DIR/$NAME.tar.gz" | cut -d' ' -f1)"
NODE_SHA="$(sha256sum "$STAGE/bin/node" | cut -d' ' -f1)"
cat > "$OUT_DIR/$NAME.json" <<EOF
{
  "file": "$NAME.tar.gz",
  "sha256": "$SHA",
  "pi_package": "$PKG",
  "pi_version": "$PI_VERSION",
  "node_version": "$NODE_VERSION",
  "node_binary_sha256": "$NODE_SHA",
  "built_utc": "$(date -u +%FT%TZ)"
}
EOF
echo "built $OUT_DIR/$NAME.tar.gz ($(du -h "$OUT_DIR/$NAME.tar.gz" | cut -f1)), sha256 $SHA"
