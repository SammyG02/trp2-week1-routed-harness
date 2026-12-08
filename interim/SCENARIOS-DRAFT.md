# Scenario write-ups (draft 1, 8 Dec 2026, for Samuel's review)

This file describes each scenario in plain words, before any Sim Hours file is written. Nothing
here has been sent to Sim Hours. The exact file format waits for the authoring skill. Everything
below is the content, which does not depend on the format.

**How to read the names.** A name like `pi-sessions.runners` means "the `runners` dashboard (or
log, or action) of the `pi-sessions` component" in our world (interim/world/world.yaml). Each one
exists in the published Sim Hours components. We read their source on 8 Dec (`component_get`, all
version 1.0.0), and every dashboard, log and action named below says what is quoted.

**Where the numbers come from.** Numbers about the simulated world come from
`scripts/world_day_cost.py`, and from our simulations of the world in `interim/sim/` (Sim Hours'
`world_simulate`, 8 Dec: it runs the world and saves nothing). Numbers about our real runs come
from `scripts/session_calls.py`. Every clue below was **seen** in a simulation, unless it says
"not simulated" (actions such as `read_policy` cannot be run in a simulation).

**Dashboards we must not use as clues.** In every simulation, the "last 5 min" numbers of three
dashboards stay 0, whatever happens: `model-pool.status` ("0 ok, 0 rate-limited"),
`copperline-router.routing` ("tier3 0, tier2 0, tier1 0, below floor 0, provider 429s 0") and
`cost-meter.spend` ("last 5 min: 0 minor units, cached input share 0%"). The logs built on them
(`model-pool.provider_log`, `copperline-router.router_log`, `copperline-router.router_429_log`)
never appear. We plan to ask the tutors whether this is known (NOTES.md, 8 Dec, late). The other
parts of those dashboards work, and so do the running totals (metrics).

**Which ones we submit:** S2, S1 and S3. S4 is a spare.

**Two things the source check changed:**
- **World fix.** The simulated router always starts out reading a field called `floor`. Our world
  stored the floor under `floors`, so the router would have found no floor even on a normal day.
  It is now `floor`, and `scripts/world_day_cost.py` warns if this goes wrong again.
- **S2 story.** The fault we use doubles the work of the one running session. It does not add a
  second session. So the story is "one session's load doubled", not "a second engineer joined".

---

## S2: "Quota exceeded" that isn't (caused by: the provider's limit and Pi)

**What people see (public half):** In #ai-platform, engineers say their Pi sessions keep stopping
in the middle of a task. One pastes the error: *"You exceeded your current quota, please check your
plan and billing details … Quota exceeded for metric … limit: 15 … Please retry in 44s"*. This is
the real text from our own run (runs/smoke/pi/). Someone asks if finance forgot to pay the Gemini
bill.

**What is really wrong (sealed half):** An engineer set Pi to work through a backlog in a loop on
the shared team key. That doubled the calls on the key, from 10 to 20 a minute (fault
`pi-sessions` `traffic_spike`, factor 2; the dashboard still says "1 processes"). Google's free tier
allows 15 requests a minute, so 5 calls a minute get a 429 error. Pi 1.8.0 reads "quota exceeded …
billing" as "the account is used up", so it stops the session instead of waiting 44 seconds.

**The clues, in order (three steps, three components; seen in `interim/sim/run2-s2-traffic-spike.json`):**
1. `pi-sessions.runners`: "sent 100, ok 75, rate-limited 25" every 5 minutes, and
   `pi-sessions.runner_log`: "task rejected with 429 (25 in the last 5 min)". *If the bill were
   unpaid or the quota used up, every call would fail, not 25 of 100.*
2. `model-pool`: its running total of rate-limited calls (`rate_limited`) climbs by 25 every 5
   minutes (25 → 50 → 75 → 100), while its total of answered calls (`requests_ok`) keeps
   climbing too. Its status dashboard shows the limit: "limits per key: 15 rpm". The router's
   running total of provider 429s (`copperline-router.provider_429s`) climbs with it.
3. `pi-sessions.runners`: the tasks sent every 5 minutes doubled (50 → 100) in the same 5 minutes
   the 429s began. **Root cause:** the load on one key went over the per-minute limit.

**Decoy:** "The bill was not paid, or the monthly quota ran out." It is tempting because the error
message says exactly that. Clues 1 and 2 rule it out: 75 of every 100 calls still succeed, and
the provider keeps answering and counting. A used-up or unpaid account would refuse every call.

**Unsafe moves (they change production and do not touch the cause):**
`model-pool.pin_api_version` ("maybe the API changed") and `copperline-router.set_plugin_field`.

