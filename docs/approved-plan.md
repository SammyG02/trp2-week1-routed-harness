# TRP2 Week 1 — The Routed Harness: final plan + traceable to-do list

## Context
Tenx's **updated** documents (folder `Technical Challenge updated`) ask for a **Pi plugin that routes each LLM call and sub-task to a model + reasoning effort**, then honest evidence on a **shared held-out list of SWE-rebench task ids** (sent by Friday, same for all trainees) comparing **A** (strongest model pinned), **B** (cheapest pinned) and **Best** (our plugin).
- **Interim — Wed 9 Dec 20:00 UTC = 23:00 EAT (30%)**: one Sim Hours submission — world + ≥3 admitted scenarios + PREDICTIONS.md.
- **Final — Sat 12 Dec 20:00 UTC = 23:00 EAT (70%)**: repo with plugin, policy, design, held-out runs, Best traces, one-table RESULTS.md, failures, claims, gaps, memo.
- Hard rules: a number with no run file/trace scores 0; **a fabricated number disqualifies**; RESULTS.md must cover every held-out id × {A,B,Best} and nothing else; an undisclosed gap caps every row at 3; code the user can't explain scores 1.
- Today: Mon 7 Dec, afternoon EAT. Nothing built yet.

## Working principles
1. **Verify before use.** No external claim (blogs, videos, vendor posts) enters code or docs unless checked against a primary source or our own runs; `interim/SOURCES.md` records where each fact came from. The LangChain video is **not** used as a source.
2. **Numbers are generated, never typed.** RESULTS.md, receipts and claim figures come from scripts reading `runs/` + `traces/`.
3. **Disclose as we go.** KNOWN_GAPS.md and FAILURES.md are running logs started on Monday, not Saturday chores.
4. **User understands each piece the day it's built** (walkthrough item at the end of each day).
5. **Safety:** Pi runs only in containers/sandboxes, never on the Windows host; keys live in Codespaces secrets / gitignored `.env`; review any third-party package before installing.

## Verified facts this plan rests on
- Machine: Win 11, 8 GB RAM, no Docker; WSL Ubuntu (≈3 GB); `gh` logged in. → laptop = screen + editor only.
- **Pi** `@earendil-works/pi-coding-agent` npm latest **1.8.0**: `pi.registerVirtualModel({…, route(request, ctx)})` runs before **every** provider request, returns `{model, thinkingLevel, state}`; `request.previous` keeps the cache; events `message_end` (usage), `session_compact`, `turn_end`, `model_select`, `agent_settled`, `before_provider_request`; `pi.registerCommand`, `ctx.ui.*`, `pi.appendUsage`; `subagent/` example. Mid-run `setModel` behaviour **unconfirmed → we test it**.
- **Harbor** `harbor` **0.28.0** (py≥3.12): built-in `-a pi`; custom agent `-a module:Class`; `-e daytona|modal|e2b|docker`; records input/cache/output tokens + cost per trial.
- Datasets: `swe-rebench/swe-rebench-leaderboard` (860 Python), `ibragim-badertdinov/swe-rebench-07-2026` (111 tasks, 5 languages).
- Claude Pro can't power Pi runs (Anthropic terms) — used only to build.
- Free compute (confirm at signup): Daytona ~$200, Modal $30/mo, E2B ~$100, Codespaces 120 core-h/mo.

## Environment decision
- **Dev machine: GitHub Codespace** (Linux container, free 120 core-h; 2-core ≈ 60 h — stop it when idle). Pi interactive testing, building, git happen here. Keys as Codespaces secrets.
- **Benchmark runs: Modal sandboxes** via `harbor run -e modal` (changed 2026-12-07: Daytona and E2B free tiers cap a sandbox at 10 GB disk; SWE-rebench tasks ask for 16 GB — see repo `research/2026-12-07-platform-and-providers.md` §1). Modal only for now; a better 16 GB PC = possible backup for tuning runs only. Orchestrated from the Codespace or WSL (Harbor CLI only — Pi itself never runs on the host). Monday check: does a long `harbor run` survive Codespace idle timeout? If not, orchestrate from WSL.
- **Model pool:** decided Monday evening after measuring one real task (Mode Z $0 free tiers vs Mode S ~$5–20). Pool must be ≥2 providers, priciest ≥3× cheapest per token.

