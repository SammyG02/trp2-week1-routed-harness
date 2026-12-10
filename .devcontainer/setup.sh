#!/usr/bin/env bash
# Installs the pinned toolchain inside the Codespace (a container — the only place Pi runs).
# Versions verified on 2026-12-07: npm `@earendil-works/pi-coding-agent` latest = 1.8.0 (node >=22.19.0);
# PyPI `harbor` latest = 0.28.0 (python >=3.12).
set -euo pipefail

PI_VERSION="1.8.0"
HARBOR_VERSION="0.28.0"

# Slow networks: wait longer and retry more before a download counts as failed
# (pip's default read timeout of 15 s failed on the better PC, 2026-12-08).
export PIP_DEFAULT_TIMEOUT=120 PIP_RETRIES=10
export UV_HTTP_TIMEOUT=300

# uv (Python tool runner) -> Harbor CLI
# uv comes from PyPI, not astral.sh: the astral.sh installer downloads from GitHub releases,
# which time out on the better PC's network (2026-12-07).
python3 -m pip install --user --disable-pip-version-check uv
# PyYAML for the scripts that read the policy and price files (scripts/make_results.py and others); same version as Harbor's.
python3 -m pip install --user --disable-pip-version-check pyyaml==6.0.4
export PATH="$HOME/.local/bin:$PATH"
# Use the container's Python 3.12; never let uv fetch its own Python (that download also comes from GitHub).
export UV_PYTHON_DOWNLOADS=never
uv tool install "harbor[daytona,modal,e2b]==${HARBOR_VERSION}"

# Pi, pinned. --ignore-scripts mirrors how Harbor's own Pi adapter installs it.
npm install -g --ignore-scripts "@earendil-works/pi-coding-agent@${PI_VERSION}"

echo "---- installed versions ----"
node --version
python3 --version
harbor --version || true
pi --version || true
