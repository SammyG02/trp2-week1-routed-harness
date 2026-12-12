# Failures

Every failure of the plugin seen in any of our runs this week, each matched to a scenario in PREDICTIONS.md where one
fits. Held-out tasks that Best failed are F3–F4; held-out failures not caused by the plugin are listed apart.
Infrastructure failures (sandbox errors, account limits) are listed separately: they are run again and never counted
as task failures. Scenario tests and the Brier score: the last section.

Held-out run paths below are under `runs/heldout/Best/<task>/jobs/smoke/<trial>/`, written `…/` here. Call numbers
count from 1; `scripts/explain_decision.py` shows any of these decisions in plain words.

## Plugin failures

| ID | Date | Run | What happened | Evidence (file:line) | Fixed | Matched scenario |
|---|---|---|---|---|---|---|
| F1 | 9 Dec | `runs/tuning/p0.3.0/Best/spulec__freezegun-582/` (policy 0.3.0, tuning) | The router stepped down from Hydrogen (OpenRouter) to Flash Lite on Google's own API. Google refused the replayed tool calls, which carried no `thought_signature` (Pi strips other models' signatures): 400, the session ended, task failed. | trace `…/agent/copperline/01a25af2-….jsonl:15` (the step down, call 13); session `…/agent/pi/sessions/2026-12-09T13-16-10-764Z_….jsonl:46` (the 400) | Policy 0.4.0: every tier through one API (OpenRouter); a step down there works (`experiments/midrun/route-2-step-down/`) | None. A provider-format failure, not one of S1–S3 |
| F2 | 10 Dec | `experiments/compaction/run/` … `run-5/` (forced compaction; README there) | Compaction was not treated as a cache reset in live runs, for three reasons found one after another: the plugin looked for the summary only after the last answer (Pi puts it first); Pi hands the router the summary as a user message, not as `compactionSummary`; and Pi routes a call *before* it compacts, so that call is priced on the old context. In `run/` the call after the first compaction was priced warm ($0.00042) but read 0 of 9,410 tokens from cache ($0.00147 at list). | session `experiments/compaction/run/jobs/smoke/gidgethub__gidgethub-225__eHoxnmJ/agent/pi/sessions/2026-12-10T15-43-21-476Z_….jsonl:69` (compaction) and the answer after it; trace `…/agent/copperline/01a2609f-….jsonl:22` (`compacted: false`) | Plugin 0.3.0, same day: summary recognised in both forms, by timestamp; the call after a compaction is marked on the next decision (`compactedBeforeLastCall`); DESIGN.md §6 states the limit. `experiments/compaction/run-6-final/` | None (closest: S3, a cache miscount, but S3 is the provider's field name) |
| F3 | 11 Dec | Held-out `nesquena__hermes-webui-330_interface`, Best (fail, $0.5662; B passed for $0.0500) | DeepSeek (tier 1, `effort: low`) read code for 30 calls without an edit. At call 24 it ran the existing tests (all passed); `UP-NO-PROGRESS` counted from there, as the code does but POLICY.md did not say (KNOWN_GAPS G26), and stepped up to Hydrogen at call 31. Hydrogen wrote the main fix (call 42); the router stepped down at call 44 (`DOWN-CALM-AND-PAYS`), DeepSeek edited the same file at calls 46 and 48, and the router stepped up again at call 49 (`UP-SAME-FILE-EDITS`). The result failed the same 2 tests as A's (Hydrogen alone): the API key is not set on `os.environ` (`test_api_key_set_in_os_environ_after_apply`), and `test_skip_env_unset_leaves_default_false` (passing before) now fails. B passed after downloading the upstream fix commit (PR #330) and its tests (KNOWN_GAPS G25), so B's pass does not show what Best should have done. Cost 11x B. | trace `…/agent/copperline/01a2652d-….jsonl:26` (count starts), `:32` (step up), `:45` (down), `:50` (up); `…/verifier/report.json` | No (no change after the held-out runs; POLICY.md wording corrected, G26) | None |
| F4 | 11 Dec | Held-out `pyinfra-dev__pyinfra-1679_interface`, Best (fail, $0.0982; B passed for $0.0140) | `UP-FAILED-COMMANDS` stepped up at call 9; the router stepped down at call 16 (`DOWN-CALM-AND-PAYS`), and DeepSeek (tier 1) then wrote the fix: it passed `ConnectTimeout` to the gateway connection only and did not store it in the connection settings, so 2 of 3 target tests got `None` (`test_connecttimeout_sets_timeout_kwarg`, `test_proxyjump_propagates_connecttimeout`). Hydrogen, back from call 28 (`UP-SAME-FILE-EDITS`), changed tests, not the fix. B stored `cfg["timeout"]` and passed, after reading pyinfra v3.8.0's source and tests, which contain the fix (KNOWN_GAPS G25); Best's DeepSeek downloaded 3.7, which does not. So the difference is not evidence about thinking level (G21: no difference in reasoning was seen) or routing. | trace `…/agent/copperline/01a26536-….jsonl:10` (up), `:17` (down), `:29` (up); `…/verifier/report.json` | No (as F3) | None |

## Held-out failures not caused by the plugin

| Run | What happened | Evidence |
|---|---|---|
| `sigma67__ytmusicapi-909_interface`, A, B and Best (all fail) | All three fail the same 3 of 25 target tests (`test_get_playlist_audiobook` x2, `test_get_playlist_author`). Those tests call the live YouTube Music service from the container; the answer comes back logged out and without the `contents` the code reads (`KeyError: 'contents'`), and 14 more tests error on a missing `auth` setting. Harbor's reference solution (the task's own fix, no model) fails the same 3 tests in our container (reward 0, 12 Dec), so no agent could pass this task here. | `runs/heldout/*/sigma67__ytmusicapi-909_interface/jobs/smoke/*/verifier/test-stdout.txt`; reference solution: `experiments/oracle-ytmusicapi/` |
| `nesquena__hermes-webui-330_interface`, A (fail, $0.6677) | Stopped by the spend cap ($0.65; KNOWN_GAPS G18) after 49 calls; the verifier judged the code as left: the same 2 failed tests as Best (F3). | `runs/heldout/A/…/verifier/report.json`; RESULTS.md, "Stopped by the spend cap" |
| `pyinfra-dev__pyinfra-1679_interface`, A (fail, $0.3999) | Hydrogen's fix failed 1 of 3 target tests (`test_load_ssh_config_proxyjump`). | `runs/heldout/A/…/verifier/report.json` |