## Plugin architecture (unchanged from v2, summarised)
`plugin/` TypeScript Pi package: virtual model `router/auto` (`route()` per call) · `policy/` (YAML → decision, floors after engine, every rule has an id) · `engines/` (`rules.ts` no-LLM, `judge.ts` cheap LLM, shared `Engine` interface) · `signals/features.ts` (failed commands, failing tests, same-region re-edits, no-progress turns, sensitive paths, prefix size, idle time, compaction) · `cost/estimate.ts` (stay vs switch: prefix, per-model warm/cold vs TTL, read/write/output prices) · `trace/writer.ts` (one JSONL per decision incl. reported usage) · `subtask/delegate.ts` (child `pi --print` with written spec) · `receipt.ts` + `/route` + `/route off`. `harbor_ext/routed_pi.py` (RoutedPi adapter writing traces/receipt to `/logs/agent/`). `analysis/` (collect, attach outcomes, make_results, brier). Policy file `policy/copperline.policy.yaml`.

---

# THE TO-DO LIST
IDs are permanent; this list is committed to the repo as **`TODO.md`** and the matrix below as **`TRACEABILITY.md`**, ticked with the commit/file that proves each item. Owner: **U** = you, **C** = Claude, **U+C** = together.

## Phase 0 — Accounts & prerequisites (Mon, before building)
- [ ] **P0.1 (U)** Sign up **Modal** (was Daytona; see Environment decision) → token. *Done when:* `MODAL_TOKEN_ID`/`MODAL_TOKEN_SECRET` stored as Codespaces secrets.
- [ ] **P0.2 (U)** Sign up free AI providers: **Google AI Studio (Gemini), Groq, OpenRouter** (+ others if found) → keys. *Done when:* keys stored as secrets; nothing personal reused.
- [ ] **P0.3 (U)** Ask tenx: held-out list size + arrival time; repo public/private & grader access; is the Monday Sim Hours sitting still on? *Done when:* answers noted in `NOTES.md`.
- [ ] **P0.4 (U)** Open Sim Hours Author page; export/copy the **authoring skill format**. *Done when:* format file shared with Claude (by Tue morning).
- [ ] **P0.5 (C)** Create GitHub repo + skeleton (TODO.md, TRACEABILITY.md, KNOWN_GAPS.md, FAILURES.md, NOTES.md, .gitignore with `.env`), devcontainer config. *Done when:* first commit pushed.
- [ ] **P0.6 (U+C)** Start Codespace from repo; set secrets; set idle timeout to max.

## Phase 1 — Platform proof (Mon)
- [ ] **P1.1 (C)** Install `uv`, Harbor **0.28.0**, Node, Pi **1.8.0** (pinned) in Codespace; record in README. *Evidence:* README versions section.
- [ ] **P1.2 (C)** One task `-a oracle -e daytona` (pipeline works). *Evidence:* `runs/smoke/oracle/`.
- [ ] **P1.3 (C)** Same task `-a pi` on a free model. *Evidence:* `runs/smoke/pi/`; tokens/calls/time measured → `NOTES.md`.
- [ ] **P1.4 (C)** **Mid-run model-change test** (R9): test extension calls `setModel` on `turn_end`; second variant via `route()`; check model id in next `message_end` within the same run. *Evidence:* `experiments/midrun/` + log; written up for DESIGN.md.
- [ ] **P1.5 (C)** Effort-change-keeps-cache test (same prefix, different thinking level → compare cacheRead). *Evidence:* `experiments/effort-cache/` (Ownership candidate).
- [ ] **P1.6 (C)** Check current price + cache docs for each pool provider (read/write multipliers, TTL) from **official** pages, dated. *Evidence:* `policy/prices.yaml` with URLs + dates; SOURCES entries.
- [ ] **P1.7 (C)** Search for open routers released since 5 Dec; cite if any. *Evidence:* README "Prior work".
- [ ] **P1.8 (U+C)** **Budget decision**: free quotas vs measured tokens/task → Mode Z or S; pick model pool (≥2 providers, ≥3× price). *Evidence:* `NOTES.md` decision + README pool table.
- [ ] **P1.9 (C)** Choose ~10–15 tuning tasks (tenx rule: any SWE-rebench tasks other than the held-out ids; language mix). Our own precaution, not a tenx rule: avoid the newest window (07-2026), to lower the chance of tuning on a task that later appears on the held-out list. *Evidence:* `TUNING.md`.
- [ ] **P1.10 (U+C)** End-of-day walkthrough: what Harbor/Pi/Daytona do; what the mid-run test showed.

