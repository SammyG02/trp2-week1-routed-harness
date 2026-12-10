# TODO — TRP2 Week 1, The Routed Harness

IDs are permanent. Tick an item only when its evidence exists, and write the evidence (file path or commit) next to it.
Owner: **U** = Samuel, **C** = Claude, **U+C** = together. Requirement/deliverable IDs (R1–R9, F1–F10, I-*) are in [TRACEABILITY.md](TRACEABILITY.md).

**Deadlines:** Interim submitted 10 Dec. Final **Sat 12 Dec 20:00 UTC = 23:00 EAT**.

## Phase 0 — Accounts & prerequisites (Mon 7)
- [x] **P0.1 (U)** *Done 2026-12-07: Modal Starter account, $1 usable without a card; secrets added by Samuel (see NOTES.md "Modal account").* Sign up **Modal** (Starter, $30/month free credit; set a spending limit if a card is asked for) → API token. *Done when:* `MODAL_TOKEN_ID` and `MODAL_TOKEN_SECRET` stored as Codespaces secrets. (Changed 2026-12-07 from Daytona: Daytona caps a sandbox at 10 GB disk, every SWE-rebench task asks for 16 GB — see research note §1.)
- [ ] **P0.2 (U)** *Keys in the PC's `.env`; limits in NOTES.md (8 Dec). Left: Codespaces secrets.* Sign up free AI providers: Google AI Studio (Gemini), Groq, OpenRouter → keys. *Done when:* stored as Codespaces secrets; no personal key reused; **the free-tier limits shown in each console (AI Studio, Groq) copied into NOTES.md** (they are not published on the providers' pages).
- [ ] **P0.3 (U)** Ask tenx: held-out list size + arrival time; repo public/private & grader access; is the Monday Sim Hours sitting still on? *Done when:* answers in NOTES.md. *(The interim deadline question is settled: Samuel confirmed Wed 9 Dec, 2026-12-08.)*
- [ ] **P0.4 (U+C)** *Read-only pass done 8 Dec (NOTES.md, "P0.4: Sim Hours over MCP, read-only"): connected and bound; format, "compiles" and the Import & check route (`scenario_check`) found. Left: the number for "enough components" (not in the docs; ask tenx) and how the world is read back after "send".* *(Changed 2026-12-08: there is no format file — Sim Hours gives its authoring prompts and resources over MCP.)* Connect Claude Code to Sim Hours via the assignment's "Connect for this assignment" link (consent page → *Work on an assignment* → this assignment), then read the authoring prompts/resources **without creating anything**. *Done when:* connection works, and the world/scenario format and the meaning of "compiles" and "enough components" are written in NOTES.md, **and** we know how the MCP route gives us what the Interim doc asks for: the world and scenario files "as loaded with Import & check" (for `interim/world/`) and each scenario's Admission result (for `interim/ADMISSION.md`). The Interim doc still describes "the authoring skill on the Author page" and "Import & check" (NOTES.md, 8 Dec, "Assignment documents re-read").
- [x] **P0.5 (C)** Repo + skeleton + devcontainer. *Evidence:* commit 6d53b55, github.com/SammyG02/trp2-week1-routed-harness (private).
- [x] **P0.6 (U+C)** *Done 8 Dec: container starts; Node 22, Python 3.12, Harbor 0.28.0, Pi 1.8.0; Docker inside the container runs hello-world; all 5 keys load.* Set up the better PC (changed 2026-12-07; NOTES.md, 7–8 Dec): WSL2 + Docker Desktop, repo cloned in WSL, opened in the local dev container, keys in git-ignored `.env` wired into the container. (Codespace = backup.)

