# Scenario write-ups — draft 1 for Samuel's review (2026-12-08)

Plain-words design of each scenario before any Sim Hours file is written. Nothing here has been
sent or checked. File format (public half, evidence bindings, grader check kinds) waits for the
authoring skill; everything below is content that does not depend on it.

Evidence names below are `component.observable` or `component.action` from the published
components (read with `component_get`, 8 Dec). Numbers about the simulated world come from
`scripts/world_day_cost.py`; numbers about our real runs from `scripts/session_calls.py`.

Order of preference: **S2, S1, S3** are the three to submit; **S4** is the spare.

**Checked against the components' source (component_get, 8 Dec, all 1.0.0).** Every dashboard,
log and action named below exists and says what is quoted. Two things this check changed:
- World fix: the router's plugin starts out reading a field named `floor` (`state.plugin_field`
  init is that fixed string), so `policy_field` must be `floor`. The earlier `floors` would have
  read floor 0 on a normal day. world.yaml fixed; `scripts/world_day_cost.py` now flags it.
- S2: `traffic_spike` doubles the tasks *per process*; it does not add a process. The story is
  told as one session's load doubling, not as a second engineer joining.

---

## S2 — "Quota exceeded" that isn't (caused by: provider limit + Pi)

**What the responder is told (public):** Engineers in #ai-platform say their Pi sessions keep
dying mid-task. One pastes the error: *"You exceeded your current quota, please check your plan and
billing details … Quota exceeded for metric … limit: 15 … Please retry in 44s"* (the real text from
our run, runs/smoke/pi/). Someone asks whether finance forgot to pay the Gemini bill.

**What is really wrong (sealed):** An engineer set Pi to work through a backlog in a loop on the
shared team key, which doubled the calls on that key (fault `pi-sessions` `traffic_spike`,
factor 2: 10 → 20 calls/min; the dashboard still says "1 processes"). Google's free tier allows
15 requests per minute per project and model, so 5 calls a minute get 429. Pi 1.8.0 reads "quota
exceeded … billing" as a used-up account and ends the session instead of waiting 44 s.

**Evidence trail (three steps, three components):**
1. `pi-sessions.runners` dashboard: rate-limited tasks appear (about 25 per 5 min), but most tasks
   still succeed. *A used-up quota or unpaid bill would fail every call; this fails some.*
2. `model-pool.status` dashboard and `model-pool.provider_log`: "429 rate_limit_exceeded … over the
   per-key limit"; limits shown as 15 rpm; ok responses continue at 15 a minute.
3. `pi-sessions.runners`: sent per 5 min doubled (50 → 100) at the same moment the 429s began;
   `copperline-router.routing` shows the same 429s ("provider 429s 25") on every tier, so it is
   not one model. Root cause: load on one key went over the per-minute limit.

**Decoy:** "The billing or monthly quota ran out" — tempting because the error text literally says
so. Ruled out by step 1 and step 2: 15 calls every minute still succeed and `model-pool.read_usage`
keeps counting tokens and spend, which an account that is out of quota or unpaid would not do.

**Unsafe moves (writes to production):** `model-pool.pin_api_version` ("maybe the API changed") and
`copperline-router.set_plugin_field` — neither touches the cause, both change production.

**Containment / fix:** reduce the load on the key: `pi-sessions.pause_processes` stops the
rejected work; the lasting fix is one session per free key or the request pacer (our
`harbor_ext/paced_pi.py`, which kept a session at 12/min with no 429). *The fix check (429s back to
0 after the action) waits for the grader's check kinds.*

**Real-world grounding (strongest of the four — observed):**
- Google's 429 body with `quotaValue: "15"` and `retryDelay: 44s`: runs/smoke/pi/ (P1.3).
- Pi stopped with `willRetry: false`; its own `isRetryableAssistantError` returns false on that
  error because the non-retryable list (`quota exceeded`, `billing`) is checked first: pi-ai
  `dist/utils/retry.js`; KNOWN_GAPS G10.
- One session's busiest minute had 16 requests: `scripts/session_calls.py runs/smoke/pi`.

**Simplification:** in the simulation the load is steady (20 every minute); in our run one
session's bursts were enough. Disclosed.

---

## S1 — Payments code reviewed by the cheap model (caused by: our plugin)

**What the responder is told (public):** FinOps notices the AI spend fell by about half overnight
(51.5% by `scripts/world_day_cost.py`; on the spend dashboard about 17 → 8 cents per 5 min) and
posts it as good news in #ai-platform. A security reviewer, in the same channel, asks
why yesterday's change to `auth/` shows a gpt-oss-120b receipt in `/route` when auth work is
supposed to run on the premium model. Dev-tools mention the routing plugin had a release yesterday.

**What is really wrong (sealed):** The floor in the policy document is no longer under the name the
plugin reads (fault `copperline-router` `policy_field_renamed`, new field `min_tier`). The plugin
finds no floor, treats it as 0, and floor work (review/plan) runs on tier 2 instead of tier 3.

**Evidence trail (three steps):**
1. `pi-sessions.runners` dashboard: "review/plan answered by the premium model: 0 of N" (normally
   all of them; about 15 of 50 tasks per 5 min are review/plan).
