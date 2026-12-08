# Working notes and decision log

Dated, append-only. Facts here are either **verified** (with how) or marked **unverified**. Nothing unverified goes into graded documents.

**In short (as of 8 Dec, evening):**
- Our runs happen on a PC in a local Docker setup. One test task passed with Harbor's oracle
  (P1.2), with Pi on Gemini (P1.3), and with Pi plus our request pacer.
- Google's free tier allows 15 requests a minute. Pi stops a session on that 429 instead of
  waiting (KNOWN_GAPS G10). Our pacer keeps Pi at 12 requests a minute, and that run had no 429.
- The Interim world and scenarios are drafted in `interim/`, and the predictions in
  PREDICTIONS.md. Nothing has been sent to Sim Hours yet.
- Old entries below are kept as they were written. Newer entries correct older ones.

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

### Decision update (2026-12-07, late) — the better PC does the heavy work
- Samuel has a better PC for the whole week: Windows 11, 16 GB RAM, about 200 GB free disk (later measured: ~79 GB). WSL2 + Docker Desktop and long runs are agreed.
- **Heavy work moves to that PC** (replaces "Modal only for now" above): repo opened in a local dev container (same `.devcontainer/`), Harbor with `-e docker`. Smoke tests, experiments and tuning run there at no cost.
- **Held-out runs:** decided Thursday from the time per task measured on the PC. All of A, B and Best on the PC if 60 runs fit before Sat 23:00 EAT; otherwise all on Modal (card + spending limit). Never split configurations across machines.
- Modal and the Codespace become backups. Keys on the PC live in a git-ignored `.env`, never committed.
- Unverified, to check at install: Docker Desktop licence terms; how much memory WSL2/Docker gets by default (set about 12 GB in `.wslconfig`).

## 2026-12-08 (Tue, early) — the better PC set up (P0.6)