## Phase 1 — Platform proof (Mon 7)
- [x] ** *Done: README "Pinned platform".*P1.1 (C)** Harbor 0.28.0, Node, Pi 1.8.0 installed in Codespace; versions in README. *Evidence:* README "Pinned platform".
- [ ] **P1.2 (C)** *Run done 7 Dec (reward 1.0; time, disk, image size and pull time in NOTES.md 8 Dec; evidence `runs/smoke/oracle/`). Left: pruning the image (ask Samuel first). Memory measured in P1.3: peak 725.0 MiB (NOTES.md 8 Dec).* One task with `-a oracle -e docker` on the better PC; measure memory, disk, image size and wall-clock per task; prune the image afterwards. The time per task decides (on Thursday) whether held-out runs fit on the PC or go to Modal. The brief's own estimate is 10–30 min per task and about 30 GB of disk; at one task at a time, 60 runs would take roughly 10–30 h (estimate, not a measurement), so measure early. *Evidence:* `runs/smoke/oracle/`, NOTES.md.
- [ ] **P1.3 (C)** *Run done 8 Dec (reward 1.0; time, memory, calls, tokens and the provider name in NOTES.md 8 Dec; evidence `runs/smoke/pi/`). Found: Pi stops on Google's free-tier 429 (KNOWN_GAPS G10). Left: Samuel's review, then tick.* Same task with `-a pi --ak version=1.8.0` on a free model; tokens/calls/time measured; check Harbor's `gemini` vs Pi's `google` provider name works. *Evidence:* `runs/smoke/pi/`, NOTES.md.
- [x] ** *Done 9 Dec via `route()`: `experiments/midrun/route-1/`; `scripts/check_routing_matches.py` (222 decisions, 0 mismatches).*P1.4 (C)** *Via `route()` done 9 Dec: switch takes effect at the next call, `experiments/midrun/route-1/`. setModel on `turn_end` not tested (not needed by our design).* Mid-run model-change test (setModel on `turn_end`; and via `route()`). *Evidence:* `experiments/midrun/`. (R9)
- [ ] **P1.5 (C)** Does changing effort keep the cache? *Evidence:* `experiments/effort-cache/`. (Ownership)
- [x] ** *Done: `policy/prices.yaml` (source and date per price); `interim/SOURCES.md`.*P1.6 (C)** Official price + cache docs per pool provider, dated — including cache lifetimes, which Pi's catalog lacks for every provider except Anthropic. *Evidence:* `policy/prices.yaml`, SOURCES.md. (R3) *Started:* research note §4.
- [x] ** *Done 10 Dec: README "Credits": found, not read, nothing taken.*P1.7 (C)** Search for open routers released since 5 Dec. *Evidence:* README "Prior work". *Started:* research note §5 (none found first-published after 5 Dec; `pi-task-router` 3 Dec and `pi-subagent-tiers` 4 Dec to read and cite). Also read **`pi-jev-router` 0.5.0** (MIT), which the brief names as prior work we may read and fork; credit it in README if any of it is used. If Jev is not available to us, say so (the brief: "not penalised").
- [x] ** *Done 9 Dec: pool DeepSeek V4.1 Flash + Gemini 4 Hydrogen, paid, through OpenRouter (README "Model pool").*P1.8 (U+C)** *Partly done 8 Dec: $10 on OpenRouter; tier 1 Flash Lite on Google free (paced), tiers 2–3 paid through OpenRouter (README "Model pool"). 9 Dec: Samuel allows paid OpenRouter calls from now on, also to test which models to use (no waste; cost estimate before each run).* **Samuel still decides:** (a) ~~the strongest model for config A~~ *decided 9 Dec: Gemini 4 Hydrogen through OpenRouter, not Kimi K2.7 Code (NOTES.md 9 Dec)*; (b) ~~which model is "cheapest" for config B~~ *decided 9 Dec: gpt-oss-120b removed (3 of 3 failed sessions); pool = Flash Lite (tier 1, B) + Hydrogen (tier 2, A), policy v0.3.0*. Budget decision (Mode Z $0 vs Mode S ~$5–20) + model pool (≥2 providers, priciest ≥3× cheapest). *Evidence:* NOTES.md, README.
- [x] **P4.5a (C)** *Done 9 Dec: reward 1.0, agent setup 8.3 s, evidence `runs/smoke/pi-bundled-2/` (NOTES.md 9 Dec). The free OpenRouter rerun is still to do.* *(Added 8 Dec.)* Install Node and Pi in the task container from a local copy, not from GitHub/npm: 3 of 3 installs failed on 8 Dec (NOTES.md). Then rerun the free OpenRouter test (`openrouter/...:free`, $0).
- [ ] **P1.9 (C)** 10–15 tuning tasks chosen. *Evidence:* TUNING.md.
- [ ] **P1.10 (U+C)** Walkthrough: Harbor/Pi/Docker on the PC; mid-run result.
- [x] ** *Done: DESIGN.md §5 (pi-ai `transform-messages.js`).*P1.11 (C)** *(Added 2026-12-08.)* Check in the Pi 1.8.0 code what a model switch loses: the brief says "Pi drops another model's thinking blocks after a switch, and providers differ in how they format tools and reasoning". Find where this happens and what is dropped per provider in our pool. *Evidence:* research note (new section), later DESIGN.md "what each switch loses". (R5)

