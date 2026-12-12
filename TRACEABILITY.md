# Traceability matrix

Every requirement from the tenx documents (updated versions, 7 Dec 2026) → the to-do items that build it ([TODO.md](TODO.md)) → the file that proves it → the rubric row it feeds.
Before each submission, walk this table: every row needs status ✅ and an evidence file that exists.

Status: ⬜ not started · 🟡 in progress · ✅ done (evidence exists)

## Plugin requirements (brief, "Requirements" 1–9 — each one is checked)
| ID | Requirement | To-do | Evidence | Rubric row | Status |
|---|---|---|---|---|---|
| R1 | Policy separate from engine; one non-engineer-readable file (allowed models, cost ceiling/task, latency target, sensitive-path floors, step-up, step-down, no-switch); task text can't push below a floor | P2.1, P2.7, P5.1 | `policy/copperline.policy.yaml`, POLICY.md, `plugin/test/policy-doc.test.ts` (POLICY.md = policy file), `plugin/test/invariants.test.ts` (floors vs any engine output) | Policy & engines 15% | ✅ |
| R2 | ≥2 engines, swappable without touching policy; ≥1 uses no LLM | P2.2, P4.1, P4.7 | `plugin/src/engines/`, tests, NOTES.md (10 Dec, "Best's engine") | Policy & engines | ✅ |
| R3 | Every switch priced before it happens (prefix, cache warm vs lifetime, prices incl. write premium); log estimate; log provider-reported cached/uncached after | P1.6, P2.4, P2.8 | `plugin/src/cost.ts`, `policy/prices.yaml` (write multiplier per model), `estimates` + `previousCallUsage` in each decision record, `experiments/estimate-check/` | Switch economics 15% | ✅ |
| R4 | ≥2 routing levels: between calls, and sub-tasks with a written spec; context + cost stated per level | P2.5, P4.2 | `route()` in `plugin/src/index.ts`, `plugin/src/delegate.ts`, DESIGN.md §3, `experiments/delegate-smoke/` (never used by the agent in a Harbor run: KNOWN_GAPS G22) | Context integrity 10% | ✅ |
| R5 | Context integrity: what a switch loses; compaction = cache reset; assemble context only for sub-task specs | P1.11, P2.4, P4.3 | `plugin/test/index.test.ts` X7 (no request rewritten), `switchLoses` in decision records, `plugin/test/cost.test.ts` (compaction = cache reset), FAILURES F2 (fixed), DESIGN.md §5–6 | Context integrity | ✅ |
| R6 | ≥2 run signals to step up; explicit step-down rule | P2.3 | `plugin/src/signals.ts`, policy `step_up` (4 rules) + `step_down`, traces in `runs/tuning/set1-p0.7.0/` | Policy & engines | ✅ |
| R7 | Short record per decision; `/route` in plain words; end-of-task receipt (model mix, cost, cache hit rate, est. cost if pinned to A — labelled estimate); one command to switch routing off | P4.4 | `plugin/src/receipt.ts`, `/route` and `/route off` (`plugin/src/index.ts`, test X4), receipt records in `runs/tuning/check-p0.8.0/` and every held-out Best run (`runs/heldout/Best/`) | Explanation 10% | ✅ |
| R8 | One JSONL record per decision: engine inputs+output, rule fired, stay/switch estimates, actual usage, task outcome | P2.6, P4.8, P5.7 | `traces/` (written by `scripts/make_results.py --traces`: 5 files, 188 decisions) | Switch economics / Explanation | ✅ |
| R9 | Pinned Pi version; test whether a mid-run model change takes effect at the next LLM call; Harbor version + adapter; trace shows plugin loaded in a Harbor run | P1.1, P1.4, P4.5 | README, DESIGN.md §7, `experiments/midrun/`, `plugin_loaded` in `runs/smoke/routed-2/` | Context integrity / Results integrity | ✅ |

