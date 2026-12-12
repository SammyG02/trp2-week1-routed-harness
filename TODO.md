# TODO — TRP2 Week 1, The Routed Harness

IDs are permanent. Tick an item only when its evidence exists, and write the evidence (file path or commit) next to it.
Owner: **U** = Samuel, **C** = Claude, **U+C** = together. Requirement/deliverable IDs (R1–R9, F1–F10, I-*) are in [TRACEABILITY.md](TRACEABILITY.md).

**Deadlines:** Interim submitted 10 Dec. Final **Sat 12 Dec 20:00 UTC = 23:00 EAT**.

## Phase 0 — Accounts & prerequisites (Mon 7)
- [x] **P0.1 (U)** *Done 2026-12-07: Modal Starter account, $1 usable without a card; secrets added by Samuel (see NOTES.md "Modal account").* Sign up **Modal** (Starter, $30/month free credit; set a spending limit if a card is asked for) → API token. *Done when:* `MODAL_TOKEN_ID` and `MODAL_TOKEN_SECRET` stored as Codespaces secrets. (Changed 2026-12-07 from Daytona: Daytona caps a sandbox at 10 GB disk, every SWE-rebench task asks for 16 GB — see research note §1.)
- [ ] **P0.2 (U)** *Dropped 10 Dec: runs moved to the PC, keys in its git-ignored `.env`; Codespaces not used, so no secrets there. Free-tier limits are in NOTES.md.* *Keys in the PC's `.env`; limits in NOTES.md (8 Dec). Left: Codespaces secrets.* Sign up free AI providers: Google AI Studio (Gemini), Groq, OpenRouter → keys. *Done when:* stored as Codespaces secrets; no personal key reused; **the free-tier limits shown in each console (AI Studio, Groq) copied into NOTES.md** (they are not published on the providers' pages).
- [x] **P0.3 (U)** *Done 11 Dec: the list arrived (5 ids, HELDOUT.md); the interim was submitted 10 Dec.* Ask tenx: held-out list size + arrival time; repo public/private & grader access; is the Monday Sim Hours sitting still on? *Done when:* answers in NOTES.md. *(The interim deadline question is settled: Samuel confirmed Wed 9 Dec, 2026-12-08.)*
- [x] **P0.4 (U+C)** *Done: the world and 3 scenarios were made and admitted over MCP (`interim/world/`, `interim/ADMISSION.md`); the interim was submitted 10 Dec.* *Read-only pass done 8 Dec (NOTES.md, "P0.4: Sim Hours over MCP, read-only"): connected and bound; format, "compiles" and the Import & check route (`scenario_check`) found. Left: the number for "enough components" (not in the docs; ask tenx) and how the world is read back after "send".* *(Changed 2026-12-08: there is no format file — Sim Hours gives its authoring prompts and resources over MCP.)* Connect Claude Code to Sim Hours via the assignment's "Connect for this assignment" link (consent page → *Work on an assignment* → this assignment), then read the authoring prompts/resources **without creating anything**. *Done when:* connection works, and the world/scenario format and the meaning of "compiles" and "enough components" are written in NOTES.md, **and** we know how the MCP route gives us what the Interim doc asks for: the world and scenario files "as loaded with Import & check" (for `interim/world/`) and each scenario's Admission result (for `interim/ADMISSION.md`). The Interim doc still describes "the authoring skill on the Author page" and "Import & check" (NOTES.md, 8 Dec, "Assignment documents re-read").
- [x] **P0.5 (C)** Repo + skeleton + devcontainer. *Evidence:* commit 6d53b55, github.com/SammyG02/trp2-week1-routed-harness (private).
- [x] **P0.6 (U+C)** *Done 8 Dec: container starts; Node 22, Python 3.12, Harbor 0.28.0, Pi 1.8.0; Docker inside the container runs hello-world; all 5 keys load.* Set up the better PC (changed 2026-12-07; NOTES.md, 7–8 Dec): WSL2 + Docker Desktop, repo cloned in WSL, opened in the local dev container, keys in git-ignored `.env` wired into the container. (Codespace = backup.)

