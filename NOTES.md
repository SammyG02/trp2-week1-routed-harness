# Working notes and decision log

Dated, append-only. Facts here are either **verified** (with how) or marked **unverified**. Nothing unverified goes into graded documents.

## 2026-12-07 (Mon)

### Verified
- Pi package `@earendil-works/pi-coding-agent` latest = **1.8.0**, requires node >=22.19.0. *How:* `npm view` on 2026-12-07.
- Harbor (PyPI `harbor`) latest = **0.28.0**, requires python >=3.12; extras `daytona`, `modal`, `e2b` exist. *How:* PyPI JSON API on 2026-12-07.
- The tenx documents were updated on 2026-12-07 (only configs A, B, Best on a shared held-out list; deadlines 20:00 UTC). *How:* compared old vs updated .docx text.

### From documentation, still to confirm in our own runs
- Pi `pi.registerVirtualModel(...)` with `route(request, ctx)` runs before every provider request (Pi docs, virtual-models page).
- Whether `pi.setModel()` during an agent run reaches the next LLM call — third-party code says no; test P1.4.
- Harbor's built-in `pi` agent runs `pi --print --mode json` and records input/cache/output tokens + cost (Harbor source `agents/installed/pi.py`).
- `ibragim-badertdinov/swe-rebench-07-2026` has 111 tasks in Go, Java, Python, Rust, TypeScript (Harbor hub page).

