# Copperline Router: a model router for the Pi coding agent

A Pi plugin that picks, before every model call and for every sub-task, which model and reasoning effort does the
next piece of work. It prices every switch against the warm prompt cache, keeps a readable policy
([POLICY.md](POLICY.md)) separate from the engines that advise it, explains itself (`/route`, a receipt at the end
of each task, one trace record per decision), and can be switched off with one command.

How it works: [DESIGN.md](DESIGN.md). The rules in plain words: [POLICY.md](POLICY.md).

## Pinned platform

| Component | Version |
|---|---|
| Pi (`@earendil-works/pi-coding-agent`) | **1.8.0** |
| Node | 22.23.5 in the task containers (Pi needs ≥ 22.19) |
| Harbor (`harbor`, PyPI) | **0.28.0** |
| Harbor agent adapter, A and B | `harbor_ext.bundled_pi:BundledPi`: Harbor's built-in `pi` agent, with Pi installed from a local bundle and a request pacer |
| Harbor agent adapter, Best | `harbor_ext.routed_pi:RoutedPi`: the same, plus this plugin, which registers the model `copperline/auto` |
| Plugin / policy | plugin **0.3.1**, policy **0.8.0** |

## Install the plugin (one command)

```
scripts/install.sh
```
Checks that Pi 1.8.0 is installed (installs it with npm if `pi` is missing), installs the plugin's one dependency,
runs its type check and tests, and runs `pi install ./plugin`. Pi then offers the model `copperline/auto`.
Remove it with `pi remove ./plugin`. Pi has no permission prompts, so run it only inside a container.

In Pi: `/model copperline/auto` turns routing on; `/route` explains the latest decisions and the cost so far;
`/route off` keeps every later call on the model in use (`/route on` to undo); `COPPERLINE_OFF=1` starts Pi with
routing off; `/route engine jev` or `/route engine rules` swaps the engine for the session.

## Run a configuration through Harbor (one command)

```
scripts/run.sh <A|B|Best> <file-with-task-ids> [out-root]
```
- **A**: Pi pinned to the policy's strongest model (Gemini 4 Hydrogen), default effort.
- **B**: Pi pinned to the cheapest model (DeepSeek V4.1 Flash), default effort (Pi's default is high thinking; Best's tier 1 runs DeepSeek at low: KNOWN_GAPS G21).
- **Best**: Pi with the router, engine `rules` (named in the policy; `COPPERLINE_ENGINE=jev` overrides it).

All three use the same Pi bundle, the same 80-turn limit, the same request pacer (12 calls a minute) and the same
65,536-token output cap per call, on Docker. For the held-out ids, `scripts/run_heldout.sh <ids> <out-root>` runs
A, B and Best of each task side by side, pulls the next image ahead, reruns infrastructure errors, and applies one
spend cap per run sized to the remaining OpenRouter budget (KNOWN_GAPS G18; `--dry-run` prints the plan).
Each task goes to `<out-root>/<config>/<task-id>/` (default out-root: `runs/`); a task that already has a run
is skipped. Needs Docker, Harbor 0.28.0 (`uv tool install harbor==0.28.0`), `OPENROUTER_API_KEY` in the
environment, and the Pi bundle in `vendor/` (git-ignored; build it with `scripts/build_pi_bundle.sh`).

Then build the results and the decision records from the run files:
```
scripts/make_results.py HELDOUT.md <out-root> --out RESULTS.md --traces traces/
```
The Python scripts need PyYAML 6.0.4 (the dev container installs it; elsewhere `pip install pyyaml==6.0.4`).

## Model pool

| Tier | Model | Through | $ per 1M tokens, list (input / output / cached input) |
|---|---|---|---|
| 1 | DeepSeek V4.1 Flash | OpenRouter | 0.12 / 0.48 / 0.0024 |
| 2 | Gemini 4 Hydrogen | OpenRouter | 1.50 / 7.50 / 0.075 |

Two model makers (DeepSeek, Google), one API (OpenRouter; KNOWN_GAPS G12). Tier 2 costs 12.5x tier 1 per input
token and 15.6x per output token. Prices and cache behaviour, with sources and dates: [policy/prices.yaml](policy/prices.yaml).
How the pool got here (three pools tried, 8–9 Dec): [NOTES.md](NOTES.md).

