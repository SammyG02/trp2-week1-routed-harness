"""Harbor's Pi agent (with our pacer), installed from a local bundle instead of the internet.

Why: Harbor's Pi agent installs nvm from GitHub, then Node and Pi, inside every task container.
On the PC used for runs, 3 of 3 installs failed on 8 Dec when the GitHub download broke off,
before any model call (runs/smoke/pi-openrouter-free*). Every held-out run installs Pi this way, so
a flaky download would end runs for reasons that have nothing to do with routing.

How: scripts/build_pi_bundle.sh builds one .tar.gz holding a Node 22 binary and Pi, installed the
same way Harbor installs it (npm -g --ignore-scripts). This agent:
  1. checks the bundle's sha256 against its manifest, and that the manifest's Pi version is the
     one asked for with --ak version=...;
  2. copies the bundle into the container and checks the sha256 again there;
  3. unpacks it into ~/.pi-bundle and writes ~/.nvm/nvm.sh as a one-line PATH setting, because
     Harbor's Pi agent runs every Pi command as ". ~/.nvm/nvm.sh; pi ...";
  4. writes ~/.pi/agent/settings.json with cacheWarming "off": Pi's default ("idle") may send extra
     cache-refresh requests, which would add cost and cache reads that no task call made;
  5. runs "pi --version", as Harbor's own install does.
Nothing else in Harbor's Pi agent or in PacedPi changes: same run command, same max_turns and
pacer extension, same model and keys. A, B and Best all install Pi this way.

Use:  harbor run ... --agent-import-path harbor_ext.bundled_pi:BundledPi \
          --ak version=1.8.0 --ak max_turns=80 --ak pace_rpm=12 \
          --ak pi_bundle=vendor/pi-bundle-1.8.0-node22.23.5-linux-x64.tar.gz ...
"""
from __future__ import annotations

import hashlib
import json
import shlex
from pathlib import Path

from pydantic import Field

from harbor_ext.paced_pi import PacedPi, PacedPiOptions

_REMOTE_BUNDLE = "/tmp/pi-bundle.tar.gz"
_BUNDLE_DIR = "$HOME/.pi-bundle"


class BundledPiOptions(PacedPiOptions):
    pi_bundle: str | None = Field(
        default=None,
        description="Path to a bundle from scripts/build_pi_bundle.sh (unset: Harbor's online install).",
    )


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def load_bundle(bundle: str, want_version: str | None) -> tuple[Path, dict]:
    """The bundle file and its manifest, after checking the file and the Pi version."""
    path = Path(bundle).expanduser().resolve()
    manifest_path = path.with_name(path.name.removesuffix(".tar.gz") + ".json")
    if not path.is_file() or not manifest_path.is_file():
        raise FileNotFoundError(
            f"Pi bundle or its manifest missing: {path} / {manifest_path}. "
            "Build it with scripts/build_pi_bundle.sh."
        )
    manifest = json.loads(manifest_path.read_text())
    got = _sha256(path)
    if got != manifest["sha256"]:
        raise ValueError(f"Pi bundle {path.name}: sha256 {got} does not match its manifest")
    if want_version is None or want_version == "latest":
        raise ValueError("A Pi bundle needs an exact --ak version=..., matching the bundle")
    if manifest["pi_version"] != want_version:
        raise ValueError(
            f"Pi bundle holds Pi {manifest['pi_version']}, but version={want_version} was asked for"
        )
    return path, manifest


def install_command(sha256: str) -> str:
    """Shell run as the agent user, after the bundle is copied to _REMOTE_BUNDLE."""
    return (
        "set -euo pipefail; "
        f'echo "{sha256}  {_REMOTE_BUNDLE}" | sha256sum -c - >/dev/null; '
        # A task container starts fresh, so there is no old bundle to clear first.
        f'mkdir -p "{_BUNDLE_DIR}" "$HOME/.nvm"; '
        f'tar -xzf {_REMOTE_BUNDLE} -C "{_BUNDLE_DIR}"; '
        # Harbor runs Pi as ". ~/.nvm/nvm.sh; pi ...": make that file put the bundle on PATH.
        f"printf '%s\\n' {shlex.quote('export PATH=\"$HOME/.pi-bundle/bin:$PATH\"')} > \"$HOME/.nvm/nvm.sh\"; "
        ". \"$HOME/.nvm/nvm.sh\"; "
        # Same Pi settings for A, B and Best: no cache-warming requests (Pi docs/settings.md).
        'mkdir -p "$HOME/.pi/agent"; '
        "printf '%s\\n' '{\"cacheWarming\": \"off\"}' > \"$HOME/.pi/agent/settings.json\"; "
        "pi --version"
    )


class BundledPi(PacedPi):
    options_model = BundledPiOptions
    options: BundledPiOptions

    async def install(self, environment) -> None:
        if self.options.pi_bundle is None:
            return await super().install(environment)
        if self.mcp_servers:
            raise ValueError("BundledPi does not install the Pi MCP adapter; run without MCP servers")
        path, manifest = load_bundle(self.options.pi_bundle, self._version)
        await environment.upload_file(path, _REMOTE_BUNDLE)
        # The copy is made by root; let the agent user read it.
        await self.exec_as_root(environment, command=f"chmod 644 {_REMOTE_BUNDLE}")
        await self.exec_as_agent(environment, command=install_command(manifest["sha256"]))