## Phase 1 — Platform proof (Mon 7)
- [x] **P1.1 (C)** *Done: README "Pinned platform".* Harbor 0.28.0, Node, Pi 1.8.0 installed in Codespace; versions in README. *Evidence:* README "Pinned platform".
- [x] **P1.2 (C)** *Done; for the held-out runs disk was enough (150 GB free on 11 Dec), so no image was removed.* *Run done 7 Dec (reward 1.0; time, disk, image size and pull time in NOTES.md 8 Dec; evidence `runs/smoke/oracle/`). Pruning: not required by the brief; kept for now (NOTES.md 8 Dec, measured 10 Dec). When the held-out list arrives, check free space on C:; if short, remove the 4 tuning images first, then each held-out image only after its task's A, B and Best are done (ask Samuel first). Memory measured in P1.3: peak 725.0 MiB (NOTES.md 8 Dec).* One task with `-a oracle -e docker` on the better PC; measure memory, disk, image size and wall-clock per task; prune the image afterwards. The time per task decides (on Thursday) whether held-out runs fit on the PC or go to Modal. The brief's own estimate is 10–30 min per task and about 30 GB of disk; at one task at a time, 60 runs would take roughly 10–30 h (estimate, not a measurement), so measure early. *Evidence:* `runs/smoke/oracle/`, NOTES.md.
- [x] **P1.3 (C)** *Done 10 Dec: evidence below; explaining the 429 finding moved to interview prep (P5.12).* *Run done 8 Dec (reward 1.0; time, memory, calls, tokens and the provider name in NOTES.md 8 Dec; evidence `runs/smoke/pi/`). Found: Pi stops on Google's free-tier 429 (KNOWN_GAPS G10). Left: Samuel's review, then tick.* Same task with `-a pi --ak version=1.8.0` on a free model; tokens/calls/time measured; check Harbor's `gemini` vs Pi's `google` provider name works. *Evidence:* `runs/smoke/pi/`, NOTES.md.
- [x] **P1.4 (C)** *Done 9 Dec via `route()`: `experiments/midrun/route-1/`; `scripts/check_routing_matches.py` (222 decisions, 0 mismatches).* *Via `route()` done 9 Dec: switch takes effect at the next call, `experiments/midrun/route-1/`. setModel on `turn_end` not tested (not needed by our design).* Mid-run model-change test (setModel on `turn_end`; and via `route()`). *Evidence:* `experiments/midrun/`. (R9)
- [ ] **P1.5 (C)** *Dropped 10 Dec: the router never changes effort without changing the model (each tier has one fixed effort), so an effort-only change never happens in our runs.* Does changing effort keep the cache? *Evidence:* `experiments/effort-cache/`. (Ownership)
- [x] **P1.6 (C)** *Done: `policy/prices.yaml` (source and date per price); `interim/SOURCES.md`.* Official price + cache docs per pool provider, dated — including cache lifetimes, which Pi's catalog lacks for every provider except Anthropic. *Evidence:* `policy/prices.yaml`, SOURCES.md. (R3) *Started:* research note §4.
- [x] **P1.7 (C)** *Done 10 Dec: README "Credits": found, not read, nothing taken.* Search for open routers released since 5 Dec. *Evidence:* README "Prior work". *Started:* research note §5 (none found first-published after 5 Dec; `pi-task-router` 3 Dec and `pi-subagent-tiers` 4 Dec to read and cite). Also read **`pi-jev-router` 0.5.0** (MIT), which the brief names as prior work we may read and fork; credit it in README if any of it is used. If Jev is not available to us, say so (the brief: "not penalised").
- [x] **P1.8 (U+C)** *Done 9 Dec: pool DeepSeek V4.1 Flash + Gemini 4 Hydrogen, paid, through OpenRouter (README "Model pool").* *Partly done 8 Dec: $10 on OpenRouter; tier 1 Flash Lite on Google free (paced), tiers 2–3 paid through OpenRouter (README "Model pool"). 9 Dec: Samuel allows paid OpenRouter calls from now on, also to test which models to use (no waste; cost estimate before each run).* **Samuel still decides:** (a) ~~the strongest model for config A~~ *decided 9 Dec: Gemini 4 Hydrogen through OpenRouter, not Kimi K2.7 Code (NOTES.md 9 Dec)*; (b) ~~which model is "cheapest" for config B~~ *decided 9 Dec: gpt-oss-120b removed (3 of 3 failed sessions); pool = Flash Lite (tier 1, B) + Hydrogen (tier 2, A), policy v0.3.0*. Budget decision (Mode Z $0 vs Mode S ~$5–20) + model pool (≥2 providers, priciest ≥3× cheapest). *Evidence:* NOTES.md, README.
- [x] **P4.5a (C)** *Done 9 Dec: reward 1.0, agent setup 8.3 s, evidence `runs/smoke/pi-bundled-2/` (NOTES.md 9 Dec). The free OpenRouter rerun is still to do.* *(Added 8 Dec.)* Install Node and Pi in the task container from a local copy, not from GitHub/npm: 3 of 3 installs failed on 8 Dec (NOTES.md). Then rerun the free OpenRouter test (`openrouter/...:free`, $0).
- [x] **P1.9 (C)** *Done smaller, 10 Dec: 4 tuning tasks, not 10–15, to save budget: `tuning/tasks-1.txt` (3) + freezegun-582; KNOWN_GAPS G1, G19.* 10–15 tuning tasks chosen. *Evidence:* `tuning/tasks-1.txt`, NOTES.md 9 Dec.
- [ ] **P1.10 (U+C)** Walkthrough: Harbor/Pi/Docker on the PC; mid-run result.
- [x] **P1.11 (C)** *Done: DESIGN.md §5 (pi-ai `transform-messages.js`).* *(Added 2026-12-08.)* Check in the Pi 1.8.0 code what a model switch loses: the brief says "Pi drops another model's thinking blocks after a switch, and providers differ in how they format tools and reasoning". Find where this happens and what is dropped per provider in our pool. *Evidence:* research note (new section), later DESIGN.md "what each switch loses". (R5)