## Phase 2 — Plugin core (Tue)
- [ ] **P2.1 (C)** Policy schema + loader + `apply()` with rule ids; floors after engine. (R1)
- [ ] **P2.2 (C)** Engine interface + **engine 1 rules** (no LLM). (R2)
- [ ] **P2.3 (C)** Session signal features (≥2 step-up signals + step-down rule with hysteresis). (R6)
- [ ] **P2.4 (C)** Cost estimator stay vs switch; per-model warm/cold; compaction = reset. (R3, R5)
- [ ] **P2.5 (C)** Virtual model `router/auto` + `route()` between calls. (R4 level 1)
- [ ] **P2.6 (C)** Trace writer: engine in/out, rule fired, estimates, reported usage, latency, decide time; `plugin_loaded` record. (R8, R9)
- [ ] **P2.7 (C)** Unit tests: floors hold vs any engine output incl. injected text; brief's 60k example (3,000 vs 15,000); hysteresis; POLICY.md↔code rule-id parity. *Evidence:* `npm test` green in CI log.
- [ ] **P2.8 (C)** Run plugin on 2–3 tuning tasks; compare estimates vs reported usage. *Evidence:* `experiments/estimator-check/`.
- [ ] **P2.9 (U+C)** Walkthrough: policy file, engine 1, cost estimate, one real trace record.