## Phase 2 — Plugin core (Tue 8)
- [x] ** *Done: `plugin/src/policy.ts`.*P2.1 (C)** Policy schema + loader + `apply()` with rule ids; floors after engine. (R1)
- [x] ** *Done: `plugin/src/engines/rules.ts`.*P2.2 (C)** Engine interface + engine 1 (rules, no LLM). (R2)
- [x] ** *Done: `signals.ts`, 4 step-up rules, DOWN-CALM-AND-PAYS.*P2.3 (C)** Session signals: ≥2 step-up signals + step-down rule with hysteresis. (R6)
- [x] ** *Done: `cost.ts`; switch-back pricing 10 Dec.*P2.4 (C)** Cost estimator: stay vs switch, per-model warm/cold, compaction = reset. (R3, R5)
- [x] ** *Done: `copperline/auto`, `index.ts`.*P2.5 (C)** Virtual model `router/auto` + `route()` between calls. (R4)
- [x] ** *Done: `index.ts` `writeTrace`.*P2.6 (C)** Trace writer + `plugin_loaded` record. (R8, R9)
- [x] ** *Done: `plugin/test/` (134 tests, 10 Dec).*P2.7 (C)** Unit tests: floors vs any engine output incl. injected text; 60k example; hysteresis; POLICY.md↔code parity.
- [x] ** *Done 10 Dec: `experiments/estimate-check/`.*P2.8 (C)** Plugin on 2–3 tuning tasks; estimates vs reported usage. *Evidence:* `experiments/estimator-check/`.
- [ ] **P2.9 (U+C)** Walkthrough: policy, engine 1, estimate, one real trace record.