## Phase 2 — Plugin core (Tue 8)
- [x] **P2.1 (C)** *Done: `plugin/src/policy.ts`.* Policy schema + loader + `apply()` with rule ids; floors after engine. (R1)
- [x] **P2.2 (C)** *Done: `plugin/src/engines/rules.ts`.* Engine interface + engine 1 (rules, no LLM). (R2)
- [x] **P2.3 (C)** *Done: `signals.ts`, 4 step-up rules, DOWN-CALM-AND-PAYS.* Session signals: ≥2 step-up signals + step-down rule with hysteresis. (R6)
- [x] **P2.4 (C)** *Done: `cost.ts`; switch-back pricing 10 Dec.* Cost estimator: stay vs switch, per-model warm/cold, compaction = reset. (R3, R5)
- [x] **P2.5 (C)** *Done: `copperline/auto`, `index.ts`.* Virtual model `router/auto` + `route()` between calls. (R4)
- [x] **P2.6 (C)** *Done: `index.ts` `writeTrace`.* Trace writer + `plugin_loaded` record. (R8, R9)
- [x] **P2.7 (C)** *Done: `plugin/test/` (139 tests, 11 Dec).* Unit tests: floors vs any engine output incl. injected text; 60k example; hysteresis; POLICY.md↔code parity.
- [x] **P2.8 (C)** *Done 10 Dec: `experiments/estimate-check/`.* Plugin on 2–3 tuning tasks; estimates vs reported usage. *Evidence:* `experiments/estimate-check/`.
- [ ] **P2.9 (U+C)** Walkthrough: policy, engine 1, estimate, one real trace record.

