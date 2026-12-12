# Claims

Each claim with how sure we are, the file behind it, and where it stops holding. Gaps: [KNOWN_GAPS.md](KNOWN_GAPS.md).
**High** = shown by tests and by every run we have; **medium** = measured, but on few runs or one provider;
**low** = seen once. **High (these runs)** = read straight from the held-out run files; it describes these 5 tasks
only.

## How the router behaves (tests and tuning runs)

| ID | Claim | Confidence | Evidence | Where it stops holding |
|---|---|---|---|---|
| C1 | Once a session names a path under `payments/` or `auth/`, no later call runs below tier 2, whatever the engine advises or the task text says. | High | Floors applied last: `plugin/src/policy.ts:544`; 1,500 random sessions: `plugin/test/invariants.test.ts:71-73,180-181`; `plugin/test/index.test.ts:72` | Only paths the session names; a path read in a way we do not parse is missed (G5) |
| C2 | POLICY.md states the same values the code reads from the policy file. | High | `plugin/test/policy-doc.test.ts:9` | Values only; the plain-words "why" lines are not checked |
| C3 | Routing changes which model answers, never what is sent: `route()` returns a model, an effort and its state, and the plugin installs no handler that could rewrite a request. | High | `plugin/src/index.ts:186-307`; `plugin/test/index.test.ts:98` | Sub-tasks get a written spec, not the conversation, by design (DESIGN.md §3) |
| C4 | The model the router chose is the model that answered: 750 of 750 routed requests in 30 traces (188 in the 5 held-out Best runs), retries and forced compactions included. | High | `scripts/check_routing_matches.py runs experiments`; DESIGN.md §7 | Our runs only (Pi 1.8.0) |
| C5 | Before a switch, the router's estimate of the next call's cost is close to what the provider then reported, at list prices: actual ÷ estimate median 0.91 over 20 switches (p10 0.63, p90 2.17) and 1.05 over 235 calls that stayed in tuning; 0.80 over 9 switches and 1.02 over 169 stays in the held-out Best runs (total $0.79 estimated, $0.88 actual). | Medium | `experiments/estimate-check/README.md:13-14`; `experiments/estimate-check-heldout/README.md` | Single calls vary widely (held-out p10–p90 0.60–1.81); list prices only: OpenRouter billed DeepSeek 1.90x list in the held-out runs (G16); one call per compaction is priced warm but runs cold (C9) |
| C6 | A switch back to a model used earlier in the session is nearly warm: DeepSeek read 44,224 of 49,229 prompt tokens from cache after a 2 → 1 switch. | Medium | `experiments/estimate-check/README.md:22` | Seen on DeepSeek through OpenRouter; depends on the host's cache lifetime |
| C7 | OpenRouter bills DeepSeek V4.1 Flash at the price of the host serving it, 0.89x to 2.10x list (1.17x over 313 calls); Hydrogen is billed at list. It kept 292 of 293 consecutive calls on one host. | Medium | `experiments/openrouter-hosts/README.md:9-18` | One day of tuning calls (9–10 Dec) |
| C8 | Google's own API refuses a conversation another model started (400, missing `thought_signature`), so a step down into it ends the session. With every tier on OpenRouter the same step down works. | High | `experiments/midrun/route-2-step-down/README.md:4-5`; `runs/tuning/p0.3.0/`; NOTES.md 9 Dec | Pi 1.8.0 and Google's API as of 9 Dec |
| C9 | The router treats a compaction as a cache reset, except for one call: Pi routes a call before it decides to compact, so that call is priced warm and runs cold (1.82x the estimate in the live run). | Medium | `experiments/compaction/README.md:15-20`; `plugin/test/cost.test.ts:35`; DESIGN.md §6 | One live run, with compaction forced; no held-out run compacted (`experiments/estimate-check-heldout/`: 0 calls after a compaction) |
| C10 | Pi 1.8.0 does not retry a Google free-tier per-minute 429, so one burst ends the session. | Low | NOTES.md (8 Dec, G10 finding); `runs/smoke/pi/` | Seen once; free tier only (our held-out runs do not use it) |