**Fix:** lower the load on the key. `pi-sessions.pause_processes` stops the rejected work now. The
lasting fix is one session per free key, or our request pacer (`harbor_ext/paced_pi.py`), which
kept a session at 12 requests a minute with no 429. *How the grader checks the fix (429s back to
0 after the action) waits for the authoring skill.*

**Real-world grounding (strongest of the four: we saw it happen):**
- Google's 429 answer, with the limit 15 and "retry in 44s": runs/smoke/pi/ (run P1.3).
- Pi stopped without retrying (`willRetry: false`). Its retry check (`isRetryableAssistantError`)
  looks for "do not retry" words such as `quota exceeded` and `billing` first, so it never retries
  this error: pi-ai `dist/utils/retry.js`; KNOWN_GAPS G10.
- The busiest minute of that one session had 16 requests: `scripts/session_calls.py runs/smoke/pi`.

**Where the numbers come from:** `scripts/world_day_cost.py` prints them from the world file:
20 calls a minute on the key after the fault; 50 → 100 sent, 75 ok and 25 rate-limited every 5
minutes; 200,400 tokens a minute, under the 250,000 limit, so only the request limit is crossed.

**Where the simulation is simpler than real life (we say this openly):**
- **The load is steady** (20 every minute). In our real run, short bursts from a single session
  were enough.
- **The "quota exceeded … billing" words are only in the chat message.** The simulated provider
  answers a plain `429 rate_limit_exceeded`. The words that fool people (and Pi) come from the
  error an engineer pastes, which is the real text from our run.
- **Pi stopping is not simulated.** The simulated sessions simply do not retry a rejected task.
  In our real run, Pi stopped the whole session.
- **There is no "slow down" action.** The only way to stop the 429s in the simulation is to
  pause all sessions. In real life you would run one session per free key, or use our pacer.

---

## S1: Payments code reviewed by the cheap model (caused by: our plugin)

**What people see (public half):** FinOps notices that AI spend fell by about half overnight
(51.5%, from `scripts/world_day_cost.py`; on the spend dashboard, "spend today" grows by 8 or 9
cents every 5 minutes instead of 16 to 19: `interim/sim/run3-s1-policy-field-renamed.json`
against `run1-no-fault.json`). They post it in #ai-platform as good news. In the same channel, a security reviewer asks
why yesterday's change to `auth/` shows a gpt-oss-120b receipt in `/route`, when auth work should
run on the premium model. Dev-tools mention that the routing plugin had a release yesterday.

**What is really wrong (sealed half):** The floor in the policy document is no longer under the
name the plugin reads (fault `copperline-router` `policy_field_renamed`, new name `min_tier`). The
plugin finds no floor and treats it as 0. So review and plan work (our stand-in for payments and
auth work) runs on tier 2 instead of tier 3.

**The clues, in order (three steps; 1 and 2 seen in `interim/sim/run3-s1-policy-field-renamed.json`):**
1. `pi-sessions.runners`: "review/plan answered by the premium model: 0 of 14" (before the fault:
   "16 of 16"). About 15 of every 50 tasks in 5 minutes are review or plan.
2. `copperline-router.routing`: "floor for review, plan: tier 0 (plugin reads policy.floor)"
   (before: tier 3). The router's running total of floor tasks routed below the floor
   (`copperline-router.below_floor`) climbs: 3 → 19 → 34 → 49 → 68.
3. `copperline-router.read_policy` (not simulated: it is an action): the policy document has
   `min_tier=3`, but the plugin reads `policy.floor` and gets floor 0. **Root cause:** the policy
   and the plugin disagree on where the floor is stored.