**Not a failure, but it changes what the passes mean (KNOWN_GAPS G25):** the task containers have internet access,
and in 5 of the 8 passes (all 4 of B's, and Best's copier) the agent read the maintainers' fix online before writing
its own. RESULTS.md lists every run that fetched the project's own code. A fetched nothing.

## Infrastructure failures (run again)

| ID | Date | Run | Cause | Run again as |
|---|---|---|---|---|
| I1 | 8 Dec | `runs/smoke/pi-openrouter-free/`, `-2/`, `-3/` | Installing Node and Pi inside the task container failed before any model call: once over Harbor's 6-minute setup limit (`AgentSetupTimeoutError`), twice when the Node installer's download from GitHub broke off (NOTES.md, 8 Dec) | Pi installed from a local bundle since then (`scripts/build_pi_bundle.sh`); `runs/smoke/pi-bundled-2/` |
| I2 | 9 Dec | `runs/tuning/set1/B/pallets__click-3239/` | `EnvironmentStartTimeoutError`: the task environment did not start within Harbor's time limit; 0 model calls | `runs/tuning/set1-rerun/`; held-out images are pulled before each task (`scripts/run_heldout.sh`) |
| I3 | 10 Dec | `experiments/compaction/run-2-402/` | OpenRouter 402 on the first Hydrogen call: Pi asked for ~932k output tokens and the key's $5 daily limit could not cover that worst case (KNOWN_GAPS G17). Close to S2 (a provider limit Pi does not retry), but not S2's test: not a per-minute 429 | Output capped at 65,536 tokens per call for every configuration; `experiments/compaction/run-3-missed/`, `runs/tuning/cap-check/` (21 Hydrogen calls, 0 errors) |

## Predicted scenarios: did they happen?

