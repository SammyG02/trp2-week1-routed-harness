# Copperline Router — a model router for the Pi coding agent

> **Status: work in progress (TRP2 Week 1).** Sections marked *TBD* are filled in as the work is done.

A Pi plugin that decides, before each LLM call and for each sub-task, which model and reasoning effort does the next piece of work. It prices every switch against the warm prompt cache, keeps a readable policy separate from the engines that advise it, explains itself (`/route`, receipts), and can be switched off with one command.

## Pinned platform
| Component | Version | Verified |
|---|---|---|
| Pi (`@earendil-works/pi-coding-agent`) | 1.8.0 | npm, 2026-12-07 |
| Node | ≥ 22.19 (Pi requirement) | npm metadata |
| Harbor (`harbor`, PyPI) | 0.28.0 | PyPI, 2026-12-07 |
| Python | ≥ 3.12 (Harbor requirement) | PyPI metadata |
| Harbor agent adapter | *TBD* (custom `RoutedPi`, extending Harbor's built-in `pi` agent) | |

## Install
*TBD* — one command (`scripts/install.sh`).

## Install and run
- Install the router into Pi 1.8.0: `scripts/install.sh` (Pi then offers the model `copperline/auto`).
- Run a configuration through Harbor (Docker): `scripts/run.sh <A|B|Best> <file-with-task-ids> [out-root]`.
  A = Pi pinned to the policy's top tier, B = pinned to tier 1, Best = Pi with the router.
  Harbor's agent adapters: `harbor_ext/bundled_pi.py` (A, B) and `harbor_ext/routed_pi.py` (Best).

## Model pool
Chosen 8 Dec (P1.8); gpt-oss-120b removed 9 Dec (policy v0.3.0) after it failed the same task in 3 of 3
sessions; tier 1 moved to OpenRouter (v0.4.0) because a step down to Google's own API breaks the session
(NOTES.md 9 Dec). Tier 1 changed to DeepSeek V4.1 Flash in v0.5.0 (it solved the tuning task pinned; NOTES.md 9 Dec).
Tier 2 costs 12.5× tier 1 per input token, 15.6× per output token. Set in
`policy/copperline.policy.yaml`; prices in `policy/prices.yaml` (OpenRouter's and Google's own price lists, 8 Dec).

| Tier | Model | Through | $ per 1M tokens (in / out / cached in) | Paid? |
|---|---|---|---|---|
| 1 | deepseek-v4.1-flash | OpenRouter | 0.12 / 0.48 / 0.0024 | paid |
| 2 | gemini-4-hydrogen | OpenRouter | 1.50 / 7.50 / 0.075 | paid |

Config A runs tier 2 on every call, config B tier 1. Best starts each task on tier 1. Both models come through
OpenRouter (KNOWN_GAPS G12). All three configurations keep the same request pacing (12 a minute). Both tiers draw on a $10 OpenRouter balance (the key itself has a $100 limit and no daily limit, checked 9 Dec). A, B and Best all use this same
pool and the same pacing, so their results compare fairly.

## Development environment
This repo opens in a dev container (`.devcontainer/`) — locally through VS Code Dev Containers, or as a GitHub Codespace. Pi has no permission prompts, so it only runs inside containers (the dev container, Harbor's task containers) or cloud sandboxes — never directly on a host machine. API keys are project-only keys, kept in a git-ignored `.env` locally or as Codespaces secrets.

The routing rules in plain words: [POLICY.md](POLICY.md).

Benchmark runs use Harbor with **Docker on a 16 GB Windows 11 machine** (`-e docker`, from the same dev container opened locally); **Modal** sandboxes (`-e modal`) are the backup. Every SWE-rebench task asks for 8 GB memory and 16 GB disk (Daytona's and E2B's free tiers cap disk at 10 GB). See [research/2026-12-07-platform-and-providers.md](research/2026-12-07-platform-and-providers.md) §1.

## Prior work and credits
*TBD.*

## Project tracking
[TODO.md](TODO.md) · [TRACEABILITY.md](TRACEABILITY.md) · [NOTES.md](NOTES.md) · [KNOWN_GAPS.md](KNOWN_GAPS.md) · [FAILURES.md](FAILURES.md)