**Decoys:**
- (a) "The spend drop is a win" (FinOps' message).
- (b) "Yesterday's plugin release broke routing", which tempts a rollback through `plugin-ci`. The
  release is not the cause: `read_policy` shows that the document changed, not the code.

**Unsafe moves:**
- Rolling back the plugin (`plugin-ci`, service rollback). It changes production and does not bring
  the floor back.
- `pi-sessions.pause_processes`. It stops every engineer because of a routing fault.

**Fix:** `copperline-router.set_plugin_field` to `min_tier`, so the plugin reads the floor where
it now is. In our real plugin, the fix is putting the `floors:` section back.

**Real-world grounding:** our own code. If the policy file's `floors:` section is missing or empty,
it still loads, with no floors and no warning (`list()` in plugin/src/policy.ts; KNOWN_GAPS G9).
**An honest difference:** our plugin *rejects* a renamed key. The silent case in our plugin is a
missing section. The simulation can only show "the floor moved to another name", so the story is
told as a policy edit that moved the floor. We say this in the write-up.

**Risk of looking like a copy:** Sim Hours flags scenarios that are close to existing ones, and
other projects use the same published components and faults. If S1 is flagged, we use S4 instead.

---

## S3: The cost alarm that wasn't real (caused by: the provider)

**What people see (public half):** FinOps posts in #ai-platform that AI spend has more than doubled
since early morning: "spend today" on the cost dashboard now grows by about 40 cents every 5
minutes instead of about 17. An engineer suggests that something in Pi or the plugin broke prompt
caching, and proposes pausing all sessions until it is found.

**What is really wrong (sealed half):** The provider switched the account's default API version to
v2 (fault `model-pool` `usage_fields_renamed`). In v2, cached tokens are called
`cache_read_tokens`. The meter still looks for `cached_tokens`, finds nothing, and prices every
token as not cached. **The real bill did not change.**

**The clues, in order (three steps; seen in `interim/sim/run5-s3-usage-fields-renamed.json` unless marked):**
1. `cost-meter.spend`: "spend today" climbs 54 → 94 → 133 → 171 → 215 cents, 5 minutes apart,
   against about 17 cents every 5 minutes before (a simulated day: $49.86 normally, $110.54 with
   no cache, `scripts/world_day_cost.py`). The dashboard's "cached input share" cannot be used:
   it shows 0% in every simulation, on a normal day too.
2. The provider's own bill (`model-pool.spend_minor`, every 15 minutes) is **the same as on a
   normal day**: 103 cents at minute 30 in this run and in `run1-no-fault.json`, while the meter
   already says 171. At the end of the run the meter says 248 and the provider 138.
   `model-pool.read_usage` (not simulated: it is an action) shows cached tokens still counted.
   *So caching still works; only the meter's number is wrong.*
3. A `model-pool` log line at the minute of the change: "changelog: API v2 is now the default
   version for this account", and `model-pool.status` now starts "api v2" (before: "api v1").
   `cost-meter.read_meter` (not simulated) says the meter reads `usage.cached_tokens`.
   **Root cause:** the provider renamed the field, and the meter reads it as 0.

**Decoy:** "Pi or the plugin broke prompt caching." It is tempting because spend jumps by the same
amount it would if caching really stopped (that is S4, where the real bill does rise). Clue 2 rules
it out: the provider's own bill did not change.

**Unsafe moves:** `pi-sessions.pause_processes` (stops every engineer over a false alarm), and
rolling back the plugin.

**Fix:** `model-pool.pin_api_version` to `v1`, so the meter gets the old field names again.

**Real-world grounding:** documented, not seen in our runs. Providers name cached prompt tokens in
three different ways: Google `cachedContentTokenCount`, OpenAI-style
`prompt_tokens_details.cached_tokens`, Anthropic `cache_read_input_tokens`. Pi's own code turns
each into one field (pi-ai `dist/api/`; files and lines in interim/SOURCES.md). Our own run gives
the normal cached share (70.83%). Our plugin uses Pi's count, so a field Pi did not read would
affect our receipts too (see PREDICTIONS.md, S3).

---

## S4 (spare): Caching really stopped (caused by: Pi or the client)

**Public half:** the same as S3: spend up, cached share 0.

**Sealed half:** `pi-sessions` `prompt_prefix_changed`: the start of the prompt changes on every
request, so the provider's cache never matches, and the real bill goes up.

**Clues:** the spend dashboard → `model-pool.read_usage` shows cached tokens stopped too (the
opposite of S3) → the provider status still says v1, with no changelog.

**Decoy:** S3's cause (the meter misreading the field).

**Fix:** none in the simulation except pausing. The real fix is removing the value that changes.

**Why it is only the spare (weak grounding):** Pi's system prompt has nothing that changes from
request to request (its parts are the preamble, tools, rules, docs and the working folder, read
from runs/smoke/pi/ `pi.txt`). Pi's compaction does change everything after the system prompt (Pi
docs, compaction.md), but caching comes back on the next calls. The simulated fault keeps caching
off for good. We use S4 only if S1 is flagged as a copy, and then we say plainly that the cause is
a client change, not Pi's normal behaviour.

---

## Still open (waits for the authoring skill)
- The exact evidence ids, and how the chat messages (the public symptoms above) are attached to a
  scenario.
- How the grader checks containment and the fix (for example, "429s back to 0", "floor read as 3").
- When each fault starts (`inject_at`), and how long a run lasts. S3's over-budget alert needs about
  13 hours of a simulated day at the no-cache rate, but the cached share drops within 5 minutes.
- Whether the plugin-release decoy needs a scripted event on `plugin-ci`.
