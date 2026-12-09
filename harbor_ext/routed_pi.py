"""Harbor's Pi agent with the Copperline router: config Best.

Same agent as A and B (BundledPi: Pi from the local bundle, request pacer, max_turns), plus our
plugin, which registers the virtual model `copperline/auto` and picks the real model for every call.

How:
  1. Uploads the router into the container at /tmp/copperline, laid out as in this repo:
     plugin/src/*.ts, plugin/node_modules/yaml (its only runtime dependency) and policy/*.yaml.
     The task folder is not touched.
  2. Harbor passes one extension file to Pi (the max_turns one, where the pacer also lives). This
     class adds an import of the router to that same file and calls it, so Pi loads both.
  3. Sets COPPERLINE_TRACE_DIR to the agent's log folder, so the router's decision trace comes
     back with Harbor's logs (agent/copperline/<session>.jsonl), never into the task folder.

Use (run from the repo root; keys are passed as ${...} references, so Harbor stores no values):
  PYTHONPATH=. harbor run ... -m copperline/auto \
      --agent-import-path harbor_ext.routed_pi:RoutedPi \
      --ak version=1.8.0 --ak max_turns=80 --ak pace_rpm=12 --ak pi_bundle=vendor/...tar.gz \
      --ae 'OPENROUTER_API_KEY=${OPENROUTER_API_KEY}' --ae 'GEMINI_API_KEY=${GEMINI_API_KEY}'
Options: --ak policy=<path> (default policy/copperline.policy.yaml), --ak prices=<path>,
         --ak engine=<rules|jev> (default: the policy's engine).
"""
from __future__ import annotations

import shutil
import tempfile
from pathlib import Path

from pydantic import Field

from harbor_ext.bundled_pi import BundledPi, BundledPiOptions

REPO = Path(__file__).resolve().parent.parent
REMOTE_ROOT = "/tmp/copperline"
REMOTE_ENTRY = f"{REMOTE_ROOT}/plugin/src/index.ts"
TRACE_SUBDIR = "copperline"


class RoutedPiOptions(BundledPiOptions):
    policy: str | None = Field(default=None, description="Routing policy YAML (default: policy/copperline.policy.yaml).")
    prices: str | None = Field(default=None, description="Prices YAML (default: policy/prices.yaml).")
    engine: str | None = Field(default=None, description="Engine to use instead of the policy's (rules or jev); sets COPPERLINE_ENGINE.")


def stage_router(dest: Path, policy: Path, prices: Path) -> None:
    """Copy what the router needs at run time into dest, in the repo's layout."""
    src = REPO / "plugin" / "src"
    shutil.copytree(src, dest / "plugin" / "src", ignore=shutil.ignore_patterns("*.test.ts"))
    shutil.copytree(REPO / "plugin" / "node_modules" / "yaml", dest / "plugin" / "node_modules" / "yaml")
    shutil.copy(REPO / "plugin" / "package.json", dest / "plugin" / "package.json")
    (dest / "policy").mkdir()
    shutil.copy(policy, dest / "policy" / "copperline.policy.yaml")
    shutil.copy(prices, dest / "policy" / "prices.yaml")


def add_router(extension_source: str) -> str:
    """The max_turns extension with the router imported and started from its default function."""
    header = f'import copperline from "{REMOTE_ENTRY}";\n'
    marker = "export default function (pi: any) {"
    if marker not in extension_source:
        raise ValueError("Harbor's max_turns extension changed shape; cannot add the router")
    body = extension_source.replace(marker, marker + "\n  copperline(pi);", 1)
    return header + body


class RoutedPi(BundledPi):
    options_model = RoutedPiOptions
    options: RoutedPiOptions

    def _paths(self) -> tuple[Path, Path]:
        policy = Path(self.options.policy or REPO / "policy" / "copperline.policy.yaml").resolve()
        prices = Path(self.options.prices or REPO / "policy" / "prices.yaml").resolve()
        for p in (policy, prices):
            if not p.is_file():
                raise FileNotFoundError(p)
        return policy, prices

    async def install(self, environment) -> None:
        await super().install(environment)
        policy, prices = self._paths()
        with tempfile.TemporaryDirectory(prefix="copperline-") as tmp:
            stage = Path(tmp) / "copperline"
            stage_router(stage, policy, prices)
            await environment.upload_dir(stage, REMOTE_ROOT)
        await self.exec_as_root(environment, command=f"chmod -R a+rX {REMOTE_ROOT}")

    async def run(self, instruction, environment, context) -> None:
        if self.options.max_turns is None:
            raise ValueError("RoutedPi needs max_turns: the router rides in Harbor's max_turns extension file")
        if (self.model_name or "") != "copperline/auto":
            raise ValueError("RoutedPi runs the router; use -m copperline/auto")
        trace_dir = (self.environment_logs_dir / TRACE_SUBDIR).as_posix()
        await self.exec_as_agent(environment, command=f"mkdir -p {trace_dir}")
        self._router_env = {"COPPERLINE_TRACE_DIR": trace_dir}
        if self.options.engine:
            self._router_env["COPPERLINE_ENGINE"] = self.options.engine
        return await super().run(instruction, environment, context)

    async def exec_as_agent(self, environment, command, env=None, cwd=None, timeout_sec=None):
        extra = getattr(self, "_router_env", None)
        if extra and env is not None:  # only Pi's run command passes env
            env = {**env, **extra}
        return await super().exec_as_agent(environment, command, env=env, cwd=cwd, timeout_sec=timeout_sec)

    async def _write_max_turns_extension(self, environment, max_turns: int) -> str:
        original = self._build_max_turns_extension
        self._build_max_turns_extension = lambda n: add_router(original(n))  # type: ignore[method-assign]
        try:
            return await super()._write_max_turns_extension(environment, max_turns)
        finally:
            del self._build_max_turns_extension
