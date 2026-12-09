# World plan

The world file is `interim/world/world.yaml`. It is saved in Sim Hours as a draft:
`software/copperline-pi-routing-q7k2`, version 1.2.0 (9 Dec 2026, sha256:a6162f9a…). The three
scenarios (0.2.0) are built on it. Versions 1.0.0 and 1.1.0 are still saved; what each version
changed is in §5 and §6. The scenarios are described in [SCENARIOS.md](SCENARIOS.md).

**Sources.** For the Sim Hours side: the published components' own source, read on 8 Dec with
`component_get` (`software/task-runner`, `software/model-router`, `software/llm-provider`,
`software/usage-meter`, all version 1.0.0). For our side: the files named in each row below.

## 1. What the Interim asks the world to contain, and which part covers it

| The Interim asks for | Part in world.yaml | Sim Hours component |
|---|---|---|
| Engineers running Pi, and the work they do | `pi-sessions` (one session at a time, see §2) | `software/task-runner@1.0.0` |
| Our plugin | `copperline-router` | `software/model-router@1.0.0` |
| …its policy file | `policy-file`: a summary of the policy (v0.2.0) | `builtin/knowledge_base@1` |
| …its decision engines | inside `copperline-router` (engine 1 = rules; engine 2 is not built yet) | — |
| …its decision records | described in the `policy-file` runbook "Decision records"; no part shows the records themselves (§2) | — |
| …the /route command | the /route runbook in `policy-file`, and the pinned thread in `oncall-chat` where receipts are pasted | `builtin/chat@1` |
| The model providers, their prices and cache behaviour | `model-pool`, and the "Model pool" sheet in `policy-file` | `software/llm-provider@1.0.0` |
| Any gateway | `openrouter`, for tiers 2 and 3 (shown, but calls do not pass through it, see §2) | `builtin/gateway@1` |
| CI | `plugin-ci` | `builtin/service@1` |
| The cost dashboard | `cost-meter` (its `spend` dashboard) | `software/usage-meter@1.0.0` |
| The traces | the same as the decision records | — |
| Who owns each part | `team` and `card.owner` on every part (ai-platform, vendor, finops, dev-tools), and the pinned "who owns what" thread in `oncall-chat` | — |

There is also `audit-trail` (`builtin/audit_log@1`). It records the actions people take during an
incident (rollbacks, pins, pauses), not the router's decisions.

The world has 9 parts and 6 connections between them. The Interim gives no minimum number of
parts; our test is that everything on its list is covered.

## 2. Where the world is simpler than real life

- **Tasks start on tier 1, not tier 2.** Our policy starts a task on tier 2 (`start_tier: 2`) and
  steps down to tier 1 when the session is calm. The simulated router cannot step down, so starting
  on tier 2 would leave tier 1 with no calls at all, and S2 is about tier 1's limit. Starting on
  tier 1 is the closest the simulator gets to "most calm work ends up on tier 1".
