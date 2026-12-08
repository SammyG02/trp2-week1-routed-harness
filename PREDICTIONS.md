# Predictions

Draft 1, 8 Dec 2026. It is frozen when the interim is committed.

## What this file is

For each scenario, we give the chance (from 0 to 1) that the same failure happens in our own runs
this week, and why we think so.

At the final, these chances are compared with FAILURES.md, our list of what really happened. The
score is the Brier score. For each scenario: (our chance − what happened)², where "what happened"
is 1 if it happened and 0 if not. A lower score is better.

**Which runs count:** every run after this file is committed. That means the tuning runs and the
held-out runs of A, B and Best. Earlier runs are our evidence, not results. S2 already happened
once, on 8 Dec (see below).

**When a scenario counts as "happened":** each scenario below has a test. The test checks for the
scenario's *cause*, not just what it looks like. If the same symptom comes from a different cause,
it goes into FAILURES.md, but it does not count for that scenario.

**Where the numbers come from:** two of our runs of the same task, printed by a script:
- `python3 scripts/session_calls.py runs/smoke/pi`: the first run, without the pacer.
- `python3 scripts/session_calls.py runs/smoke/pi-paced`: the same task with our request pacer,
  which allows at most 12 requests a minute.

## Summary

| Scenario | Caused by | Chance |
|---|---|---|
| S2: "Quota exceeded" that isn't | Pi and the provider | **0.60** |
| S3: The cost alarm that wasn't real | the provider (read by Pi and our plugin) | **0.10** |
| S1: Payments code reviewed by the cheap model | our plugin | **0.03** |
| S4 (spare, only used if it replaces one above) | Pi or the client | 0.05 |

---

## S2: "Quota exceeded" that isn't (0.60)

**Counts as happened if:** a Pi session in our runs stops because the provider answered 429 for
going over a **per-minute** limit (requests or tokens per minute), and Pi did not retry. A session
stopped by a **daily** limit does not count. That is this scenario's decoy (the quota really ran
out). It goes into FAILURES.md under its own name.

**Why we think it is likely:**
- **It already happened to us.** On 8 Dec (run P1.3), one Pi session on Gemini 3.5 Flash Lite
  sent 16 requests in one minute. Google's free limit is 15. The 22nd call got a 429, and Pi
  stopped the session. Pi 1.8.0 never retries this error, because Google's message says "quota
  exceeded … billing", and Pi treats those words as "do not retry" (pi-ai
  `dist/utils/retry.js`; KNOWN_GAPS G10).
- **Our pacer limits requests, not tokens.** With the pacer (`harbor_ext/paced_pi.py`), the same
  task sent at most 12 requests in any minute and got no 429. But Google's free tier also limits
  **tokens** per minute: 250,000 for Flash Lite (AI Studio console, 8 Dec). In the paced run, the
  busiest minute already had 265,871 tokens. Prompts also grew from 1,882 to 25,703 tokens during
  the 35 calls of that task. Held-out tasks can be longer, so their prompts can get bigger.

**Why not higher:**
- The paced run went over 250,000 tokens in a minute and still got **no** 429. Maybe Google counts
  tokens differently than we do. For example, it may not count cached tokens, which were 77% of
  the prompt tokens. We do not know yet.
- Our pool (decided 8 Dec, P1.8; README "Model pool") keeps only tier 1, Flash Lite, on Google's
  free tier. Tiers 2 and 3 go through OpenRouter, paid. OpenRouter's 429 says "Rate limit exceeded",
  and Pi retries that (its wording is not on Pi's do-not-retry list; read in pi-ai `retry.js`, not
  yet seen in a run). So only calls on tier 1 can end this way. We kept 0.60 because tier 1 still
  runs many calls in Best and in the tuning runs, and Google's **daily** limit (500) gives the same
  "quota exceeded" text, which the pacer does not prevent. A daily-limit stop is this scenario's
  decoy and does not count, but it shows how often these runs meet Google's limits.

---

## S3: The cost alarm that wasn't real (0.10)

**Counts as happened if:** for some model in our runs, Pi reports **0 cached tokens on every call**
of a task with 5 or more calls, while the provider did use its cache (its own usage page or
answer shows cached tokens).

This matters because our plugin's receipts, its cost limit, and the cache hit rate in our results
all use Pi's cached-token count (`cacheRead`). If Pi missed the field, our costs would look too
high and our cache rate would show 0. That is the same mistake the scenario's cost meter makes.

**Why we think it is unlikely:**
- **It works for Gemini.** Pi reads Google's cached-token field correctly. In our two runs, 17 of
  22 and 29 of 35 calls reported cached tokens (70.83% and 77.43% of prompt tokens). Two of our
  three models (Flash Lite and Hydrogen) use this same Google API.
- **Pi's version is fixed at 1.8.0**, so how it reads these fields cannot change this week. A
  provider renaming a field in the next four days is unlikely.

**Why not lower:**
- Our tier 2 and tier 3 models now go through **OpenRouter**, which we have not used in a paid run
  yet. OpenRouter passes usage on from whichever host serves the model. Pi reads cached tokens for
  this kind of API from one field (pi-ai `openai-completions.js`; interim/SOURCES.md). We have not
  checked yet that OpenRouter fills that field for Hydrogen or gpt-oss-120b.
- Our plugin trusts Pi's token counts (plugin/src/cost.ts). Nothing checks them against the
  provider's bill.

---

## S1: Payments code reviewed by the cheap model (0.03)

**Counts as happened if:** our plugin runs with a policy that has **no floors**. Then work that
touched `payments/` or `auth/` runs on a model below tier 3, and the decision record does not show
the rule `FLOOR-PAYMENTS-AUTH`.

A different case does **not** count here: the plugin keeps the floor but does not notice the
`payments/` or `auth/` path (KNOWN_GAPS G5). That goes into FAILURES.md under its own name.

**Why we think it is very unlikely:**
- **The weakness is real** (KNOWN_GAPS G9): if the `floors:` section is missing or empty, the
  policy still loads, and nothing warns. But that only happens if someone edits the policy file
  and loses that section.
- **Our policy file has the floor** (`policy/copperline.policy.yaml`: rule `FLOOR-PAYMENTS-AUTH`,
  `min_tier: 3`).
- **Our tests would catch it if the floor went missing.** `plugin/test/policy.test.ts` loads the
  real policy file. It checks that work touching `payments/` always gets tier 3, whatever the
  engine advises. Without floors, that test fails.
- In the simulation, the cause is a renamed field. Our plugin rejects a renamed or misspelled key
  with an error ("unknown setting"). So in our code, only a missing section can cause this.
- We do not plan to change the floors this week.

**Why not 0:** the tuning runs may lead us to edit the policy file. The tests only help if we run
them after that edit and before the runs.

---

## S4 (spare): Caching really stopped (0.05)

This counts only if S4 replaces one of the scenarios above.

**Counts as happened if:** in one of our tasks, cached tokens stop for the **rest of the task** on
the same model, because the start of the prompt changes on every call.

Two things do **not** count:
- Our plugin switching models. A new model never has our cache. The plugin knows this and includes
  it in its cost estimate (plugin/src/cost.ts).
- A compaction (Pi shortening the conversation). The cache comes back on the next calls.

**Why we think it is unlikely:** Pi's system prompt has nothing that changes from call to call. We
read it in the log of our first run (runs/smoke/pi, `pi.txt`): its parts are the preamble, tools,
rules, docs and the working folder, with no date or time. In both our runs, cached tokens started
after the first 4 to 6 calls and never stopped (17 of 22 and 29 of 35 calls).

**Why not lower:** we have only two runs of one small task, on one provider.
