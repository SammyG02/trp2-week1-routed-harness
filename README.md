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

## Run a configuration
*TBD* — one command: `scripts/run.sh <A|B|Best> <file-with-task-ids>`.

## Model pool
*TBD* (decided after measuring a real task; ≥2 providers, priciest ≥3× the cheapest per token).

## Development environment
This repo opens in a GitHub Codespace (`.devcontainer/`). Pi has no permission prompts, so it only runs inside the Codespace or Harbor's sandboxes — never on a personal machine with personal credentials. API keys are Codespaces secrets.

Benchmark runs use Harbor with **Modal** sandboxes (`-e modal`): every SWE-rebench task asks for 8 GB memory and 16 GB disk, which Modal's limits allow (Daytona's and E2B's free tiers cap disk at 10 GB). See [research/2026-12-07-platform-and-providers.md](research/2026-12-07-platform-and-providers.md) §1.

## Prior work and credits
*TBD.*

## Project tracking
[TODO.md](TODO.md) · [TRACEABILITY.md](TRACEABILITY.md) · [NOTES.md](NOTES.md) · [KNOWN_GAPS.md](KNOWN_GAPS.md) · [FAILURES.md](FAILURES.md)