### Verified
- Free disk on the PC: ~79 GB on C: (its only drive), not ~200 GB as assumed. Task images must be pruned between tasks. *How:* `Get-PSDrive`, 2026-12-07.
- Docker sees 4 CPUs and ~10 GB memory (limit set in `.wslconfig`). Each task asks for 1 CPU / 8 GB, so one task at a time. *How:* `docker info`.
- Docker Desktop licence: free for "Personal use", "Education" and small businesses ("fewer than 250 employees AND less than $10 million in annual revenue"). Our use (one trainee's learning project, Personal plan) fits. *Source:* docs.docker.com/subscription/desktop-license, read 2026-12-08.

### Observed: the PC's network
- Downloads from GitHub releases mostly time out, and overall speed is slow and varies with the time of day. Pulling a large task image may take a long time, so P1.2 must time the image pull separately from the task (gap G4). This feeds Thursday's PC-or-Modal decision.

### Why `.devcontainer/` differs from a standard setup (because of the network)
- `features/docker-in-docker/`: the official add-on (v2.17.0) copied into the repo, because downloading it hit the build tool's ~10 s limit. Unmodified: its SHA-256 matches the registry's digest (see its SOURCE.md). Buildx and standalone docker-compose are switched off because they download from GitHub releases; `docker compose` v2 still comes from Microsoft's packages.
- Python add-on: `installTools: false`. Its optional tools step failed; Python 3.12 itself installs.
- `setup.sh`: uv installed from PyPI, not astral.sh (which downloads from GitHub releases); `UV_PYTHON_DOWNLOADS=never`.

### P0.2 — free-tier limits (read in the Gemini and Groq consoles, 2026-12-08)
| Gemini model | Requests/min | Tokens/min | Requests/day |
|---|---|---|---|
| Gemini 4 Hydrogen | 5 | 250K | 20 |
| Gemini 3.8 Flash | 5 | 250K | 20 |
| Gemini 3.6 Flash | 5 | 250K | 20 |
| Gemini 3.5 Flash Lite | 15 | 250K | 500 |
| Gemini Decision 1 | 200 | 50K | 10K |
| Gemini 4 Neon, 4 Carbon | no free tier (0) | | |

| Groq model | Requests/min | Requests/day | Tokens/min | Tokens/day |
|---|---|---|---|---|
| openai/gpt-oss-120b | 30 | 1K | 8K | 200K |
| openai/gpt-oss-20b | 30 | 1K | 8K | 200K |

OpenRouter `:free`: 20 requests/min; 50/day (1,000/day after buying at least 10 credits). *Source:* research note §4.3.

**Implication, to confirm with P1.3's real calls and tokens per task:** 20 requests/day (Hydrogen, 3.8 and 3.6 Flash) and Groq's 8K tokens/minute look too small for an agent working through the held-out list. Decision 1 (10K/day) suits engine 2. So free tiers alone probably can't carry A, B and Best, and Mode S is likely. Samuel decides at P1.8.

## 2026-12-08 — Sim Hours: how the interim is built
- The world and scenarios are authored by connecting Claude Code to Sim Hours **over MCP** ("Connect for this assignment" on the project page, then choose this assignment on the consent page). Sim Hours supplies the authoring prompts and resources; there is no format file.
- **One shot:** "your first world draft becomes this project's world". Nothing is created in Sim Hours until Samuel has reviewed the repo draft and says "send" (our working rule).
- Admission checklist on the page: the world compiles · in the target domain (software) · observability (dashboards, traces, logs, metrics, alerts or CI) · enough components · ≥3 admitted scenarios (max 10) · each admitted scenario's sealed half complete.
- Deadline: the page shows 12/12 22:00, but Samuel confirmed the interim is due **Wed 9 Dec, 23:00 EAT**. We work to Wednesday.
- To find out in P0.4: what "compiles" means, how many components are enough, and whether the world can be read back to save in `interim/world/`.

## 2026-12-08 — Assignment documents re-read
Read: the three documents in `assignment-docs/` (brief, Interim, Final; the two "Copy of" files are byte-identical to the originals). The folder is kept out of git (`.git/info/exclude`). No comments or tracked changes in them; file dates 6–7 Dec, i.e. the updated versions this plan was built from. **Nothing in them changes the plan.** What the repo had not yet captured:
- **Interim authoring wording.** The Interim doc says to author "with the authoring skill on the Author page and load it with Import & check"; `interim/world/` = "the world and scenario files as loaded with Import & check"; `interim/ADMISSION.md` = "each scenario's Admission result". Our 8 Dec note says authoring is over MCP. P0.4 must confirm the MCP route yields both of those.
- **Prior work named by the brief:** `pi-jev-router` 0.5.0 (MIT, once-per-session Jev routing), link pi.dev/packages/pi-jev-router. We may read and fork it, with credit and our own parts marked. Not yet read → P1.7. If Jev is unavailable to us we use another decision model or engine and say so ("This is not penalised").
- **Brief's claim to verify in code:** "Pi drops another model's thinking blocks after a switch, and providers differ in how they format tools and reasoning." Not checked yet → P1.11.
- **Brief's planning figures (not measurements):** a task "takes 10 to 30 minutes and needs Docker with at least 4 GB of memory; budget about 30 GB of disk". One at a time, 60 runs ≈ 10–30 h. Makes P1.2 timing and the held-out list's arrival time (P0.3) more urgent.
- **Rubric details** (interview questions, what scores 5 per row) copied into TRACEABILITY.md, "What each final rubric row needs for a 5".

## 2026-12-08 — P1.2: one SWE-rebench task with Harbor's oracle agent
Task `swe-rebench/spulec__freezegun-582`, `-a oracle -e docker`, on the better PC, 7 Dec 23:44–23:47 UTC. Evidence: `runs/smoke/oracle/` (Harbor's own result files, our timing script `run_oracle.sh`, `docker system df` before/after). Figures below are copied from `runs/smoke/oracle/summary.txt`, which `scripts/summarize_trial.py` computes from those files.
- **The pipeline works:** reward 1.0, no exception. The task filter needs the full name (`-i "swe-rebench/spulec__freezegun-582"`; the bare id matches nothing).
- **Time:** environment_setup 119.8 s (Harbor builds the task's Dockerfile on top of the pulled image; its `uv` install step pipes a download into `sh`, so the build passes even if the download fails, and this task's tests do not use `uv`: whether the download worked is unknown — check in P1.3 if Pi's install needs it), agent_execution 0.6 s, verifier 2.0 s; Harbor's trial total 133.7 s; our wall clock 168 s. The oracle does no model calls, so this is the fixed cost per task, not an agent's time.
- **Image pull, timed separately (gap G4):** 2123 s. Not a clean figure: 5 of the image's 7 layers already existed from an earlier, interrupted pull, so a fresh pull of a new task image may take longer. Pulling before timing starts works (Harbor reused the local image).
- **Disk:** the task image is 4.98 GB; the build left 1.39 GB of build cache.
- **Memory: not measured.** The 5-second `docker stats` sampler caught only 2 samples (13.49 MiB, 11.39 MiB), before the 2-second verifier ran. P1.3 (a real agent, minutes long) must sample every second or read the container's peak memory instead.
- **Not done yet:** pruning the image. P1.3 runs the same task, and pulling it again would cost another ~35 min on this connection, so the image is kept until P1.3 is done.
- **Sampler check (code review, 8 Dec):** `run_oracle.sh` sampled every container on the machine every 5 s and did not wait for its sampler before recording the end. Checked against the record: both samples above come from this trial's container and fall inside the trial (23:46:52 and 23:46:58 UTC; the verifier ended 23:46:55), so the P1.2 figures stand. The script is kept unchanged as the record of P1.2. From P1.3 on, use `scripts/run_smoke.sh`: it samples only the task's containers, every second, adds the container's true peak (`/sys/fs/cgroup/memory.peak`, cgroup v2 here; read with `docker exec`, tested 8 Dec), waits for the sampler before recording the end, and refuses to overwrite an existing run. `scripts/summarize_trial.py` now keeps only samples from the trial's own containers inside the trial's time window (two trials of the same task can run at once: seen 8 Dec).

## 2026-12-08 — P0.4: Sim Hours over MCP, read-only
Connected in Claude Code as the MCP server `swan`, bound to the Week 1 Interim assignment. **Nothing was created or saved in Sim Hours.** `world_save_draft` and `scenario_save_draft` are blocked by deny rules in `~/.claude/settings.json`. The only tools called were reads: `ask_search`/`ask_get` (the Sim Hours docs, no model call), `unit_kinds`, `component_palette`, `component_interface`, `scenario_sealed_template`, `scenario_catalog`, `play_catalogue`, `tag_keys`. Two calls were refused (below). Not used: `ask_question` (spends the Ask budget), and every tool that writes or starts something (`attempt_start`, `agent_register`, `world_repin`, `run_*`). Sources are the Sim Hours docs as `ask_get` returned them: `docs/agents/connect-mcp.md` (sections "Compose a world…", "The tools", "Resources and prompts", "Work on an assignment (bound connections)"), `docs/help/scenarios-to-write.md`, `docs/glossary.md`.

### Verified
- **The connection is bound to the assignment.** Its tools are the assignment's permission set. That is why they differ from the server's general instructions: there is no `content_*`, `world_list`, `admission_run` or `assignment_submit` on it. Calls outside the assignment's world or domain answer `not_granted_here`: `world_agent_pack` and `content_versions` on the one world we can see (`slide-agent-platform`) were both refused. "Every write on a bound connection is recorded in the assignment's activity", and the tutor sees it (connect-mcp.md).
- **Resources are not served on this connection.** `ListMcpResourcesTool` returns none, and `swan://guides/authoring`, `swan://catalog` and `swan://schemas/world.v2` all answer "not found". So **we cannot read the `simhours-world-author` / `simhours-scenario-author` skill text here**. It ships inside a world's agent pack (glossary, "Agent pack"), and the only world we may pack is our own, which does not exist yet.
- **Format (world v2).** `{id, version, domain, title, components: [{id, use, props, title, layout}], connectors: [{id, from: a.port, to: b.port, kind}], context}`. `use` is either a built-in unit `builtin/<kind>@1` (20 kinds; `unit_kinds`) or a published composed component `<domain>/<slug>@<version>`. A world that uses composed components is stored as a world v2 with id `<domain>/<slug>`. Connector kinds: `batch`, `cdc`, `query`, `stream`.
- **What "compiles" means.** The world compiles when `world_validate` / `world_compose` return no issues. Each issue has a path, a code (`unit_kind_unknown`, `ref_unknown`, `version_not_published`, `connector_unknown`, `port_direction`, `port_schema_mismatch`, `prop_unknown`, `kind_param_invalid`…) and a hint. The result also says "whether world_save_draft can store it". Both tools say "Writes nothing". `world_simulate` runs a headless episode with planted faults and also writes nothing.
- **"Import & check" exists over MCP:** `scenario_check` = "Compile uploaded files in memory and run every admission check on them (the Author page's Import & check); keeps nothing". Its input is base64 files: `world.yaml`, `scenario.yaml`, `sealed.yaml`, `rubric.yaml`. "A world.yaml alone is compiled and linted as a world." This answers the Interim doc's wording: `interim/world/` = the files we pass to `scenario_check`, and **`interim/ADMISSION.md` can be built from its per-scenario result**.
- **Admission = six checks** (glossary): schema + lints · the oracle trajectory solves it 5× (tier `high`, root cause `match`, symptom observed) · a no-op run (only waits) shows no symptom and no drift · every trivial baseline fails (abstain, blame loudest table, blame latest upstream write) · browser and headless scores match · no sealed string in any tool result.
- **Scenario files.** Public `scenario.yaml` (names the world; a structured `brief` from a template, a card per person, beats, evidence bindings). Sealed `sealed.yaml`: `faults` (id `flt-<hex>`, target, mechanism, params, `inject_at`), `answer_key` (root_causes, milestones with evidence ids, diagnostic and decoy evidence, `unsafe_action_ids`, containment and fix checks), `oracle.actions`. `rubric.yaml`: weights, penalties, tiers, `close` near-misses, and an `oracle_trajectory` whose `execute_action` steps must equal `oracle.actions` (the `oracle_mismatch` lint). Full teaching example: `scenario_sealed_template` (synthetic "Bread on the shelf"). Our draft should copy its shape, not its content.
- **Published `software/` components fit our topic directly** (`component_interface`, all 1.0.0, published, simulated):
  - `software/task-runner`: worker processes sending review/plan/summarize tasks. Faults `prompt_prefix_changed`, `retry_storm`, `traffic_spike`.
  - `software/model-router`: tiers by policy, floor paths (`review`, `plan`), fallbacks, a shared plan budget. Faults `fallback_ignores_floor`, `per_process_budgets`, `policy_field_renamed`. Observables: `below_floor`, `fallbacks`, `provider_429s`, `router_log`, `routing` dashboard.
  - `software/llm-provider`: tiers, per-key rpm/tpm, cached-token price. Faults `model_retired`, `overloaded`, `rate_limit_cut`, `slow_responses`, `usage_fields_renamed`.
  - `software/usage-meter`: spend per key, budget alert. Faults `double_counts`, `drops_events`.
  - Their ports chain exactly: runner `tasks_out` → router `tasks_in`; router `requests_out` → provider `requests_in`; provider `responses_out` → router `responses_in`; router `results_out` → runner `results_in`; provider `usage_out` (stream) → meter `usage_in`. The meter's `alerts_out` needs a receiver (e.g. `management/escalation-desk`, or a unit).
  - Also in `software/`: `api-gateway`, `auth-service`, `cron-scheduler`, `deploy-controller`, `feature-flag-service`, `job-queue`, `kv-cache`, `relational-db`, `webhook-dispatcher`.
- **Observability is covered by these parts**: each has log, metric and dashboard observables.
- **Duplicate check:** the registry tags a new item `dedupe: suspect` when its search card is very close to an existing item's (`tag_keys`). A seeded world with company "Model Compass" exists, and we cannot read it (out of target). A router world built from these same parts could be flagged; our world's title, purpose and cards should describe *our* system (Pi + our plugin), not a generic router.
- **Scenario submission** (scenarios-to-write.md): a saved draft version is submitted for review. An automatic reviewer scores it against the assignment's quality rubric (realism, observable symptoms, a fair fix, …). That score is a draft we never see; a person confirms the grade.

### Still unknown
- **"Enough components": no number found** in the docs search. Ask tenx (P0.3), or read it off the project page.
- **The authoring skills' own text.** It is not reachable before the world exists (see above). We have the schema shape (from the tool descriptions), the units, the components and the sealed/rubric template, which is enough to draft.
- **How the world itself is submitted and read back** on this connection. There is no `assignment_submit` or `content_get` in the tool list. After the one shot, `world_agent_pack` on our own world should return `world.yaml` (and the skills) for `interim/world/`. Check this right after "send".
- **Whether to run `world_validate` on our repo draft before "send".** It writes nothing and creates nothing, but it sends the draft to Sim Hours. Samuel decides.

## 2026-12-08 — Tutors on Slack; the provider name for Pi under Harbor; P1.3 started
- **Slack (pasted by Samuel, 8 Dec):** a tutor said the MCP connection is under Connect in Sim Hours and that "the authoring skill will be shared soon"; the lead tutor said "We'll be sharing more about this today". **Decision:** draft the world and scenarios in the repo now; do not send anything to Sim Hours before reading that skill.
- **Provider name, checked offline before the run (no model call):** Harbor's `parse_model_name` turns `gemini/<model>` into provider `gemini` and passes `--provider gemini` to Pi; Pi 1.8.0 answers `Unknown provider "gemini"` (`pi --provider gemini --list-models`). `google/<model>` is not resolved by Harbor (warning: "passing it unchanged to the agent") and reaches Pi as `--model google/<model>`, which Pi accepts. **Use `-m google/<model>` with `--ae 'GEMINI_API_KEY=${GEMINI_API_KEY}'`.** Harbor writes key-like variables to its saved config as `${NAME}` or a redacted form (`harbor/utils/env.py`, `templatize_sensitive_env`), so the key is not stored in `runs/`.
- **P1.3 started** 07:26 UTC: same task as P1.2, `-a pi --ak version=1.8.0 --ak max_turns=80 -m google/gemini-3.5-flash-lite` (Flash Lite: 500 requests/day on the free tier; Hydrogen's 20/day could be used up by one task). Results go in `runs/smoke/pi/`.
- **Deny list widened** (Samuel's OK): `attempt_start`, `world_repin`, `agent_register`, `ask_question` added to the Sim Hours tools blocked in `~/.claude/settings.json`.
- **Our plugin vs the Sim Hours router (8 Dec):** our loader refuses unknown keys, so the router's `policy_field_renamed` ("plugin reads a renamed field as 0") is only true of our plugin for a *missing or empty* `floors:` section (KNOWN_GAPS G9). The router's fallback and per-process-budget faults are not true of our plugin (no fallback, no request budget). Details: interim/WORLD-PLAN.md.

## 2026-12-08 — P1.3 result: Pi on Gemini 3.5 Flash Lite, one task; Pi stops on Google's free-tier 429
Run: `runs/smoke/pi/` (command in the section above). Numbers printed by `scripts/summarize_trial.py runs/smoke/pi` and `scripts/session_calls.py runs/smoke/pi`; none typed by hand.
- **Result:** reward 1.0, no exception. Harbor: environment 4.3 s, agent setup 141.5 s (installing Pi in the task container), agent run 120.8 s, verifier 1.4 s; trial 280.2 s; our wall clock 306 s. Image reused from P1.2 (no pull).
- **Memory (closes P1.2's open item):** highest 1-second sample 309.9 MiB; cgroup peak 725.0 MiB.
- **Calls and tokens:** 22 model calls in 2.1 min of agent time (10.3/min). Prompt per call: mean 9707, median 9398, max 17747 tokens. 151256 of 213563 prompt tokens (70.83%) were cache reads; 17 of 22 calls read from cache. Output per call: mean 313, median 91, max 1804. Call time: mean 2460 ms, median 1572, max 11133. Pi's cost at list prices: $0.0404 (Harbor: $0.0404, same totals).
- **Provider name:** `-m google/gemini-3.5-flash-lite` with `--ae 'GEMINI_API_KEY=${GEMINI_API_KEY}'` worked. The P1.3 risk is closed.
- **Rate limit (new finding, KNOWN_GAPS G10):** the 22nd call got Google's 429 RESOURCE_EXHAUSTED ("Quota exceeded for metric ... generate_content_free_tier_requests, limit: 15 ... Please retry in 44.5s"). Pi did not retry: `agent_end` has `willRetry: false` and there is no `auto_retry_start`. Pi's `isRetryableAssistantError` (pi-ai `dist/utils/retry.js`) checks a non-retryable list first, and it contains `quota exceeded` and `billing`; Google's per-minute message contains both. Running Pi's own function on the recorded error returns `false`. The fix had already been written, so the task still passed. On the free tier this can end a task early with an error, so benchmark runs have to count such ends separately.
- **What this changed in the draft world:** the measured values replaced the placeholders in interim/world/world.yaml. One session at the measured pace makes 10 calls/min, so four sessions on one 15/min key would make 40/min and be rate-limited with no fault at all. The draft now has 1 session (Samuel to confirm). `scripts/world_day_cost.py` showed the old $20 daily budget would be passed on a normal simulated day (after 578 min); it is now $60 (normal day $49.86, no cache hits $110.54).

## 2026-12-08 — Request pacer for Pi (Samuel's OK), tested on the same task
- **What:** `harbor_ext/paced_pi.py`, a subclass of Harbor's Pi agent, run with
  `harbor_ext.paced_pi:PacedPi` as the agent name (with `-a pi` Harbor ignores an import path:
  `harbor/agents/factory.py` `get_agent_class_from_config`), plus `--ak pace_rpm=12`. It adds a
  `before_provider_request` handler to the extension file Harbor already passes to Pi for
  `max_turns`. Pi awaits that handler before each model request (pi-coding-agent 1.8.0
  `dist/core/extensions/runner.js` `emitBeforeProviderRequest`), so the handler waits while 12
  requests have started in the last 60 s. It does not touch the request. Offline test first
  (limit 3 per 2 s): requests 1–3 at once, request 4 after 2.25 s, payload unchanged.
- **Run:** `runs/smoke/pi-paced/`, same task, model and settings as P1.3 plus `pace_rpm=12`.
  Reward 1.0, no exception, no 429; the session ended normally (`stop`). Numbers from
  `scripts/summarize_trial.py` and `scripts/session_calls.py`:
  - 35 calls (P1.3: 22) in 4.0 min of agent time; agent run 236.3 s (P1.3: 120.8 s); trial 472.0 s.
  - The pacer held 6 calls for 37.0 s in all. Most of the extra time is the extra calls and larger
    prompts (mean 13741 tokens vs 9707), not the pacer: the model took a different path this time.
  - Busiest 60 s of request sends: 12 (P1.3 without pacer: 16, and Google's limit is 15).
  - Cost at list prices $0.0690; memory peak 728.7 MiB; agent setup 217.6 s (P1.3: 141.5 s;
    Pi is installed over this PC's slow connection each trial, G4).
- **Measuring send times:** Pi's `message.timestamp` is when a turn starts, before the pacer's
  wait, and `durationMs` includes the wait (the longest call, 22731 ms, is the one held 19693 ms).
  `scripts/session_calls.py` now adds each `[pacer] waited` line in `agent/pi.txt` to the call
  that follows it. Without that it counted 13 in the busiest window, which was the script's error.
- **Limits of the fix:** it counts this one Pi process only; it does not help with daily limits
  (Flash Lite 500 requests/day; this run and P1.3 used 57) or with Groq's 8K tokens/min, which is
  below one average prompt. A, B and Best must all run with the same `pace_rpm` for a fair comparison.

## 2026-12-08 — Other free providers suggested in the meeting: NVIDIA, OpenRouter, OpenCode
- **Pi 1.8.0 has all three built in** (`docs/providers.md` lines 39, 46, 50): NVIDIA NIM (`NVIDIA_API_KEY`),
  OpenRouter (`OPENROUTER_API_KEY`), OpenCode Zen and Go (`OPENCODE_API_KEY`). Pi's model table
  (pi-ai `models.generated.js`) lists 11 NVIDIA models, all at price 0; 20 OpenRouter `:free` models; 10 OpenCode
  Zen models at price 0.
- **OpenRouter (verified, first-hand):** openrouter.ai/docs/api/reference/limits, read 8 Dec: `:free` models
  20 requests/min; 50 requests/day with less than 10 credits bought (all time), 1000/day with at least 10.
  "Making additional accounts or API keys will not affect your rate limits". Over the limit: 429 "Rate limit
  exceeded"; a negative balance gives 402 also for free models. Pi would retry that 429 (its text matches
  `rate.?limit`, not the non-retryable list).
- **OpenCode Zen (first-hand, opencode.ai/docs/zen, read 8 Dec):** "Free-tier chat models require OpenCode;
  use paid models or Go from other clients." So the free models are not usable from Pi. No numeric limits
  published. Several free models keep data to improve the model (Big Pickle, Tidepool, Seaglass, Iceman,
  Flint 40B). Pi also treats OpenCode's `FreeUsageLimitError` as not retryable (pi-ai `retry.js`).
- **NVIDIA build.nvidia.com: NOT verified.** NVIDIA's own pages read (docs.api.nvidia.com, the API
  quickstart, build.nvidia.com/explore/discover) give no number; they describe the endpoints as for
  "prototype applications". The "40 requests/min" figure comes only from third-party blogs (e.g.
  mvalentsev.github.io/awesome-free-ai-coding, klymentiev.com). One says the limit is shown on the
  account page at build.nvidia.com: Samuel can read it there. NVIDIA's 429 wording (and so whether Pi
  retries it) is unknown until a call is made.

## 2026-12-08 (evening): the Sim Hours parts checked line by line; token load; predictions
- **We read the source of the four Sim Hours parts we use** (`component_get`, 8 Dec: task-runner,
  model-router, llm-provider, usage-meter, all 1.0.0), to check every clue in our scenario drafts.
- **A mistake in our world draft, now fixed.** The simulated router always starts out reading a
  field named `floor`. Our world stored the floor under `floors`, so the router would have found
  no floor even with no fault. That would likely have failed the admission check that a world
  with no fault runs normally, and the first world we send is final. world.yaml now uses `floor`,
  and `scripts/world_day_cost.py` prints a warning if it is anything else.
- **S2's story changed.** The fault we use (`traffic_spike`) doubles the work of each running
  session. It does not add a session, so the dashboard would still say "1 processes". The story
  is now one session working through a backlog, not a second engineer joining. A wrong clue was
  also removed: the router's dashboard shows one total of 429s, not a count per model.
- **S1's number, from the script:** with the floor lost, spend falls by 51.5% (about 17 → 8 cents
  every 5 minutes on the dashboard).
- **Token load per minute (new, from `scripts/session_calls.py`).** Google's free tier also limits
  tokens: 250,000 a minute for Flash Lite (AI Studio console). In the paced run, the busiest
  minute carried 265,871 tokens (prompt + output), yet there was **no** 429. We do not know why.
  Google may not count cached tokens (77% of the prompt tokens in that run). Prompts grew from
  1,882 to 25,703 tokens over that 35-call task, so longer tasks could reach this limit. The pacer
  counts requests only.
- **PREDICTIONS.md drafted.** The Interim asks for the chance that each scenario *happens in our
  own runs this week* (not the chance it passes admission). It is scored against FAILURES.md.
  Drafted: S2 0.60, S3 0.10, S1 0.03, spare S4 0.05. We count only runs after the interim commit.
  S2 already happened once, on 8 Dec (P1.3), and the file says so.

## 2026-12-08 (late): first simulation of our world; S1 and S2 seen; a dashboard problem found
- **What we ran.** Samuel said "go" for three runs of `world_simulate` (Sim Hours runs the world
  for 40 minutes and returns every dashboard, metric and log; the tool says "Writes nothing").
  We sent the world in interim/world/world.yaml, unchanged. Nothing was saved in Sim Hours; this
  is not the one-shot world draft. Raw results, exactly as returned: `interim/sim/run1-no-fault.json`,
  `run2-s2-traffic-spike.json`, `run3-s1-policy-field-renamed.json` (fault at minute 15, seed 1).
- **Run 1, no fault: the world runs normally.** No errors, 0 rate-limited, 0 below the floor,
  review/plan always on the premium model. Spend today 122 cents after 35 minutes.
- **Run 2, S2: seen as planned.** The `pi-sessions.runners` dashboard says "sent 100, ok 75,
  rate-limited 25" every 5 minutes, and `runner_log` says "task rejected with 429 (25 in the last
  5 min)". These match `scripts/world_day_cost.py`.
- **Run 3, S1: seen as planned.** The router dashboard says "floor for review, plan: tier 0
  (plugin reads policy.floor)", the runners dashboard says "review/plan answered by the premium
  model: 0 of 17", and the `below_floor` count climbs. Spend today rises by 25 cents in 15
  minutes, against 54 in the same minutes of run 1 (the script's 51.5% drop).
- **Problem found: three parts never fill their "last 5 minutes" numbers in our world.** In all
  three runs, every "last 5 min" figure on these dashboards stays 0:
  - `model-pool.status`: "0 ok, 0 rate-limited (429)", even while 25 calls every
    5 minutes are rejected;
  - `copperline-router.routing`: "tier3 0, tier2 0, tier1 0, below floor 0, provider 429s 0";
  - `cost-meter.spend`: "last 5 min: 0 minor units, cached input share 0%", even on a normal day.
  The logs built on those numbers (`provider_log`, `router_log`, `router_429_log`) never appear.
  What does work: the runners dashboard, `runner_log`, the router's "tier N (plugin reads ...)"
  text, the providers' "limits per key: 15 rpm" text, "spend today", and the running-total
  metrics (`model-pool.rate_limited`, `copperline-router.provider_429s`, `below_floor`).
  The parts' own tests in Sim Hours pass (llm-provider's test expects `last5_throttled` 1), so
  this may be a problem of the simulator, not of our world. We do not know yet.
- **What this changes.** Clues that point at the broken numbers must change: S2 clues 2 and 3
  (provider status/log, router "provider 429s"), S1 clue 2 (`router_log`). **S3 is hit hardest:**
  its main symptom is the cached share falling from about 70% to 0, but the dashboard shows 0% on
  a normal day too. S3 has not been simulated yet.
- **After reconnecting to Sim Hours (Samuel reconnected the MCP connection; the tutors said they
  had changed something).** llm-provider is still 1.0.0 with the same hash (`e9b233d6…`), no new
  version. S2 run again with the same inputs: the result's digest is identical
  (`sha256:9cc03cd9…`), so nothing changed; the "last 5 min" numbers are still 0.
- **S3 simulated (run 5, Samuel's "do all three").** `interim/sim/run5-s3-usage-fields-renamed.json`.
  S3 still shows, but not through the cached share: "spend today" climbs about 40 cents every 5
  minutes after the change instead of about 17; the provider's own bill (`spend_minor`) stays the
  same as on a normal day (103 cents at minute 30 in both runs); at the end the meter says 248 and
  the provider 138. The log line "changelog: API v2 is now the default version for this account"
  appears at the minute of the change, and the status dashboard switches from "api v1" to "api v2".
- **Scenario draft updated to match what the simulations show.** interim/SCENARIOS-DRAFT.md: S2,
  S1 and S3 clues now use only what appeared in the runs (and say "not simulated" for actions);
  S3's symptom is now "spend today grows twice as fast", not "the cached share fell to 0". A
  script checked every number in those clues against the files in `interim/sim/`.