## What we found that the documentation does not say

1. **Google's own API rejects a conversation another model started.** A step down from Hydrogen (through
   OpenRouter) to Flash Lite on Google's API ended the session with a 400: Google requires a `thought_signature`
   on replayed tool calls, and Pi strips other models' signatures. Fixed by putting every tier on one API.
   Evidence: `runs/tuning/p0.3.0/`, `experiments/midrun/route-2-step-down/`.
2. **Pi 1.8.0 does not retry Google's free-tier per-minute 429**, because its text says "quota exceeded … billing".
   One burst ended a session. Evidence: `runs/smoke/pi/`; KNOWN_GAPS G10.
3. **OpenRouter bills DeepSeek V4.1 Flash at the price of whichever host serves it**: 0.89x to 2.10x the listed
   price per host (1.17x over 313 calls), while Hydrogen is billed exactly at list. It keeps a session on one host
   (292 of 293 consecutive calls). Evidence: [experiments/openrouter-hosts/](experiments/openrouter-hosts/).
4. **A switch back to a model used earlier is nearly warm**: that model still has its last prompt cached (DeepSeek
   read 44,224 of 49,229 tokens). Pricing it raised the switch estimates from 0.60x to 0.91x of the real cost.
   Evidence: [experiments/estimate-check/](experiments/estimate-check/).

## Credits, and what is ours

- **Pi** (Earendil Works, MIT): the process runner in [plugin/src/delegate.ts](plugin/src/delegate.ts) (spawning
  `pi --mode json` and reading its `message_end` events) is adapted from Pi's example extension
  `examples/extensions/subagent/index.ts`; marked in the file. The rest of `plugin/` is ours.
- **Harbor** (Apache-2.0): `harbor_ext/` subclasses Harbor's built-in Pi agent (`harbor.agents.installed.pi.Pi`) and keeps
  its install steps and max-turns extension. Ours: the request pacer (`paced_pi.py`), installing Pi from a local
  bundle (`bundled_pi.py`, `scripts/build_pi_bundle.sh`) and loading the router (`routed_pi.py`).
- **Ours**: the plugin (`plugin/src/`), the policy and price files, and every script in `scripts/`.
- **Prior work, not used:** `pi-jev-router` 0.5.0 (named by the brief), `pi-task-router` (3 Dec) and
  `pi-subagent-tiers` (4 Dec) were found (research/2026-12-07-platform-and-providers.md §5) but not read; no code
  or design was taken from them. The `jev` engine calls TypeSafe's Jev model through Pi's own `classify` API.

## Where things are

| Path | What |
|---|---|
| [plugin/src/](plugin/src/) | The router: `index.ts` (Pi hooks, trace, `/route`), `policy.ts` (rules), `cost.ts` (switch pricing), `features.ts` and `signals.ts` (what the session shows), `engines/` (rules, jev), `delegate.ts` (sub-tasks), `receipt.ts` |
| [policy/](policy/) | The policy file and the prices |
| [harbor_ext/](harbor_ext/) | Harbor agent adapters |
| [scripts/](scripts/) | install, run, results, estimate checks; `explain_decision.py` (one decision in plain words, or `--random 5`), `rule_examples.py` (how often each rule fired, with an example), `check_routing_matches.py` (routed model = answering model) |
| `runs/`, `traces/` | Harbor output per configuration and task; decision records of the Best runs |
| [RESULTS.md](RESULTS.md), [FAILURES.md](FAILURES.md), [CLAIMS.md](CLAIMS.md), [KNOWN_GAPS.md](KNOWN_GAPS.md), [MEMO.md](MEMO.md) | Results and what they mean |
| [PREDICTIONS.md](PREDICTIONS.md), [interim/](interim/) | The interim: world, scenarios, predictions |

## Development environment

The repo opens in a dev container (`.devcontainer/`). Runs use Harbor with Docker on a 16 GB Windows 11 PC (WSL2).
API keys live in a git-ignored `.env`. Tests: `cd plugin && npm test`.
