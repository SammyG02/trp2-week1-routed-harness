# Predictions

10 Dec 2026, for the plugin as it will run (policy v0.7.0). Frozen when the interim is committed.
First written 8 Dec; "What changed since 8 Dec" below says why the numbers moved. The scenarios are
described in interim/SCENARIOS.md.

## What this file is

For each scenario, we give the chance (from 0 to 1) that the same failure happens in our own runs
this week, and why we think so.

At the final, these chances are compared with FAILURES.md, our list of what really happened. The
score is the Brier score. For each scenario: (our chance − what happened)², where "what happened"
is 1 if it happened and 0 if not. A lower score is better.

**Which runs count:** every run after this version is committed: the remaining tuning runs and the
held-out runs of A, B and Best. Earlier runs are our evidence, not results. For openness: none of the
three failures below happened in the runs between the first version (8 Dec) and this one (checked over
every Pi session file in `runs/` and `experiments/`; details under each scenario).

**When a scenario counts as "happened":** each scenario below has a test. The test checks for the
scenario's *cause*, not just what it looks like. If the same symptom comes from a different cause,
it goes into FAILURES.md, but it does not count for that scenario.

## The plugin these predictions are about

Policy v0.7.0 (`policy/copperline.policy.yaml`, POLICY.md): tier 1 DeepSeek V4.1 Flash, tier 2 Gemini 4
Hydrogen, **both through OpenRouter**. Config A = Hydrogen on every call, B = DeepSeek on every call, Best =
the router. Floor `FLOOR-PAYMENTS-AUTH`: work under `payments/` or `auth/` runs on tier 2.

## What changed since 8 Dec

| 8 Dec | 10 Dec | Why (NOTES.md, 9 Dec) |
|---|---|---|
| Tier 1 Flash Lite on **Google's own API**, free tier | Tier 1 DeepSeek V4.1 Flash on **OpenRouter** | A step down to Google's own API ended a session (Google rejected replayed tool calls); Flash Lite then stopped early; DeepSeek solved the task |
| Tiers 2 and 3: gpt-oss-120b, Hydrogen | Tier 2: Hydrogen | gpt-oss-120b failed the same task in 3 of 3 sessions |
| OpenRouter's cache reporting unchecked | Seen working | DeepSeek read 89% of input from cache, Hydrogen 77% (runs/tuning/) |

So S2 dropped from 0.60 to 0.05 and S3 from 0.10 to 0.06; S1 moved from 0.03 to 0.02.

## Summary

| Scenario | Caused by | Chance |
|---|---|---|
| S3 `copperline-q7k2-phantom-spend`: "AI spend doubles overnight" | the provider (read by Pi and our plugin) | **0.06** |
| S2 `copperline-q7k2-quota-not-billing`: "Pi sessions stop with 'quota exceeded'" | Pi and the provider | **0.05** |
| S1 `copperline-q7k2-floor-not-read`: "Auth work answered by the cheapest model" | our plugin | **0.02** |

---

## S2 `copperline-q7k2-quota-not-billing`: "Pi sessions stop with 'quota exceeded'" (0.05)

**Counts as happened if:** a Pi session in our runs stops because the provider answered 429 for
going over a **per-minute** limit (requests or tokens per minute), and Pi did not retry. A session
stopped by a **daily** limit or by running out of credit does not count: there the quota really ran
out. It goes into FAILURES.md under its own name.

**Why it was likely on 8 Dec:** it happened to us. On 8 Dec (run P1.3, `runs/smoke/pi/`), Flash Lite on
Google's free tier got a 429 on its 22nd call, and Pi stopped: Google's message says "quota exceeded …
billing", and Pi 1.8.0 treats those words as "do not retry" (pi-ai `dist/utils/retry.js`; KNOWN_GAPS G10).

**Why it is unlikely now:**
- **No call goes to Google's own API any more.** Both tiers go through OpenRouter (since policy v0.4.0).
  OpenRouter's 429 says "Rate limit exceeded", which is not on Pi's do-not-retry list (pi-ai `retry.js`),
  so Pi waits and tries again.