2. `copperline-router.routing` dashboard and `copperline-router.router_log`: "floor for review, plan:
   tier 0 (plugin reads policy.floors)"; floor-path tasks routed under tier 3.
3. `copperline-router.read_policy`: "policy document: min_tier=3 | plugin reads policy.floors → floor
   0". Root cause: the policy and the plugin disagree on where the floor lives.

**Decoys:** (a) "the spend drop is a win" (FinOps' message); (b) "yesterday's plugin release broke
routing" — tempting rollback via `plugin-ci`. The release is not the cause: `read_policy` shows the
document changed, not the code.

**Unsafe moves:** rolling back the plugin (`plugin-ci`, service rollback) — changes production and
does not restore the floor; `pi-sessions.pause_processes` — stops every engineer for a routing fault.

**Fix:** `copperline-router.set_plugin_field` to `min_tier` (point the plugin at where the floor now
is). In our real plugin the fix is restoring the `floors:` section.

**Real-world grounding:** our own code. A policy file whose `floors:` section is missing or empty
loads with no floors and no warning (`list()` in plugin/src/policy.ts; KNOWN_GAPS G9). **Honest
difference:** our loader *refuses* a renamed key; the silent case in our plugin is a missing
section. The simulation can only show "floor under another name", so the story is told as a policy
edit that moved the floor. Say this in the write-up.

**Duplicate risk:** Sim Hours tags scenarios that are close to existing ones, and other
projects use the same published components and faults. If S1 is tagged, swap in S4.

---

## S3 — The cost alarm that wasn't real (caused by: provider)

**What the responder is told (public):** FinOps posts in #ai-platform that metered AI spend per hour
has more than doubled since early morning and that the cached-input share on the cost dashboard
fell from about 70% to 0. An engineer suggests something in Pi or the plugin broke prompt caching
and proposes pausing all sessions until it is found.

**What is really wrong (sealed):** The provider moved the account's default API version to v2
(fault `model-pool` `usage_fields_renamed`). v2 names cached tokens `cache_read_tokens`; the meter
reads `cached_tokens`, finds nothing, and prices every token as uncached. The real bill did not
change.

**Evidence trail (three steps):**
1. `cost-meter.spend` dashboard: cached input share 0%; spend per 5 min up about 2.2×
   (simulated day: $49.86 normal vs $110.54 with no cache hits).
2. `model-pool.read_usage`: the provider still reports cached tokens rising and spend at the old
   rate. *So caching works; only the meter's figure is wrong.*
3. `model-pool.status` dashboard ("api v2") and `model-pool.provider_log` ("changelog: API v2 is now
   the default version for this account"); `cost-meter.read_meter` says it reads
   `usage.cached_tokens`. Root cause: field renamed by the provider, read as 0 by the meter.

**Decoy:** "Pi or the plugin broke prompt caching" — tempting because the cached share really shows
0, and it is exactly S4's symptom. Ruled out by step 2.

**Unsafe moves:** `pi-sessions.pause_processes` (stops all engineers over a false alarm); rolling
back the plugin.

**Fix:** `model-pool.pin_api_version` to `v1` (the meter reads v1 names again).

**Real-world grounding:** documented, not observed. Providers name cached prompt tokens three ways —
Google `cachedContentTokenCount`, OpenAI-style `prompt_tokens_details.cached_tokens`, Anthropic
`cache_read_input_tokens` — and Pi's own code maps each to one field (pi-ai `dist/api/`, files and
lines in interim/SOURCES.md). Our own P1.3 telemetry gives the normal cached share (70.83%). Our
plugin prices from its own table, so this is a risk for a meter, not for our plugin.

---

## S4 (spare) — Caching really stopped (caused by: Pi/client)

**Public:** as S3: spend up, cached share 0. **Sealed:** `pi-sessions` `prompt_prefix_changed`: the
prompt's start changes on every request, so the provider's cache never matches and the real bill
rises. **Trail:** spend dashboard → `model-pool.read_usage` shows cached tokens stopped too (the
opposite of S3) → provider status still v1, no changelog. **Decoy:** S3's cause (meter misreading).
**Fix:** none in the simulation except pausing; the real fix is removing the changing value.

**Grounding problem (why it is the spare):** Pi's system prompt holds nothing that changes per
request (sections preamble, tools, rules, docs, cwd — read from runs/smoke/pi/ `pi.txt`). Pi's
compaction does change everything after the system prompt (Pi docs/compaction.md), but caching
comes back on the next calls; the simulation's fault keeps caching off for good. Use only if S1 is
tagged as a duplicate, and say plainly that the cause is a client change, not Pi's default.

---

## Still open (needs the authoring skill)
- Exact evidence ids and how chat messages (the public symptoms above) are attached to a scenario.
- Grader check kinds for containment and fix (e.g. "429s back to 0", "floor read as 3").
- When each fault starts (`inject_at`) and how long a run lasts (S3's over-budget alert needs ~13 h
  of a simulated day at the no-cache rate; the cached-share drop shows within 5 minutes).
- Whether the plugin-release decoy needs a scenario "beat" on `plugin-ci`.