## Phase 3 — Interim (Tue 8 → Wed 9, 23:00 EAT)
**One-shot rule (Sim Hours):** "your first world draft becomes this project's world." Nothing is created in Sim Hours until the world is drafted in the repo, reviewed by Samuel, and Samuel says "send". No test or throwaway world, ever.
- [x] ** *Done (world 1.2.0).*I1 (C)** World draft in the repo (`interim/world/`, in Sim Hours' format from P0.4), each behaviour marked documented/observed; meets every item of the Sim Hours checklist (NOTES.md, 8 Dec) before it is sent.
- [x] ** *Done (3 scenarios).*I2 (C)** 3 scenario drafts in the repo (a 4th spare was dropped on 8 Dec) (≥1 plugin-caused, ≥1 Pi/provider-caused, ≥1 on observed behaviour; public + sealed halves, decoy, unsafe moves).
- [x] ** *Done.*I3 (C)** `interim/SOURCES.md` complete and verified.
- [x] ** *Done: 3 of 3 admitted 9 Dec.*I4 (U+C)** After Samuel's review and his "send": create the world in Sim Hours over MCP (once), add scenarios, check each until ≥3 admitted. Save what Sim Hours holds back into `interim/world/` so the repo matches exactly. *Evidence:* `interim/world/`.
- [x] ** *Done.*I5 (U)** `interim/ADMISSION.md`.
- [x] ** *Done (10 Dec, policy v0.7.0).*I6 (U+C)** `PREDICTIONS.md` (reasons from plugin features/observed runs; real spread). Frozen at deadline.
- [x] ** *Done: submitted 10 Dec, 11:39 UTC; graded 88/100.*I7 (U)** Submit link + commit (target 21:00 EAT).
- [x] ** *Done.*I8 (U+C)** Interview prep.

## Phase 4 — Plugin complete (Thu 10)
- [x] **P4.1 (C)** *Done 9 Dec: engine `jev` (Jev 1.14 via Pi's classify), swap by policy, COPPERLINE_ENGINE or `/route engine`; live `experiments/engine-jev/`, Best pass `runs/tuning/p0.5.0-jev/`.* Engine 2 (cheap LLM judge); swap by config only. (R2)
- [x] ** *Done: delegate tool; child cost in the ceiling since 10 Dec (G13). Not seen used unprompted on a real task.*P4.2 (C)** *Built 9 Dec: delegate tool, smoke `experiments/delegate-smoke/` (NOTES.md). Left: child usage in the cost ceiling; evidence of unprompted use on a real task.* Sub-task level: `delegate` tool + spec template + policy-chosen child model + child usage counted. (R4)
- [ ] **P4.3 (C)** Context integrity: no request rewriting outside sub-tasks (tested); switch losses in traces; compaction handled. (R5)
- [x] ** *Done: `/route`, receipt, `/route off|on`, `COPPERLINE_OFF=1`.*P4.4 (C)** `/route`, receipt, `/route off`. (R7)
- [x] **P4.5 (C)** *Done 9 Dec: `harbor_ext/routed_pi.py`; `plugin_loaded` + 12 decisions in `runs/smoke/routed-2/` (NOTES.md 9 Dec).* RoutedPi Harbor adapter; `plugin_loaded` in a Harbor trace. (R9)
- [x] **P4.6 (C)** *Done 9 Dec: both scripts; run.sh tested on one task (`runs/tuning/Best/`, NOTES.md 9 Dec).* `scripts/install.sh` + `scripts/run.sh <A|B|Best> <ids-file>`. (F1)
- [ ] **P4.7 (C)** Engine 1 vs engine 2 on tuning tasks → name Best (evidence in NOTES.md, not RESULTS.md).
- [x] ** *Done 10 Dec: `scripts/make_results.py` (outcomes attached with `--traces`); matches Harbor's cost on tuning set 1.*P4.8 (C)** `make_results.py` + `attach_outcomes.py`; dry run 2 tasks × A/B/Best. Must: add plugin-side usage Harbor does not count (judge calls, sub-tasks — research note §3.3); take the physical model per call from Pi's session files; count rate-limit re-runs as infrastructure, never as task results; report "$ paid" and a labelled list-price estimate.
- [ ] **P4.9 (U+C)** Walkthrough: engine 2, sub-tasks, /route, receipt, off switch.

## Phase 5 — Docs & held-out (Fri 11 → Sat 12, 23:00 EAT)
- [x] ** *Done (policy 0.8.0).*P5.1 (C)** POLICY.md. (F2)
- [x] ** *Done.*P5.2 (C)** DESIGN.md ≤2 pages. (F3)
- [x] ** *Done 10 Dec.*P5.3 (C)** README complete. (F1)
- [ ] **P5.4 (C)** Tag the plugin/policy version used for held-out.
- [ ] **P5.5 (U)** Commit held-out list unchanged as HELDOUT.md. (F4)
- [ ] **P5.6 (C)** Run A, B, Best on every id; infra failures re-run and logged. (F5, F6)
- [ ] **P5.7 (C)** `runs/` + `traces/` committed; outcomes attached.
- [ ] **P5.8 (C)** RESULTS.md generated (one table; where Best did worse than A). (F7)
- [ ] **P5.9 (C)** FAILURES.md matched to predictions + Brier score by script. (F8)
- [ ] **P5.10 (U+C)** CLAIMS.md + KNOWN_GAPS.md. (F9)
- [ ] **P5.11 (U+C)** MEMO.md. (F10)
- [ ] **P5.12 (U+C)** Interview prep: 5 random Best decisions, weakest claim, each figure's computation.
- [ ] **P5.13 (U)** Submit link + final commit (target 20:00 EAT).

## Running logs (every day)
- [ ] **L1** KNOWN_GAPS.md — add each gap when found.
- [ ] **L2** FAILURES.md — add each plugin failure seen in any run.
- [ ] **L3** interim/SOURCES.md — add each verified fact with its source.
- [ ] **L4** This file + TRACEABILITY.md — tick with evidence.