- **We pay per call**, so our key has no free-tier cap like the 15 requests a minute that stopped us on 8 Dec. All three configurations
  also keep the request pacer (12 requests a minute, `harbor_ext/paced_pi.py`).
- No session ended with a 429 in any run on 9 Dec: of 23 Pi sessions, 22 ended normally and 1 with the
  Google 400 from the failed step down (table above, `runs/tuning/p0.3.0/`), not a 429.

**Why not 0:** OpenRouter passes on some errors from the host that serves the model. If a host behind
OpenRouter sends a per-minute limit message with the words "quota" or "billing", Pi will not retry it.
We have not seen it, and we cannot rule it out.

---

## S3 `copperline-q7k2-phantom-spend`: "AI spend doubles overnight" (0.06)

**Counts as happened if:** for some model in our runs, Pi reports **0 cached tokens on every call**
of a task with 5 or more calls, while the provider did use its cache (its own usage page or
answer shows cached tokens).

This matters because our plugin's receipts, its cost ceiling, and the cache hit rate in our results
all use Pi's cached-token count (`cacheRead`). If Pi missed the field, our costs would look too
high and our cache rate would show 0. That is the same mistake the scenario's cost meter makes.

**Why it is unlikely:**
- **Pi reads OpenRouter's cached tokens for both our models.** DeepSeek V4.1 Flash: 459,520 of 519,077
  input tokens read from cache over 36 calls (`runs/tuning/models/deepseek-v4.1-flash/`). Hydrogen: 77%
  (`runs/smoke/pinned-hydrogen/`). Pi reads this field for OpenRouter's API in pi-ai
  `openai-completions.js` (interim/SOURCES.md).
- **Pi's version is fixed at 1.8.0**, so how it reads these fields cannot change this week.
- Two short sessions on 9 Dec showed 0 cached tokens on every call (`experiments/engine-jev/`,
  `experiments/midrun/route-2-step-down/`), but every prompt there was under Google's 4,096-token minimum
  for caching, so the provider did not use its cache: that does not meet the test.

**Why not lower:** OpenRouter can send a model to a different host from one call to the next, and a host
may not report cached tokens. Our plugin trusts Pi's counts (plugin/src/cost.ts); nothing checks them
against OpenRouter's bill during a run.

---

## S1 `copperline-q7k2-floor-not-read`: "Auth work answered by the cheapest model" (0.02)

**Counts as happened if:** our plugin runs with a policy that has **no floors**. Then work that
touched `payments/` or `auth/` runs on tier 1, and the decision record does not show the rule
`FLOOR-PAYMENTS-AUTH`.

A different case does **not** count here: the plugin keeps the floor but does not notice the
`payments/` or `auth/` path (KNOWN_GAPS G5). That goes into FAILURES.md under its own name.

**Why it is very unlikely:**
- **The weakness is real** (KNOWN_GAPS G9): if the `floors:` section is missing or empty, the
  policy still loads, and nothing warns. But that only happens if someone edits the policy file
  and loses that section.
- **Our policy file has the floor** (`FLOOR-PAYMENTS-AUTH`, `min_tier: 2`, the strongest tier).
- **A test checks the live policy file**: `plugin/test/policy.test.ts`, "the live policy has
  FLOOR-PAYMENTS-AUTH, and payments/ or auth/ work gets its tier whatever the engine says". Without the
  floor, it fails.
- In the simulation, the cause is a renamed field. Our plugin rejects a renamed or misspelled key
  with an error ("unknown setting"). So in our code, only a missing section can cause this.
- The policy is frozen for the held-out runs (v0.7.0).

**For openness:** on 9 Dec one experiment (`experiments/midrun/route-2-step-down/`) used a test policy whose
floor matches a folder that does not exist, so a made-up `auth/` task ran on the cheap model. It was a
deliberate test of stepping down, the policy had a floor, and it is not one of our tuning or held-out runs,
so it does not meet the test above. FAILURES.md will list it.

**Why not 0:** any further tuning could still edit the policy file. The test only helps if it is run
after that edit and before the runs.
