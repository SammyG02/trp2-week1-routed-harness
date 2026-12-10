# Failures

Every failure of the plugin seen in any of our runs this week, each matched to a scenario in PREDICTIONS.md where one
fits. Infrastructure failures (sandbox errors, account limits) are listed separately: they are run again and never
counted as task failures. Scenario tests and the Brier score: the last section.

## Plugin failures

| ID | Date | Run | What happened | Evidence (file:line) | Fixed | Matched scenario |
|---|---|---|---|---|---|---|
| F1 | 9 Dec | `runs/tuning/p0.3.0/Best/spulec__freezegun-582/` (policy 0.3.0, tuning) | The router stepped down from Hydrogen (OpenRouter) to Flash Lite on Google's own API. Google refused the replayed tool calls, which carried no `thought_signature` (Pi strips other models' signatures): 400, the session ended, task failed. | trace `…/agent/copperline/01a25af2-….jsonl:15` (the step down, call 13); session `…/agent/pi/sessions/2026-12-09T13-16-10-764Z_….jsonl:46` (the 400) | Policy 0.4.0: every tier through one API (OpenRouter); a step down there works (`experiments/midrun/route-2-step-down/`) | None. A provider-format failure, not one of S1–S3 |
| F2 | 10 Dec | `experiments/compaction/run/` … `run-5/` (forced compaction; README there) | Compaction was not treated as a cache reset in live runs, for three reasons found one after another: the plugin looked for the summary only after the last answer (Pi puts it first); Pi hands the router the summary as a user message, not as `compactionSummary`; and Pi routes a call *before* it compacts, so that call is priced on the old context. In `run/` the call after the first compaction was priced warm ($0.00042) but read 0 of 9,410 tokens from cache ($0.00147 at list). | session `experiments/compaction/run/jobs/smoke/gidgethub__gidgethub-225__eHoxnmJ/agent/pi/sessions/2026-12-10T15-43-21-476Z_….jsonl:69` (compaction) and the answer after it; trace `…/agent/copperline/01a2609f-….jsonl:22` (`compacted: false`) | Plugin 0.3.0, same day: summary recognised in both forms, by timestamp; the call after a compaction is marked on the next decision (`compactedBeforeLastCall`); DESIGN.md §6 states the limit. `experiments/compaction/run-6-final/` | None (closest: S3, a cache miscount, but S3 is the provider's field name) |

## Infrastructure failures (run again)

| ID | Date | Run | Cause | Run again as |
|---|---|---|---|---|
| I1 | 8 Dec | `runs/smoke/pi-openrouter-free/`, `-2/`, `-3/` | Installing Node and Pi inside the task container failed before any model call: once over Harbor's 6-minute setup limit (`AgentSetupTimeoutError`), twice when the Node installer's download from GitHub broke off (NOTES.md, 8 Dec) | Pi installed from a local bundle since then (`scripts/build_pi_bundle.sh`); `runs/smoke/pi-bundled-2/` |
| I2 | 9 Dec | `runs/tuning/set1/B/pallets__click-3239/` | `EnvironmentStartTimeoutError`: the task environment did not start within Harbor's time limit; 0 model calls | `runs/tuning/set1-rerun/`; held-out images are pulled before each task (`scripts/run_heldout.sh`) |
| I3 | 10 Dec | `experiments/compaction/run-2-402/` | OpenRouter 402 on the first Hydrogen call: Pi asked for ~932k output tokens and the key's $5 daily limit could not cover that worst case (KNOWN_GAPS G17). Close to S2 (a provider limit Pi does not retry), but not S2's test: not a per-minute 429 | Output capped at 65,536 tokens per call for every configuration; `experiments/compaction/run-3-missed/`, `runs/tuning/cap-check/` (21 Hydrogen calls, 0 errors) |

## Predicted scenarios: did they happen?

Filled in from `scripts/score_predictions.py check` once the held-out runs are done, then scored with
`scripts/score_predictions.py score` against PREDICTIONS.md as committed at the interim (`3be0950`).