## Held-out results (a pilot: 5 tasks, one run per configuration; RESULTS.md; evaluated commit `4028869`, plugin 0.3.1, policy 0.8.0)

| ID | Claim | Confidence | Evidence | Where it stops holding |
|---|---|---|---|---|
| H1 | On the 5 held-out tasks B (DeepSeek alone) passed 4, A (Hydrogen alone) 2, Best (the router) 2. | High (as a count of these runs) | RESULTS.md; `runs/heldout/*/*/jobs/smoke/*/verifier/reward.txt` | One run per task and configuration: run-to-run chance alone can move a task (G19, G21). Says nothing about other tasks |
| H2 | Best matched A's passes for 57% less: $0.97 against $2.24 paid in all ($0.91 against $2.24 at list price, 59% less), $0.48 against $1.12 per passed task, and cost less than A on every task. Best passed every task A passed. | High (these runs) | RESULTS.md, "Where Best did worse than A", "Paid and list price" and "Task by task" | 5 tasks; A was stopped by the spend cap on one task it failed anyway (G18); A is the cheapest Gemini 4 model, not necessarily what a client runs (G11) |
| H3 | **On this pilot B beat the router**: B passed 4, Best 2, and Best cost 6.3x B paid ($0.97 against $0.15) or 12.1x at list price ($0.91 against $0.076; OpenRouter billed B's DeepSeek at 2.02x list). B was also fastest: median 222.6 s per task, against 285.8 s for Best and 377.6 s for A. | High (these runs) | RESULTS.md (main table, "Where Best did worse than B", "Paid and list price") | B ran DeepSeek at high thinking, Best's tier 1 at low (G21): this compares the router with a stronger-set cheap model, not with "the router switched off" |
| H4 | Best's two losses to B came from routing choices, not from breakage: on hermes-webui a step up to Hydrogen produced the same wrong fix as A; on pyinfra tier 1 at low thinking wrote an incomplete fix after a step down. | Medium | FAILURES.md F3, F4 (trace lines and failed tests) | One run each; whether low thinking or chance made the pyinfra difference is not known (G21) |
| H5 | The 9 switches in Best were 6 step-ups in 4 of 5 tasks (UP-NO-PROGRESS 2, UP-FAILED-COMMANDS 2, UP-SAME-FILE-EDITS 2) and 3 step-downs (DOWN-CALM-AND-PAYS); on copier it stayed on tier 1 and passed for $0.027, as B did. | High (these traces) | `traces/` (the `rulesFired` of each decision where the model changed); `scripts/rule_examples.py runs/heldout` counts every firing, also those that caused no switch | Whether stepping up helped is not shown: of the 4 tasks with a step-up, Best passed 1 (fusesoc) |
| H6 | Cache hit rate stayed above 90% for all three configurations (A 91.2%, B 95.2%, Best 91.8%), with 9 switches in Best. | High (these runs) | RESULTS.md | Pi's reported cached tokens; OpenRouter's own records were not checked per call |
| H7 | No held-out failure came from the plugin breaking: every Best run loaded plugin 0.3.1, wrote a receipt, and ended without a provider error (no 402 or 429). | High | FAILURES.md; `runs/heldout/heldout.log` | Says nothing about whether the routing choices were good (H3, H4) |

## What we do not claim

- That starting on tier 1 passes more tasks than starting on tier 2 would: never run (G19).
- That the `rules` engine passes more tasks than `jev`: one run each, on one task (NOTES.md 10 Dec, "Best's engine").
- That routing saves money against what a cheap model alone costs: on the held-out tasks it did not (H3).
- That the router would beat B with tier 1 at high thinking: never run (G21).
- That level 2 (sub-tasks) saved anything: the agent never used it in a Harbor run (G22).
- That any configuration could have passed ytmusicapi: Harbor's reference solution fails the same live-network tests in our container (`experiments/oracle-ytmusicapi/`; FAILURES.md). Counted as failed for all three, as RESULTS.md must.
- That routing keeps calls under the 60-second target: measured, not used to route (POLICY.md; G8).