### Not used as a source
- LangChain video "How to Build a Model Router in the Harness": not used as evidence (its thread count differs from the brief's). Cited at most as prior work, after checking the written post.

### Decisions
- Dev environment: GitHub Codespace (container; Pi never runs on the Windows host).
- Benchmark runs: Daytona sandboxes (fallbacks Modal, E2B).
- Engine 1: no-LLM rules. Engine 2: cheap hosted LLM judge.
- Repo created **private**; visibility to be changed once tenx confirms grader access (P0.3).
- **Pending:** API budget mode and model pool (P1.8), after measuring one real task.

### Open questions for tenx (P0.3)
- How many held-out ids, and when on Friday does the list arrive?
- Repo public or private? How does the grader get access?
- Is the Monday Sim Hours sitting still happening?

## 2026-12-07 (Mon, evening) — research round 1
Full notes with sources: [research/2026-12-07-platform-and-providers.md](research/2026-12-07-platform-and-providers.md). Pi and Harbor were downloaded as packages and read, not run.

### Verified (key points; section numbers refer to the research note)
- SWE-rebench leaderboard tasks ask for 1 CPU / **8 GB memory / 16 GB disk** (850 of 860; 10 ask for 16 GB memory). *How:* Harbor Hub manifest, revision 2 (§1.1).
- Daytona caps a sandbox at **10 GB disk**; E2B Hobby also 10 GB and 1-hour sessions; Modal: 512 GiB default disk, runs up to 24 h, $30/month free credit. *How:* official pages (§1.3).
- Pi: `route()` runs before every request; the agent loop re-reads model and level before each request (`prepareRequest`). *How:* Pi docs + pi-agent-core code (§2.1). This replaces the earlier note "third-party code says no" — the mid-run test (P1.4) is still required.
- Harbor installs Pi `@latest` unless `--ak version=…` is given; Harbor's token/cost totals skip Pi `usage` entries (cache warming, `appendUsage`); rate-limit errors are retried with the reward marked invalid. *How:* Harbor 0.28.0 code (§3).
- Free models are priced $0 in Pi's catalog, and only Anthropic models carry cache lifetimes there. *How:* pi-ai catalog files (§2.3).
- Gemini: Hydrogen, 3.8 Flash, 3.6 Flash, 3.5 Flash-Lite have a free tier; changing `thinking_level` on Gemini 4 busts 100% of the cache. *How:* Google's pricing and caching pages (§4.1).

### Unverified, to check
- Free-tier limits for Gemini (shown only in AI Studio) and Groq (free-plan table not readable) — read them in the consoles (P0.2).
- Modal's maximum sandbox memory (not stated) — P1.2.
- Harbor `gemini` vs Pi `google` provider name — P1.3.

### Decisions
- **Benchmark runs: Modal sandboxes, Modal only for now** (replaces "Daytona" above). All held-out runs (A, B, Best) on Modal, so that time figures compare like with like.
- Possible backup, not set up: a second, better 16 GB PC for **tuning runs only**, if the Modal cost measured in P1.2 shows $30/month is too tight. Pi only inside Docker there; our keys removed afterwards.

### Modal account (P0.1)
- Observed at sign-up (Modal dashboard, 2026-12-07): "You have $1 of $30/mo in free credits. Add a payment method to unlock the rest." The pricing page did not say this. We work within the $1 of free credit.
- Token created in the Modal web UI (not installed on the laptop); stored as Codespaces secrets `MODAL_TOKEN_ID`, `MODAL_TOKEN_SECRET` (user, 2026-12-07).
- **Spending rule (Samuel asked for very conservative use):** nothing runs on Modal before P1.2; the first run is one oracle task, one at a time, no retries, with a time cap; measure its cost before anything else. Every further Modal run needs the user's OK with an expected cost stated first. Before adding a card, check for a spending limit.

### Decision update (2026-12-07, late) — better PC does the heavy work
- Samuel has a better PC for the whole week: Windows 11, 16 GB RAM, about 200 GB free disk. WSL2 + Docker Desktop and long runs are agreed.
- **Heavy work moves to that PC** (replaces "Modal only for now" above): repo opened in a local dev container (same `.devcontainer/`), Harbor with `-e docker`. Smoke tests, experiments and tuning run there at no cost.
- **Held-out runs:** decided Thursday from the time per task measured on the PC. All of A, B and Best on the PC if 60 runs fit before Sat 23:00 EAT; otherwise all on Modal (card + spending limit). Never split configurations across machines.
- Modal and the Codespace become backups. Keys on the PC live in a git-ignored `.env`, never committed.
- Unverified, to check at install: Docker Desktop licence terms; how much memory WSL2/Docker gets by default (set about 12 GB in `.wslconfig`).

## 2026-12-07 (Mon, night) → 2026-12-08 — setting up the better PC (P0.6)

### Machine, verified on the PC
- Windows 11 Home, 15.2 GB usable RAM, **one drive (C:) with ~79 GB free** — not ~200 GB as assumed in HANDOFF.md. *How:* `Get-PSDrive` on 2026-12-07. Task images must be pruned between tasks.
- Hardware virtualisation on (`VirtualizationFirmwareEnabled = True`).

### What was installed, and how (each step had a reason)
| Step | How | Why this way |
|---|---|---|
| `.wslconfig` | `memory=10GB, processors=4, swap=8GB` in `C:\Users\<user>\.wslconfig` | Each task asks for 8 GB; leaves ~5 GB for Windows. Docker reports 4 CPUs / ~10 GB after restart. |
| WSL 3.0.1 | Microsoft Store (winget id `9P9TQF7MRM4R`) | `wsl --install` downloads from GitHub releases, which stalled at 0.4%. |
| VirtualMachinePlatform | `dism /enable-feature` (admin) | Needed by WSL 2. |
| Docker Desktop 4.102.0 | Official installer from desktop.docker.com, Authenticode signature checked ("Docker Inc", Valid) | — |
| Ubuntu 26.04 LTS | `wsl --install -d Ubuntu --web-download` | Avoids the GitHub route. User `samuel`. |
| Docker ↔ Ubuntu | Docker Desktop → Settings → WSL integration → Ubuntu | Without it Ubuntu has no Docker. Afterwards WSL had to be restarted (`wsl --shutdown`) so the new `docker` group applied. |
| Repo in WSL | cloned from the Windows checkout (commit 5403385), remote reset to GitHub | Faster file access for containers; avoids a GitHub download. The Windows copy is a leftover. |
| GitHub CLI on Windows | skipped | Its download (GitHub releases) stalled. |

### Network on this PC (observed; it varies by hour)
- GitHub **release** downloads: 0–80 KB/s, often time out (gh, `wsl --install`, uv installer, docker-compose/buildx). github.com, ghcr.io, npm, PyPI: reachable, 1–4 s per request.
- General speed: ~1 MB/s early evening (Cloudflare test), **~0.2 MB/s around 23:00 EAT**; base image layers pulled at ~17 KB/s at that time. Docker Hub ~1.4 MB/s at 21:00.
- Dev container tool gives up on a feature download after ~10 s (failed twice at 10.0 s; the same 60 KB file took 7 s by hand). The VS Code server download (~60 MB) was cut by `ECONNRESET`.
- **Consequence for P1.2 / Thursday:** SWE-rebench task images are large; at these speeds pulling one image may take a long time. P1.2 must measure image pull time separately from task time. Keep in mind for "PC or Modal" for the held-out runs.

### Dev container changes made because of the network (see `.devcontainer/`)
- docker-in-docker feature **copied into the repo** (`.devcontainer/features/docker-in-docker/`, v2.17.0, SHA-256 equals ghcr's digest; see its SOURCE.md). Options `installDockerBuildx: false`, `dockerDashComposeVersion: "none"` because those parts download from GitHub releases; engine, buildx and `docker compose` v2 still come from packages.microsoft.com.
- Python feature: `installTools: false` — its optional tools step (pipx + 12 linters) failed with "Cannot write the shared pip path". Python 3.12 itself builds.
- `setup.sh`: uv from **PyPI** instead of astral.sh (GitHub releases); `UV_PYTHON_DOWNLOADS=never` so uv uses the container's Python.
- Keys: `.env` (git-ignored, `chmod 600`) loaded with `runArgs --env-file`; `initializeCommand: touch .env` so the build never fails for a missing file. The Codespace still uses Codespaces secrets.

### Docker Desktop licence (verified 2026-12-08)
- docs.docker.com/subscription/desktop-license: "Docker Desktop is free for:" small businesses (fewer than 250 employees AND less than $10 million in annual revenue), "Personal use", "Education", "Non-commercial open source projects". "Personal use" is not defined; no line names individual training. Our use (one trainee's learning project, personal plan) reads as personal/education use. Not legal advice; full terms are in the Docker Subscription Service Agreement (not read).

### P0.2 — free-tier limits, read in the consoles on 2026-12-08 (screenshots by Samuel)
Google AI Studio → Rate Limit (project's free tier):

| Model | RPM | TPM | RPD |
|---|---|---|---|
| Gemini 4 Hydrogen | 5 | 250K | 20 |
| Gemini 3.8 Flash | 5 | 250K | 20 |
| Gemini 3.6 Flash | 5 | 250K | 20 |
| Gemini 3.5 Flash Lite | 15 | 250K | 500 |
| Gemini Decision 1 | 200 | 50K | 10K |
| Gemini 4 Neon / 4 Carbon | 0 | 0 | 0 |

Groq console → Settings → Limits (organisation, free plan):

| Model | RPM | RPD | TPM | TPD |
|---|---|---|---|---|
| openai/gpt-oss-120b | 30 | 1K | 8K | 200K |
| openai/gpt-oss-20b | 30 | 1K | 8K | 200K |
| openai/gpt-oss-safeguard-20b | 3 | 1K | 2K | 200K |
| qwen/qwen3.8-27b | 30 | 1K | 8K | 200K |

OpenRouter `:free` models (docs, research note §4.3): 20 RPM, 50/day under 10 credits purchased, 1,000/day with at least 10.

**What this suggests (to confirm with P1.3's real calls and tokens per task):**
- Hydrogen, 3.8 Flash and 3.6 Flash allow **20 requests/day**. An agent makes many calls per task, so these free tiers likely can't carry A on the held-out list.
- Groq's **8K tokens/minute** is smaller than one typical agent request later in a task. *TO-TEST:* whether Groq rejects a single request larger than the TPM limit.
- Decision 1 (10K/day) fits engine 2 (small judge calls).
- → Free tiers alone very likely can't run A/B/Best on the held-out list; **Mode S (small paid budget)** looks necessary. Decision stays with Samuel at P1.8, after P1.3.

### Keys
- Gemini, Groq, OpenRouter keys created by Samuel (2026-12-08) and stored in the PC's `.env`, plus a new Modal token. Not yet added as Codespaces secrets (backup).
