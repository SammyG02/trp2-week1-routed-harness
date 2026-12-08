"""Harbor's Pi agent plus a request pacer, so free-tier per-minute limits are not hit.

Why: Google's free-tier 429 says "Quota exceeded ... billing", and Pi 1.8.0 treats that text as
not retryable, so one burst over the limit ends the session (KNOWN_GAPS G10). Pausing before a
call that would go over the limit avoids the 429 instead of recovering from it.

Use:  harbor run ... --agent-import-path harbor_ext.paced_pi:PacedPi \
          --ak version=1.8.0 --ak max_turns=80 --ak pace_rpm=12 ...
(run from the repo root so `harbor_ext` is importable; set PYTHONPATH=. if needed).

How: Harbor's Pi agent already writes one extension file and passes it to Pi with --extension
(the max_turns one). This subclass appends the pacer to that same file, so nothing else in
Harbor's Pi agent changes. The pacer is a `before_provider_request` handler; Pi awaits it before
every model request (pi-coding-agent 1.8.0 dist/core/extensions/runner.js, emitBeforeProviderRequest),
so waiting there delays the request. It keeps the start times of the last minute's requests and
waits until fewer than `pace_rpm` remain. It does not change the payload, the model or anything
the model sees. Each wait is printed to Pi's stderr as one "[pacer] waited ..." line.

Fairness: the pacer is not part of the router. To compare A, B and Best fairly, run all three
with the same pace_rpm. It counts only this Pi process's requests; other processes on the same
key are not seen.
"""
from __future__ import annotations

from pydantic import Field

from harbor.agents.installed.pi import Pi, PiOptions


class PacedPiOptions(PiOptions):
    pace_rpm: int | None = Field(
        default=None,
        ge=1,
        description="Most model requests Pi may start in any 60 s window (unset: no pacing).",
    )


def pacer_extension_body(pace_rpm: int, window_ms: int = 60_000) -> str:
    """TypeScript statements for inside the extension's default function (variable `pi`)."""
    return f"""
  // --- request pacer (harbor_ext/paced_pi.py) ---
  const paceRpm = {pace_rpm};
  const windowMs = {window_ms};
  const started: number[] = [];
  pi.on("before_provider_request", async () => {{
    for (;;) {{
      const now = Date.now();
      while (started.length > 0 && now - started[0] >= windowMs) started.shift();
      if (started.length < paceRpm) {{
        started.push(now);
        return undefined;
      }}
      const waitMs = windowMs - (now - started[0]) + 250;
      process.stderr.write(`[pacer] waited ${{waitMs}} ms: ${{started.length}} requests in the last ${{windowMs / 1000}} s (limit ${{paceRpm}})\\n`);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }}
  }});
"""


class PacedPi(Pi):
    options_model = PacedPiOptions
    options: PacedPiOptions

    async def run(self, instruction, environment, context) -> None:
        if self.options.pace_rpm is not None and self.options.max_turns is None:
            raise ValueError("PacedPi needs max_turns: the pacer rides in Harbor's max_turns extension file")
        return await super().run(instruction, environment, context)

    async def _write_max_turns_extension(self, environment, max_turns: int) -> str:
        source = self._build_max_turns_extension(max_turns)
        if self.options.pace_rpm is not None:
            end = source.rstrip().rfind("}")
            source = source[:end] + pacer_extension_body(self.options.pace_rpm) + source[end:]
        await self._ensure_config_dir(environment)
        from harbor.agents.installed.pi import _MAX_TURNS_EXTENSION_FILENAME, _REMOTE_PI_CONFIG_DIR

        path = (_REMOTE_PI_CONFIG_DIR / _MAX_TURNS_EXTENSION_FILENAME).as_posix()
        await self._upload_config_text(
            environment, content=source, remote_path=path, filename=_MAX_TURNS_EXTENSION_FILENAME
        )
        return path