## Phase 3 — Interim (Tue 8 → Wed 9, 23:00 EAT)
**One-shot rule (Sim Hours):** "your first world draft becomes this project's world." Nothing is created in Sim Hours until the world is drafted in the repo, reviewed by Samuel, and Samuel says "send". No test or throwaway world, ever.
- [x] **I1 (C)** *Done (world 1.2.0).* World draft in the repo (`interim/world/`, in Sim Hours' format from P0.4), each behaviour marked documented/observed; meets every item of the Sim Hours checklist (NOTES.md, 8 Dec) before it is sent.
- [x] **I2 (C)** *Done (3 scenarios).* 3 scenario drafts in the repo (a 4th spare was dropped on 8 Dec) (≥1 plugin-caused, ≥1 Pi/provider-caused, ≥1 on observed behaviour; public + sealed halves, decoy, unsafe moves).
- [x] **I3 (C)** *Done.* `interim/SOURCES.md` complete and verified.
- [x] **I4 (U+C)** *Done: 3 of 3 admitted 9 Dec.* After Samuel's review and his "send": create the world in Sim Hours over MCP (once), add scenarios, check each until ≥3 admitted. Save what Sim Hours holds back into `interim/world/` so the repo matches exactly. *Evidence:* `interim/world/`.
- [x] **I5 (U)** *Done.* `interim/ADMISSION.md`.
- [x] **I6 (U+C)** *Done (10 Dec, policy v0.7.0).* `PREDICTIONS.md` (reasons from plugin features/observed runs; real spread). Frozen at deadline.
- [x] **I7 (U)** *Done: submitted 10 Dec, 11:39 UTC; mark not yet confirmed (the marks first shown were display errors).* Submit link + commit (target 21:00 EAT).
- [x] **I8 (U+C)** *Done.* Interview prep.

## Phase 4 — Plugin complete (Thu 10)
- [x] **P4.1 (C)** *Done 9 Dec: engine `jev` (Jev 1.14 via Pi's classify), swap by policy, COPPERLINE_ENGINE or `/route engine`; live `experiments/engine-jev/`, Best pass `runs/tuning/p0.5.0-jev/`.* Engine 2 (cheap LLM judge); swap by config only. (R2)
- [x] **P4.2 (C)** *Done: delegate tool; child cost in the ceiling since 10 Dec (G13). Not seen used unprompted on a real task.* *Built 9 Dec: delegate tool, smoke `experiments/delegate-smoke/` (NOTES.md). Left: child usage in the cost ceiling; evidence of unprompted use on a real task.* Sub-task level: `delegate` tool + spec template + policy-chosen child model + child usage counted. (R4)
- [x] **P4.3 (C)** *Done 10 Dec: test X7 in `plugin/test/index.test.ts` (no request rewritten; only `agent_settled` subscribed); `switchLoses` in every decision record (plugin 0.3.0); compaction fixed (FAILURES F2, `experiments/compaction/run-6-final/`).* Context integrity: no request rewriting outside sub-tasks (tested); switch losses in traces; compaction handled. (R5)
- [x] **P4.4 (C)** *Done: `/route`, receipt, `/route off|on`, `COPPERLINE_OFF=1`.* `/route`, receipt, `/route off`. (R7)
- [x] **P4.5 (C)** *Done 9 Dec: `harbor_ext/routed_pi.py`; `plugin_loaded` + 12 decisions in `runs/smoke/routed-2/` (NOTES.md 9 Dec).* RoutedPi Harbor adapter; `plugin_loaded` in a Harbor trace. (R9)
- [x] **P4.6 (C)** *Done 9 Dec: both scripts; run.sh tested on one task (`runs/tuning/Best/`, NOTES.md 9 Dec).* `scripts/install.sh` + `scripts/run.sh <A|B|Best> <ids-file>`. (F1)
- [x] **P4.7 (C)** *Done 10 Dec: Best = rules; one run each on freezegun-582 (NOTES.md 10 Dec, "Best's engine").* Engine 1 vs engine 2 on tuning tasks → name Best (evidence in NOTES.md, not RESULTS.md).
- [x] **P4.8 (C)** *Done 10 Dec: `scripts/make_results.py` (outcomes attached with `--traces`); matches Harbor's cost on tuning set 1.* `make_results.py` + `attach_outcomes.py`; dry run 2 tasks × A/B/Best. Must: add plugin-side usage Harbor does not count (judge calls, sub-tasks — research note §3.3); take the physical model per call from Pi's session files; count rate-limit re-runs as infrastructure, never as task results; report "$ paid" and a labelled list-price estimate.
- [ ] **P4.9 (U+C)** Walkthrough: engine 2, sub-tasks, /route, receipt, off switch.

## Phase 5 — Docs & held-out (Fri 11 → Sat 12, 23:00 EAT)
- [x] **P5.1 (C)** *Done (policy 0.8.0).* POLICY.md. (F2)
- [x] **P5.2 (C)** *Done.* DESIGN.md ≤2 pages. (F3)
- [x] **P5.3 (C)** *Done 10 Dec.* README complete. (F1)
- [x] **P5.4 (C)** *Done 11 Dec: tag `heldout-freeze` on 4028869 (plugin 0.3.1, policy 0.8.0).* Tag the plugin/policy version used for held-out.
- [x] **P5.5 (U)** *Done 11 Dec: 895e034.* Commit held-out list unchanged as HELDOUT.md. (F4)
- [x] **P5.6 (C)** *Done 11 Dec, 12:55–14:01 UTC: 15 runs, 0 infrastructure reruns (`runs/heldout/heldout.log`).* Run A, B, Best on every id; infra failures re-run and logged. (F5, F6)
- [x] **P5.7 (C)** *Done: 0ab2d9f (runs), 0d4b9a4 (traces).* `runs/` + `traces/` committed; outcomes attached.
- [x] **P5.8 (C)** *Done: 0d4b9a4.* RESULTS.md generated (one table; where Best did worse than A). (F7)
- [x] **P5.9 (C)** *Done 11 Dec: F3–F4, Brier 0.0022.* FAILURES.md matched to predictions + Brier score by script. (F8)
- [ ] **P5.10 (U+C)** *Written 11–12 Dec (H1–H7, G21–G31); Samuel's review left.* CLAIMS.md + KNOWN_GAPS.md. (F9)
- [ ] **P5.11 (U+C)** *Written 11 Dec; Samuel's review left.* MEMO.md. (F10)
- [ ] **P5.12 (U+C)** Interview prep: 5 random Best decisions, weakest claim, each figure's computation; the Pi 429 finding (NOTES.md 8 Dec, P1.3; README finding 2, G10, CLAIMS C10).
- [ ] **P5.13 (U)** Submit link + final commit (target 20:00 EAT).

## Running logs (every day)
- [ ] **L1** KNOWN_GAPS.md — add each gap when found.
- [ ] **L2** FAILURES.md — add each plugin failure seen in any run.
- [ ] **L3** interim/SOURCES.md — add each verified fact with its source.
- [ ] **L4** This file + TRACEABILITY.md — tick with evidence.