Runs that count (PREDICTIONS.md, "Which runs count"): every run after the interim commit `3be0950` (10 Dec 11:14
UTC): the held-out runs (15), the practice run `runs/tuning/preflight/` (3), the tuning runs `cap-check`,
`parallel-check` and `check-p0.8.0` (5) and `experiments/compaction/` (6). Checked with
`scripts/score_predictions.py check runs experiments`, which also lists earlier runs; those are evidence the
predictions were made from, not results.

| Scenario | Happened | Chance | Evidence |
|---|---|---|---|
| S1 `copperline-q7k2-floor-not-read` | 0 | 0.02 | Every Best session after the interim ran plugin 0.3.0 or later, which refuses a policy without floors at start-up (KNOWN_GAPS G9); every held-out Best trace's `plugin_loaded` record says plugin 0.3.1, policy 0.8.0 (`runs/heldout/Best/*/jobs/smoke/*/agent/copperline/*.jsonl`, line 1), and that policy has `FLOOR-PAYMENTS-AUTH` (`policy/copperline.policy.yaml`, unchanged since 10 Dec). The floor never fired in these runs: no task touched `payments/` or `auth/` (KNOWN_GAPS G20). |
| S2 `copperline-q7k2-quota-not-billing` | 0 | 0.05 | No session ended on a 429 or quota error. The only two are the 8 Dec Google free-tier stop (`runs/smoke/pi/`, two copies of one session), before the interim: the evidence S2 was written from. No 402 or 429 at all in the held-out runs (`runs/heldout/*/*/jobs/smoke/*/agent/pi/sessions/*.jsonl`). |
| S3 `copperline-q7k2-phantom-spend` | 0 | 0.06 | No session of 5+ calls showed 0 cached tokens on every call; held-out cache hit rates 91–95% (RESULTS.md). The one such session, Flash Lite on 9 Dec (`runs/tuning/p0.3.0/Best/spulec__freezegun-582/`), is before the interim (and whether Google cached there is not known). |

Each scenario is scored with its own cause test (PREDICTIONS.md, "Counts as happened if"), not by its symptom.
The chances are read from PREDICTIONS.md as committed at the interim (`3be0950`; the file has not changed since).

| Scenario | Chance | Happened | Brier (chance − happened)² |
|---|---|---|---|
| S1 | 0.02 | 0 | 0.0004 |
| S2 | 0.05 | 0 | 0.0025 |
| S3 | 0.06 | 0 | 0.0036 |
| Sum / mean | | | 0.0065 / **0.0022** |

Computed by `scripts/score_predictions.py score`. Lower is better; 0 is perfect, and always saying 0.5 would score
0.25. **What this score can and cannot show:** three scenarios, all predicted unlikely and none happened, so a low
score here only shows we did not over-predict; it cannot show the chances were sharp (a forecaster who said 0.01
for everything would score better). No scenario was left unscored.

**Policy version:** the predictions name policy v0.7.0; the held-out runs used v0.8.0, which changed no routing
rule (it counts sub-task and engine spend toward the budget, reports the latency target, and refuses a policy with
no floors; KNOWN_GAPS G15). The last change makes S1 impossible in our runs; it is scored as written anyway.

**Why none happened:** all three were rated unlikely because their causes had been removed before the interim: S1 by
the floor test (and, after the predictions were frozen, plugin 0.3.0's refusal at start-up made it impossible:
commit `3e2dc62`, 10 Dec 15:37, after the interim commit at 11:14; G15); S2 by moving every call to OpenRouter, whose 429 Pi
retries; S3 by checking that Pi reads OpenRouter's cached tokens for both models.

**What the predictions missed:** two things no scenario covered. First, the agent looking up the upstream fix
on the open internet (G25), which made the pass counts measure lookups. Second, the failures that did happen (F3, F4) are not routing breaking but routing choosing
badly: a step up to a model that wrote a wrong fix, and a step down to tier 1 that wrote an
incomplete one. No scenario covered "the router's choice is worse than staying on the cheap model", the outcome
the brief warns of (Scrouting 2026). The interim world had no scenario for it; it would be the first to add.

**Deliberate experiment, not counted (promised in PREDICTIONS.md, S1):** on 9 Dec
`experiments/midrun/route-2-step-down/` used a test policy whose floor matched a folder that does not exist, so a
made-up `auth/` task ran on the cheap model. The policy had a floor, it was a test of stepping down, and it was
before the interim, so it does not meet S1's test.