## Final deliverables (final doc, "What you submit" 1–10)
| ID | Deliverable | To-do | Evidence | Rubric row | Status |
|---|---|---|---|---|---|
| F1 | README: one install command, one run command (config + list of ids), Pi/Harbor versions, adapter, credits with own parts marked | P4.6, P5.3 | README.md, `scripts/` | Results integrity 20% | ✅ |
| F2 | POLICY.md + policy file, version number, non-engineer readable | P5.1 | POLICY.md | Policy & engines | ✅ |
| F3 | DESIGN.md ≤2 pages (engines + interface, levels + context, switch-cost model, switch losses, compaction, mid-run finding + test) | P5.2 | DESIGN.md | Switch economics / Context integrity | ✅ |
| F4 | HELDOUT.md — the shared list, unchanged | P5.5 | HELDOUT.md | Results integrity | ✅ |
| F5 | `runs/` — Harbor output of A, B, Best on every held-out id (test result, reported usage, Best receipt) | P5.6, P5.7 | `runs/heldout/` | Results integrity | ✅ |
| F6 | `traces/` — one JSONL record per decision in the Best runs | P5.6, P5.7 | `traces/` | Switch economics / Explanation | ✅ |
| F7 | RESULTS.md — one table, A/B/Best on held-out ids only; says plainly where Best did worse than A | P4.8, P5.8 | RESULTS.md | Results integrity | ✅ |
| F8 | FAILURES.md — every plugin failure, matched to PREDICTIONS scenarios | L2, P5.9 | FAILURES.md (F1–F4, I1–I3, Brier 0.0022) | Failure prediction 10% | ✅ |
| F9 | CLAIMS.md (confidence + file:lines) + KNOWN_GAPS.md (every gap) | L1, P5.10 | KNOWN_GAPS.md (G1–G27); CLAIMS.md (C1–C10, H1–H7) | Calibrated claims 15% | ✅ |
| F10 | MEMO.md — one page to the VP, recommendation first | P5.11 | MEMO.md | Explanation | ✅ |
| OWN | A finding nobody asked for, with evidence (the final doc's example: "provider behaviour the documentation gets wrong") | P1.4, P1.5, P1.6 | README "What we found that the documentation does not say" (4 findings): `experiments/openrouter-hosts/`, `experiments/estimate-check/`, `runs/tuning/p0.3.0/`, `runs/smoke/pi/` | Ownership 5% | ✅ |

## Interim (interim doc)
| ID | Item | To-do | Evidence | Rubric row | Status |
|---|---|---|---|---|---|
| I-W | World of Copperline's agent platform (engineers, plugin, providers + cache behaviour, gateway, CI, cost dashboard, traces, owners) | I1, I4 | `interim/world/` | Realism 35% | ✅ |
| I-S | ≥3 admitted scenarios (≥1 plugin, ≥1 Pi/provider); public + sealed halves; decoy; unsafe moves | I2, I4, I5 | `interim/world/`, `interim/ADMISSION.md` | Realism / Sealed half 25% | ✅ |
| I-C | Each mechanism cited (documented or observed) | I3, L3 | `interim/SOURCES.md` | Realism | ✅ |
| I-P | PREDICTIONS.md, one probability per scenario with reasons | I6 | PREDICTIONS.md | Predictions 15% | ✅ |
| I-I | Interim interview | I8 | — | Interview 25% | ✅ |

## What each final rubric row needs for a 5 (final doc, "Rubric")
A 3 means "the work is there and you can explain what it does, but not where it stops holding". Where an interview answer contradicts the code or traces, the row takes the lower score.
| Row | Scores 5 when (quoted or closely paraphrased) | Interview asks | To-do |
|---|---|---|---|
| Switch economics 15% | Estimates hold against reported usage, and we **say with numbers when a switch pays** | Work one drawn switch decision | P2.4, P2.8, P5.2 |
| Policy & engines 15% | Every rule in POLICY.md matches the code, floors hold, each rule explained from our traces | Why each rule exists; what an engine's answer can and cannot do | P2.1, P2.7, P5.1 |
| Context integrity 10% | Name what is lost at each switch point, **show it in a trace**, treat compaction as a cache reset | What a switch loses; what compaction does to the cache | P1.11, P4.3, P5.2 |
| Results integrity 20% | Every figure for every configuration matches its runs; RESULTS.md says plainly where Best did worse than A | How one figure was computed | P4.8, P5.8 |
| Failure prediction 10% | A low Brier score, with the misses explained | Which predicted failures happened, and why the others did not | I6, P5.9 |
| Calibrated claims 15% | Every claim holds at its stated confidence; none reaches beyond the held-out runs | Where the weakest claim is weak | P5.10 |
| Explanation 10% | **All five drawn decision records** explained (which model ran, why, and what staying on the previous model would have cost); memo's recommendation is the one the results support | The five drawn decision records | P4.4, P5.11, P5.12 |
| Ownership 5% | A finding with evidence, e.g. provider behaviour the documentation gets wrong | What we found that nobody asked about | P1.5 |

## Gates to check before each submission
- [ ] No number without a run file or trace behind it (any fabricated number disqualifies).
- [ ] RESULTS.md covers every HELDOUT id × {A, B, Best} and no other task.
- [ ] Every known gap is in KNOWN_GAPS.md (an undisclosed gap caps every row at 3).
- [ ] Samuel can explain every file of code (code you can't explain scores 1).
- [ ] Interim: ≥3 scenarios admitted (otherwise no row above 3).