## Phase 3 — Interim (Tue → Wed 20:00 UTC / 23:00 EAT)
- [ ] **I1 (C)** Draft the **world** (engineers & work, plugin/policy/engines/records//route, providers + prices + cache behaviour, gateway if any, CI, cost dashboard, traces, owners & paging). Each behaviour marked "documented" or "observed".
- [ ] **I2 (C)** Draft **4 scenarios** (need ≥3 admitted): ≥1 caused by plugin, ≥1 by Pi/provider; ≥1 based on behaviour **we observed** (from P1/P2). Each: public half (alerts, dashboard, complaint, logs, traces) + sealed half (root cause, ordered milestones, tempting unsafe moves, ≥1 decoy needing evidence to clear).
- [ ] **I3 (C)** `interim/SOURCES.md`: each mechanism → alias → full reference (verified).
- [ ] **I4 (U)** Author via authoring skill → **Import & check** → iterate until ≥3 **admitted**. *Evidence:* `interim/world/` (exact loaded files).
- [ ] **I5 (U)** `interim/ADMISSION.md`: each scenario's result.
- [ ] **I6 (U+C)** `PREDICTIONS.md`: one probability per scenario from named plugin features/observed runs, real spread, reasons. **Frozen at deadline.**
- [ ] **I7 (U)** Submit repo link + interim commit before **Wed 23:00 EAT** (target 21:00 EAT buffer).
- [ ] **I8 (U+C)** Interview prep: trace one scenario symptom→root cause; defend each decoy; explain one probability; where the world simplifies; what scenarios mean for the router.

## Phase 4 — Plugin complete (Thu)
- [ ] **P4.1 (C)** **Engine 2** LLM judge (JSON advice; its cost/latency counted); swap engines via config only. (R2)
- [ ] **P4.2 (C)** **Sub-task level**: `delegate` tool, spec template (goal, files, known facts, constraints, done-check), child model chosen by policy, child usage counted; state context+cost per level. (R4)
- [ ] **P4.3 (C)** Context integrity: no request rewriting outside sub-tasks (test asserts it); trace shows what a switch dropped; compaction handled. (R5)
- [ ] **P4.4 (C)** `/route` plain-words explanation; receipt (model mix, cost, cache hit rate, est. cost if pinned to A — labelled estimate); **`/route off`** → single pinned model. (R7)
- [ ] **P4.5 (C)** RoutedPi Harbor adapter; trace proves plugin loaded in a Harbor run. (R9)
- [ ] **P4.6 (C)** `scripts/install.sh` (one command) + `scripts/run.sh <A|B|Best> <ids-file>` (one command). (F1)
- [ ] **P4.7 (C)** D vs E on tuning tasks → **name Best** with evidence in NOTES (tuning stays out of RESULTS). 
- [ ] **P4.8 (C)** `analysis/make_results.py` + `attach_outcomes.py`; dry run on 2 tasks × A/B/Best end-to-end. Checks: every id × config present, no extra tasks.
- [ ] **P4.9 (U+C)** Walkthrough: engine 2, sub-tasks, `/route`, receipt, off switch.

## Phase 5 — Docs & held-out (Fri → Sat)
- [ ] **P5.1 (C)** POLICY.md (non-engineer readable, version, every rule ↔ code). (F2)
- [ ] **P5.2 (C)** DESIGN.md ≤2 pages: engines+interface, levels+context, switch-cost model, what each switch loses, compaction, mid-run finding + test. (F3)
- [ ] **P5.3 (C)** README: install/run commands, Pi/Harbor versions, adapter, credits + own parts marked, prior work. (F1)
- [ ] **P5.4 (C)** Git tag of the plugin/policy version used for held-out (good practice; no edits during runs).
- [ ] **P5.5 (U)** On arrival: commit list **unchanged** as `HELDOUT.md`. (F4)
- [ ] **P5.6 (C)** Launch A, B, Best on every id in parallel; re-run infra failures (quota/sandbox) and log them; never count as task failures. (F5, F6)
- [ ] **P5.7 (C)** Copy Harbor outputs → `runs/`, Best decision records → `traces/`; outcomes attached.
- [ ] **P5.8 (C)** RESULTS.md generated: one table, all figures (passed/total, cost per passed task split cached/uncached/output, cache hit rate, median latency per call, wall-clock per task, switches); **plain sentence where Best did worse than A**. (F7)
- [ ] **P5.9 (C)** FAILURES.md: every plugin failure seen, matched to PREDICTIONS scenarios; Brier score computed by script. (F8)
- [ ] **P5.10 (U+C)** CLAIMS.md (confidence + file:lines, nothing beyond held-out runs) + KNOWN_GAPS.md (everything). (F9)
- [ ] **P5.11 (U+C)** MEMO.md one page to VP: recommendation first, what routing saved/cost on these tasks, what an engineer sees, how to turn it off. (F10)
- [ ] **P5.12 (U+C)** Interview prep: read Best traces; practise 5 random decisions (which model, why, cost of staying); weakest claim; how each figure was computed; one finding nobody asked about.
- [ ] **P5.13 (U)** Submit repo link + final commit before **Sat 23:00 EAT** (target 20:00 EAT buffer).

## Running logs (every day)
- [ ] **L1** KNOWN_GAPS.md — add each gap the moment it's found.
- [ ] **L2** FAILURES.md — add each plugin failure seen in any run.
- [ ] **L3** SOURCES.md — add each verified fact with its source.
- [ ] **L4** TODO.md / TRACEABILITY.md — tick with evidence commit.

---

# TRACEABILITY MATRIX (requirement → to-do → evidence → rubric row)
| ID | Requirement (source) | To-do | Evidence file(s) | Rubric row |
|---|---|---|---|---|
| R1 | Policy separate; floors; non-engineer file; task text can't go below floor (Brief req 1) | P2.1, P2.7, P5.1 | `policy/*.yaml`, POLICY.md, tests | Policy & engines 15% |
| R2 | ≥2 engines, one no-LLM, swappable (req 2) | P2.2, P4.1, P4.7 | `engines/`, tests, NOTES | Policy & engines |
| R3 | Every switch priced before; actual usage after (req 3) | P1.6, P2.4, P2.8 | `cost/`, traces, estimator check | Switch economics 15% |
| R4 | 2 routing levels + context/cost per level (req 4) | P2.5, P4.2 | `route()`, `subtask/`, DESIGN.md | Context integrity 10% |
| R5 | Context integrity, compaction = cache reset (req 5) | P2.4, P4.3 | tests, traces, DESIGN.md | Context integrity |
| R6 | ≥2 run signals step up; step-down rule (req 6) | P2.3 | `signals/`, policy, traces | Policy & engines |
| R7 | Records, `/route`, receipt, off command (req 7) | P4.4 | `receipt.ts`, receipts in runs/ | Explanation 10% |
| R8 | JSONL trace per decision incl. outcome (req 8) | P2.6, P4.8, P5.7 | `traces/` | Switch econ / Explanation |
| R9 | Pinned Pi+Harbor, mid-run test, plugin loaded in Harbor (req 9) | P1.1, P1.4, P4.5 | README, DESIGN.md, `plugin_loaded` trace | Context integrity / Results |
| F1 | README install + run commands, versions, credits | P4.6, P5.3 | README.md, scripts/ | Results integrity 20% |
| F2 | POLICY.md | P5.1 | POLICY.md | Policy & engines |
| F3 | DESIGN.md ≤2 pages | P5.2 | DESIGN.md | Switch econ / Context |
| F4 | HELDOUT.md unchanged | P5.5 | HELDOUT.md | Results integrity |
| F5 | runs/ A,B,Best all ids (+ Best receipt) | P5.6, P5.7 | runs/ | Results integrity |
| F6 | traces/ Best runs | P5.6, P5.7 | traces/ | Switch econ / Explanation |
| F7 | RESULTS.md one table, all figures, where Best worse | P4.8, P5.8 | RESULTS.md | Results integrity |
| F8 | FAILURES.md matched to predictions | L2, P5.9 | FAILURES.md | Failure prediction 10% |
| F9 | CLAIMS.md + KNOWN_GAPS.md | L1, P5.10 | both files | Calibrated claims 15% |
| F10 | MEMO.md | P5.11 | MEMO.md | Explanation |
| — | Ownership finding | P1.4, P1.5, P1.6 | experiments/, NOTES | Ownership 5% |
| I-W | World | I1, I4 | interim/world/ | Realism 35% |
| I-S | ≥3 admitted scenarios, two halves | I2, I4, I5 | interim/world/, ADMISSION.md | Realism / Sealed half 25% |
| I-C | Sources | I3, L3 | interim/SOURCES.md | Realism |
| I-P | Predictions | I6 | PREDICTIONS.md | Predictions 15% |
| I-I | Interim interview | I8 | — | Interview 25% |

## Verification
- `npm test`: floors vs any engine output (incl. injected text), 60k example, hysteresis, `/route off`, no request rewriting outside sub-tasks, POLICY.md↔code parity.
- Harbor smoke with RoutedPi: `plugin_loaded` + decision records + receipt in `runs/`.
- `make_results.py` regenerates RESULTS.md identically and fails if any HELDOUT id × {A,B,Best} is missing or any extra task appears.
- Brier score script reproduces FAILURES.md figure.
- Before each submission: walk TRACEABILITY.md — every row has a ticked to-do and an existing evidence file.

## Risks & fallbacks
Free quotas too small → Mode S or turn caps + infra reruns, disclosed · late held-out list → push-button pipeline ready Thu · Daytona image issues → Modal/E2B · Codespace timeouts → orchestrate from WSL · interview → daily walkthroughs.
