# Claims

Each claim with how sure we are, the file behind it, and where it stops holding. Gaps: [KNOWN_GAPS.md](KNOWN_GAPS.md).
**High** = shown by tests and by every run we have; **medium** = measured, but on few runs or one provider;
**low** = seen once.

## How the router behaves (tests and tuning runs)

| ID | Claim | Confidence | Evidence | Where it stops holding |
|---|---|---|---|---|
| C1 | Once a session names a path under `payments/` or `auth/`, no later call runs below tier 2, whatever the engine advises or the task text says. | High | Floors applied last: `plugin/src/policy.ts:544`; 1,500 random sessions: `plugin/test/invariants.test.ts:71-73,180-181`; `plugin/test/index.test.ts:72` | Only paths the session names; a path read in a way we do not parse is missed (G5) |
| C2 | POLICY.md states the same values the code reads from the policy file. | High | `plugin/test/policy-doc.test.ts:9` | Values only; the plain-words "why" lines are not checked |
| C3 | Routing changes which model answers, never what is sent: `route()` returns a model, an effort and its state, and the plugin installs no handler that could rewrite a request. | High | `plugin/src/index.ts:186-307`; `plugin/test/index.test.ts:98` | Sub-tasks get a written spec, not the conversation, by design (DESIGN.md §3) |
| C4 | The model the router chose is the model that answered: 537 of 537 routed requests in 24 traces, retries and forced compactions included. | High | `scripts/check_routing_matches.py`; DESIGN.md §7 | Our runs only (Pi 1.8.0) |
| C5 | Before a switch, the router's estimate of the next call's cost is close to what the provider then reported: actual ÷ estimate median 0.91 over 20 switches (p10 0.63, p90 2.17); 1.05 over 235 calls that stayed. | Medium | `experiments/estimate-check/README.md:13-14` | 7 tuning sessions on 3 tasks; list prices, while OpenRouter bills DeepSeek per host (G16); one call per compaction is priced warm but runs cold (C9) |
| C6 | A switch back to a model used earlier in the session is nearly warm: DeepSeek read 44,224 of 49,229 prompt tokens from cache after a 2 → 1 switch. | Medium | `experiments/estimate-check/README.md:22` | Seen on DeepSeek through OpenRouter; depends on the host's cache lifetime |
| C7 | OpenRouter bills DeepSeek V4.1 Flash at the price of the host serving it, 0.89x to 2.10x list (1.17x over 313 calls); Hydrogen is billed at list. It kept 292 of 293 consecutive calls on one host. | Medium | `experiments/openrouter-hosts/README.md:9-18` | One day of tuning calls (9–10 Dec) |
| C8 | Google's own API refuses a conversation another model started (400, missing `thought_signature`), so a step down into it ends the session. With every tier on OpenRouter the same step down works. | High | `experiments/midrun/route-2-step-down/README.md:4-5`; `runs/tuning/p0.3.0/`; NOTES.md 9 Dec | Pi 1.8.0 and Google's API as of 9 Dec |
| C9 | The router treats a compaction as a cache reset, except for one call: Pi routes a call before it decides to compact, so that call is priced warm and runs cold (1.82x the estimate in the live run). | Medium | `experiments/compaction/README.md:15-20`; `plugin/test/cost.test.ts:35`; DESIGN.md §6 | One live run, with compaction forced; held-out tasks are not expected to compact |
| C10 | Pi 1.8.0 does not retry a Google free-tier per-minute 429, so one burst ends the session. | Low | NOTES.md (8 Dec, G10 finding); `runs/smoke/pi/` | Seen once; free tier only (our held-out runs do not use it) |

## Held-out results

Filled in from [RESULTS.md](RESULTS.md) after the held-out runs (TODO P5.8), and limited to the held-out ids:
passes per configuration, cost per passed task, where Best did worse than A, cache hit rate, switches.

## What we do not claim

- That starting on tier 1 passes more tasks than starting on tier 2 would: never run (G19).
- That the `rules` engine passes more tasks than `jev`: one run each, on one task (NOTES.md 10 Dec, "Best's engine").
- That routing keeps calls under the 60-second target: measured, not used to route (POLICY.md; G8).
