#!/usr/bin/env bash
# Installs the pinned toolchain inside the Codespace (a container — the only place Pi runs).
# Versions verified on 2026-12-07: npm `@earendil-works/pi-coding-agent` latest = 1.8.0 (node >=22.19.0);
# PyPI `harbor` latest = 0.28.0 (python >=3.12).
set -euo pipefail

PI_VERSION="1.8.0"
HARBOR_VERSION="0.28.0"

# uv (Python tool runner) -> Harbor CLI
curl -LsSf https://astral.sh/uv/install.sh | sh
export PATH="$HOME/.local/bin:$PATH"
uv tool install "harbor[daytona,modal,e2b]==${HARBOR_VERSION}"

# Pi, pinned. --ignore-scripts mirrors how Harbor's own Pi adapter installs it.
npm install -g --ignore-scripts "@earendil-works/pi-coding-agent@${PI_VERSION}"

echo "---- installed versions ----"
node --version
python3 --version
harbor --version || true
pi --version || true
