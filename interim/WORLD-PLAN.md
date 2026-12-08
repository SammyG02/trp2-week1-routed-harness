# World plan

The world file is `interim/world/world.yaml`. It is saved in Sim Hours as a draft:
`software/copperline-pi-routing-q7k2`, version 1.0.0 (8 Dec 2026). The scenarios are described in
[SCENARIOS.md](SCENARIOS.md).

**Sources.** For the Sim Hours side: the published components' own source, read on 8 Dec with
`component_get` (`software/task-runner`, `software/model-router`, `software/llm-provider`,
`software/usage-meter`, all version 1.0.0). For our side: the files named in each row below.

## 1. What the Interim asks the world to contain, and which part covers it

| The Interim asks for | Part in world.yaml | Sim Hours component |
|---|---|---|
| Engineers running Pi, and the work they do | `pi-sessions` (one session at a time, see §2) | `software/task-runner@1.0.0` |
| Our plugin | `copperline-router` | `software/model-router@1.0.0` |
| …its policy file | `policy-file` (two documents: a summary of the policy, and a guide to /route) | `builtin/knowledge_base@1` |
| …its decision engines | inside `copperline-router` (engine 1 = rules; engine 2 is not built yet) | — |
| …its decision records | `decision-records` | `builtin/audit_log@1` |
| …the /route command | the /route guide in `policy-file`, and `oncall-chat`, where receipts are pasted | — |
| The model providers, their prices and cache behaviour | `model-pool` | `software/llm-provider@1.0.0` |
| Any gateway | none in the world: it shows our pool of 7–8 Dec, called directly. Since 8 Dec evening, tiers 2 and 3 go through OpenRouter, a gateway the world leaves out (§2) | — |
| CI | `plugin-ci` | `builtin/service@1` |
| The cost dashboard | `cost-meter` (its `spend` dashboard) | `software/usage-meter@1.0.0` |
| The traces | `decision-records` | `builtin/audit_log@1` |
| Who owns each part | `team` and `card.owner` on every part (ai-platform, vendor, finops, dev-tools) | — |

The world has 8 parts and 6 connections between them. The Interim gives no minimum number of
parts; our test is that everything on its list is covered.

## 2. Where the world is simpler than real life

- **The world shows our model pool as of 7–8 Dec.** It names Gemini and Groq. On 8 Dec evening we
  moved tiers 2 and 3 to OpenRouter (README, "Model pool"), and the strongest model is not final
  yet. Changing the world would change the prices the simulations ran on, and so the numbers the
  scenarios quote. We will update the world if the scenarios need new versions anyway.
- **One provider part stands for two providers.** In the pool the world shows (7–8 Dec), our
  models came from Gemini (tiers 1 and 3) and Groq (tier 2). The simulated router has only one output, so `model-pool` stands for both. One
  rate limit, one cache discount and one output price multiple stand in for each model's own.
- **"review" and "plan" stand for our floors.** The simulated router puts floors on kinds of task.
  Our plugin puts them on file paths (`payments/**`, `auth/**`). The share of floor work (30%) is
  a guess.
- **No stepping up or down in the simulation.** The simulated router picks one tier per task, from
  the default tier and the floor. Our plugin moves between tiers during a task when it sees signs
  of trouble.
- **Engine 2 (the cheap AI judge) is not in the world**, because it is not built yet (P4.1).
- **One Pi session at a time on the team key.** We measured that one
  session makes 10 calls a minute (P1.3). Four sessions would make 40 a minute on a key that allows
  15. Then the world would hit the limit with no fault at all, and fail the admission check that
  a world with no fault must run normally. Real teams would use a paid key with higher limits, but
  we have no checked number for that, so we model what we measured.
- **The load is steadier than real use.** The session sends 10 calls every minute, all day. Real
  sessions come in bursts: the 429 in P1.3 came from a burst of 16 calls in one minute.
- **No request budget in the router** (`plan_rpm` set to its maximum). Our plugin does not count
  requests; only the provider limits them.
- **One output price multiple (×5) for all tiers.** It is Hydrogen's. Flash Lite's is 8.3 and
  gpt-oss-120b's is 2.2 (policy/prices.yaml). It changes how much is spent, not the cause of any
  scenario.
- **The floor field is called `floor`.** The simulated router always starts out reading a field
  with that name, so the world must use it. Our real policy file calls its section `floors:`.

## 3. Where each number comes from

| Value | Source |
|---|---|
| Tier models, start tier 2, floor tier 3, floor id | `policy/copperline.policy.yaml` v0.1.0 (commit f0e0c1c; the file is now v0.2.0, see §2) |
| Prices 150 / 33 / 30 cents per million input tokens, output ×5, cached input at 10% | `policy/prices.yaml` (Hydrogen, gpt-oss-120b on Groq, Flash Lite); sources in SOURCES.md |
| 15 requests a minute | `quotaValue: "15"` in Google's own 429 answer in P1.3 (runs/smoke/pi/); the AI Studio console shows the same (NOTES.md, 8 Dec) |
| 250,000 tokens a minute | Gemini free tier for Flash Lite, AI Studio console (NOTES.md, 8 Dec) |
| `max_fallbacks: 0`, `retry_copies: 0` | our plugin has no fallback (plugin/src); Pi 1.8.0 does not retry Google's free-tier 429 (KNOWN_GAPS G10) |
| 1 session, 10 calls a minute, prompt 9,707 tokens, 70.83% cached, output 313 tokens, 2,460 ms per call | P1.3, printed by `scripts/session_calls.py runs/smoke/pi` |
| `plan_rpm: 100000` | our plugin counts no requests; the setting's maximum stands for "no budget" |
| Daily budget $60 | our choice: above a normal simulated day ($49.86) and below a day with no cache hits ($110.54); `scripts/world_day_cost.py` |
| Share of floor work 30% | **a guess** (the component's default); not measured yet. It changes only how much is spent |

## 4. The scenarios

Three scenarios, described in [SCENARIOS.md](SCENARIOS.md); sources in [SOURCES.md](SOURCES.md).

| # | What goes wrong | Caused by | Sim Hours fault | Is it true of our real system? |
|---|---|---|---|---|
| S1 | The plugin no longer finds the floor in the policy, so payments/auth work runs on tier 2 | our plugin | `copperline-router` `policy_field_renamed` | **Partly.** A missing or empty `floors:` section loads silently (KNOWN_GAPS G9); a renamed key is rejected |
| S2 | One session's calls double and go over Google's limit of 15 a minute; Pi treats the "quota exceeded … billing" 429 as final and stops | the provider and Pi | `pi-sessions` `traffic_spike`, factor 2 | **Yes, we saw it** in P1.3 (runs/smoke/pi/; KNOWN_GAPS G10) |
| S3 | The provider renames its usage fields; the meter reads cached tokens as 0 and shows about 2.2 times the real spend | the provider | `model-pool` `usage_fields_renamed` | **Documented**, not seen |

Sim Hours faults we do not use, because they are not true of our plugin: `fallback_ignores_floor`
(our plugin has no fallback) and `per_process_budgets` (our plugin has no request budget at all).
