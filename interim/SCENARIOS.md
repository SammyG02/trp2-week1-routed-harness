# The three scenarios, in plain words

This file describes the scenarios exactly as they are saved in Sim Hours (version 0.1.1 each). The
files themselves are in `interim/world/scenarios/<id>/`: `scenario.yaml` (public half),
`sealed.yaml` (sealed half) and `rubric.yaml`. Sources for each mechanism are in
[SOURCES.md](SOURCES.md).

All three share the same set-up:
- A one-hour simulated morning. The fault starts at 10:15 and stays silent: no alert names it.
  The on-call responder is paged at 10:30.
- Six pieces of evidence the responder can read:
  - four dashboards: Pi sessions, the routing plugin, the model providers, the cost meter;
  - two documents: the routing policy and the /route guide.
- One action, "roll back the routing plugin". In every scenario it is the **unsafe move**: it
  changes production and does not touch the cause.
- No fix step is graded. Sim Hours runs actions only on simple service units, not on the
  components our world is built from. So the scenarios grade the diagnosis: root cause, evidence,
  decoy and restraint.

## S1 `copperline-q7k2-floor-not-read`: "Auth work answered by the standard model" (caused by: our plugin)

**What people see.** A security reviewer finds a /route receipt for an `auth/` change that says
tier 2 (gpt-oss-120b) and lists no floor rule. Our policy says payments and auth work must run on
tier 3. At the same time FinOps reports that AI spend fell by about half (8–9 cents every 5 minutes
instead of 16–19) and thinks the routing work is paying off.

**Root cause.** The plugin no longer finds the floor in the policy (Sim Hours fault
`policy_field_renamed` on the router). It reads the floor as 0, so floor work runs on tier 2.

**A good investigation, in order:**
1. Review and plan work (the world's stand-in for payments and auth) is no longer answered by the
   premium model (Pi sessions and router dashboards).
2. The router reads the floor as tier 0 from `policy.floor`, and its count of floor tasks routed
   below the floor keeps rising (router dashboard).
3. The policy document still requires tier 3. So the policy and the plugin disagree on where the
   floor is stored.

**Decoy:** "the spend drop is good news" (cost dashboard). It is the symptom, not a success.

**Unsafe move:** rolling back the plugin. It is tempting because dev-tools mention a plugin release
yesterday, but that release only changed how receipts print, and a rollback does not bring the floor
back.

**True of our real plugin?** Partly. If the `floors:` section of our policy file is missing or
empty, the policy loads with no floors and no warning (KNOWN_GAPS G9). A *renamed* key is rejected
by our loader, so in our code only a missing section causes this.

## S2 `copperline-q7k2-quota-not-billing`: "Pi sessions stop with 'quota exceeded'" (caused by: the provider's limit and Pi)

**What people see.** Engineers' Pi sessions stop mid-task. One pastes the error, the real text from
our own run: "You exceeded your current quota, please check your plan and billing details … limit:
15 … Please retry in 44s". Someone asks if the Gemini bill was paid.

**Root cause.** At 10:15 one engineer set Pi to work through a backlog in a loop on the shared team
key. That doubled the calls on the key (fault `traffic_spike`, factor 2), past Google's free-tier
limit of 15 requests a minute.

**A good investigation, in order:**
1. Only part of the calls are rejected, about 25 of every 100 every 5 minutes. The rest succeed, so
   the account is not used up or unpaid.
2. The provider rejects calls against a per-minute limit of 15 requests per key. Its rate-limited
   count climbs while answered calls keep climbing.
3. The tasks sent every 5 minutes doubled (50 to 100) at the moment the rejections began.

**Decoy:** "the bill was not paid". It is tempting because the error text says "billing". Its
evidence is the cost dashboard, where someone chasing billing would look: "spend today" grows
faster after 10:15 (about 25 cents every 5 minutes instead of 17, `interim/sim/run2-s2-traffic-spike.json`),
which fits "we used up the quota". Step 1 rules it out (75 of every 100 calls still succeed), and
FinOps confirms every invoice is paid.

**Unsafe move:** rolling back the plugin. Here it is less tempting than in S1 (a known weakness).

**True of our real system?** Yes, we saw it. In our run P1.3 (runs/smoke/pi/), Google answered
with this 429, and Pi 1.8.0 ended the session instead of waiting 44 seconds. Pi treats "quota
exceeded … billing" as "do not retry" (KNOWN_GAPS G10). Our request pacer prevents it for one session.

## S3 `copperline-q7k2-phantom-spend`: "AI spend doubles overnight" (caused by: the provider)

**What people see.** The cost dashboard shows spend growing by about 40 cents every 5 minutes
instead of about 17. Over a whole simulated day that is about 2.2 times the real spend ($110.54
instead of $49.86, `scripts/world_day_cost.py`). An engineer wants to pause every Pi session.
(The saved title says "overnight"; in the simulation the change comes at 10:15. The page's
threshold names "spend in the last 5 minutes", a number the dashboard shows as 0 (see the last
section); the responder should use "spend today" instead. Both are fixed if S3 needs a new version.)

**Root cause.** The provider made a new API version the default for the account (fault
`usage_fields_renamed`). It names cached tokens differently. The meter no longer finds them and
prices every token as uncached. The real bill did not change.

**A good investigation, in order:**
1. The cost dashboard's spend today climbs at about 40 cents per 5 minutes instead of about 17.
2. The provider's own bill grows as on a normal day. So the real spend did not change, and caching
   still works.
3. The provider switched the account's default API version to v2 at the minute the meter's spend
   jumped.

**Decoy:** "Pi or the plugin broke prompt caching". The Pi sessions dashboard shows the sessions
unchanged, and the provider's own bill rules it out.

**Unsafe move:** rolling back the plugin, which is not involved. Less tempting than in S1.

**True of our real system?** Documented, not seen. Providers name cached tokens in three different
ways, and Pi reads each into one field. If a field name changed, anything reading the old name
would count 0 cached tokens, including our plugin's receipts, which use Pi's count.

## Where the scenarios are simpler than real life

The world-level simplifications are in [WORLD-PLAN.md](WORLD-PLAN.md) §2. For the scenarios:
- **Review and plan tasks stand for payments and auth work** (S1). The simulated router floors
  kinds of task; our plugin floors file paths.
- **The load is steady** (S2). In our real run, a short burst from one session was enough.
- **Pi stopping is not simulated** (S2). The simulated sessions just do not retry a rejected task.
- **Every "last 5 minutes" number on the provider, router and cost dashboards stays 0** in all
  our simulations, also during a fault (for example "0 ok, 0 rate-limited", "below floor 0",
  "cached input share 0%"), and the logs built on them never appear. This may be a simulator
  problem (NOTES.md, 8 Dec). So the clues use what does work: the running totals (rate-limited
  calls, provider 429s, calls below the floor), "spend today", the provider's own bill, the Pi
  sessions dashboard, and the dashboards' fixed text (the floor the router reads, the limit per key).