- **One provider part stands for two providers.** Tier 1 comes from Google; tiers 2 and 3 come
  through OpenRouter. The simulated router has only one output, so `model-pool` stands for both.
  The `openrouter` gateway is shown so players can see it and its owner, but no call passes through
  it. One rate limit (Google's 15 a minute), one cache discount (10%) and one output price multiple
  (×5) stand in for each model's own.
- **Spend is at list prices, also on Google's free tier.** The real tier 1 calls cost $0. Our cost
  dashboard and /route receipts count list prices too (`policy/prices.yaml`), so the world matches
  what our own tools would show.
- **"review" and "plan" stand for our floors.** The simulated router puts floors on kinds of task.
  Our plugin puts them on file paths (`payments/**`, `auth/**`). The share of floor work (30%) is
  a guess.
- **No stepping up or down in the simulation.** The simulated router picks one tier per task, from
  the default tier and the floor. Our plugin moves between tiers during a task when it sees signs
  of trouble.
- **Engine 2 (the cheap AI judge) is not in the world**, because it is not built yet (P4.1).
- **/route and the decision records are described as designed.** Neither is built yet (TODO P4.4,
  P2.6). No simulated part can show per-call records, so the world describes them in runbooks.
- **One Pi session at a time on the team key.** We measured that one
  session makes 10 calls a minute (P1.3). Four sessions would make 40 a minute on a key that allows
  15. Then the world would hit the limit with no fault at all, and fail the admission check that
  a world with no fault must run normally. Real teams would use a paid key with higher limits, but
  we have no checked number for that, so we model what we measured.
- **The load is steadier than real use.** The session sends 10 calls every minute, all day. Real
  sessions come in bursts: the 429 in P1.3 came from a burst of 16 calls in one minute.
- **No request budget in the router** (`plan_rpm` set to its maximum). Our plugin does not count
  requests; only the provider limits them.
- **The floor field is called `floor`.** The simulated router always starts out reading a field
  with that name, so the world must use it. Our real policy file calls its section `floors:`.
- **The "last 5 min" figures on the router, provider and meter dashboards always show 0** in our
  simulations, even while calls are rejected; running totals work. This looks like a simulator
  problem; we are asking the tutors. The scenario clues use only numbers that do show up.

## 3. Where each number comes from

| Value | Source |
|---|---|
| Tier models, floor tier 3, floor id | `policy/copperline.policy.yaml` v0.2.0 |
| Start tier 1 | our choice; the policy says tier 2 (§2) |
| Prices 150 / 9 / 30 cents per million input tokens, output ×5, cached input at 10% | `policy/prices.yaml` (Hydrogen and gpt-oss-120b on OpenRouter, Flash Lite on Google); sources in SOURCES.md |
| 15 requests a minute | `quotaValue: "15"` in Google's own 429 answer in P1.3 (runs/smoke/pi/); the AI Studio console shows the same (NOTES.md, 8 Dec) |
| 250,000 tokens a minute | Gemini free tier for Flash Lite, AI Studio console (NOTES.md, 8 Dec) |
| $5 a day on the OpenRouter key; 402 on a negative balance | OpenRouter settings, NOTES.md 8 Dec |
| `max_fallbacks: 0`, `retry_copies: 0` | our plugin has no fallback (plugin/src); Pi 1.8.0 does not retry Google's free-tier 429 (KNOWN_GAPS G10) |
| 1 session, 10 calls a minute, prompt 9,707 tokens, 70.83% cached, output 313 tokens, 2,460 ms per call | P1.3, printed by `scripts/session_calls.py runs/smoke/pi` |
| `plan_rpm: 100000` | our plugin counts no requests; the setting's maximum stands for "no budget" |
| Daily budget $60 | our choice: above a normal simulated day ($48.32) and below a day with no cache hits ($107.13); `scripts/world_day_cost.py` |
| Share of floor work 30% | **a guess** (the component's default); not measured yet. It changes only how much is spent |

## 4. The scenarios

Three scenarios, described in [SCENARIOS.md](SCENARIOS.md); sources in [SOURCES.md](SOURCES.md).

| # | What goes wrong | Caused by | Sim Hours fault | Is it true of our real system? |
|---|---|---|---|---|
| S1 | The plugin no longer finds the floor in the policy, so payments/auth work runs on the cheapest tier | our plugin | `copperline-router` `policy_field_renamed` | **Partly.** A missing or empty `floors:` section loads silently (KNOWN_GAPS G9); a renamed key is rejected |
| S2 | One session's calls double and go over Google's limit of 15 a minute; Pi treats the "quota exceeded … billing" 429 as final and stops | the provider and Pi | `pi-sessions` `traffic_spike`, factor 2 | **Yes, we saw it** in P1.3 (runs/smoke/pi/; KNOWN_GAPS G10) |
| S3 | The provider renames its usage fields; the meter reads cached tokens as 0 and shows about 2.2 times the real spend | the provider | `model-pool` `usage_fields_renamed` | **Documented**, not seen |

Sim Hours faults we do not use, because they are not true of our plugin: `fallback_ignores_floor`
(our plugin has no fallback) and `per_process_budgets` (our plugin has no request budget at all).

## 5. Version 1.1.0 (8 Dec): what changed from 1.0.0, and why

- Model pool brought up to date with policy v0.2.0: tiers 2 and 3 now go through OpenRouter, and
  tier 2's price is $0.09 (was $0.33 on Groq). The `openrouter` gateway is added, and a "Model pool"
  sheet with prices, limits and cache rules.
- Tasks start on tier 1. In 1.0.0 tier 1 got no calls in any run, yet S2's error names the tier 1
  model (§2).
- Router `processes` set to 1, to match the one measured session (was 4).
- `decision-records` renamed `audit-trail`: that block only records people's actions, so it could
  not show decision records. The records are now described in a runbook (§2).
- `oncall-chat` has two pinned threads: who owns what, and how to ask about a routing decision.
- Effect, from four runs with the same seed (`interim/sim/run6`–`run9`, against `run1`–`run5`
  for 1.0.0): every fault gives the same counts as before (115 rejected calls in S2, 82 calls
  below the floor in S1, the same meter gap in S3). The calls that were on tier 2 are now on
  tier 1, and spend is 3–5% lower.

## 6. Version 1.2.0 (9 Dec): three built-in units for admission's fix checks

- **Why.** Admission failed every scenario with `no_symptom_checks`: the answer key needs a fix
  check that sees the symptom. Fix checks and faults only work on Sim Hours' built-in units, not
  on composed components like our router or model pool. A tutor confirmed this on Slack (9 Dec)
  and advised putting the fault on a built-in unit and letting the components show the effect.
- **What was added.** A chain for Pi's calls on the shared team key: `call-queue` (queue) →
  `call-sender` (worker, 15 calls a minute: Google's free-tier limit) → `gemini-api` (external API).
  There are two connectors. Nothing else changed.
- **How the scenarios use it.** Each scenario adds a silent fault on `call-sender`: every 2nd to 4th
  call fails with a reason that matches the story. The fault starts at the same time as the main fault.
  Two fix checks watch the chain: no dead calls in the queue, and calls delivered within 10 minutes.
  Three pieces of evidence show it: queue depth, the sender's log and the calls the API received.
- **Where this is weaker than the rest.**
  - The chain is not connected to `pi-sessions` or `model-pool`. In the picture it is a separate row.
  - It fits S2 well: calls really are rejected at the key's limit. It fits S1 and S3 less well:
    there it stands for a check that rejects answers (S1) or for usage records that can't be
    recorded (S3).
  - The root cause each scenario grades is unchanged and still on the composed component.
- **Not tested locally.** `world_simulate` does not run built-in units, so the only test is
  admission itself.
- Saved 9 Dec with S2 0.2.0, sha256:a6162f9a…; `world.yaml` matches the saved version exactly.
