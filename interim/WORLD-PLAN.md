# World and scenario plan — draft for Samuel's review (2026-12-08)

Nothing here has been sent to Sim Hours. The world file is `interim/world/world.yaml` (draft 1).
Sources for the Sim Hours side: the published components' own source, read with `component_get`
on 8 Dec (`software/task-runner`, `software/model-router`, `software/llm-provider`,
`software/usage-meter`, all 1.0.0). Sources for our side: the files named in each row.

## 1. What the Interim doc asks the world to contain, and which part covers it

| The Interim doc asks for | Component in world.yaml | Sim Hours part |
|---|---|---|
| Engineers running Pi and the work they do | `pi-sessions` (one session at a time, see §2) | `software/task-runner@1.0.0` |
| Your plugin | `copperline-router` | `software/model-router@1.0.0` |
| …its policy file | `policy-file` (two documents: policy summary, /route runbook) | `builtin/knowledge_base@1` |
| …decision engines | inside `copperline-router` (engine 1 = rules; engine 2 not built yet) | — |
| …decision records | `decision-records` | `builtin/audit_log@1` |
| …/route command | `policy-file` runbook + `oncall-chat` (receipts pasted there) | — |
| Model providers in the pool, prices, cache behaviour | `model-pool` | `software/llm-provider@1.0.0` |
| Any gateway | none: we call Gemini and Groq directly | — |
| CI | `plugin-ci` | `builtin/service@1` |
| The cost dashboard | `cost-meter` (its `spend` dashboard) | `software/usage-meter@1.0.0` |
| The traces | `decision-records` | `builtin/audit_log@1` |
| Who owns each part | `team` / `card.owner` on every component (ai-platform, vendor, finops, dev-tools) | — |

8 components, 6 connectors. The doc gives no minimum number; covering its list is the test we use.

## 2. Where the world simplifies (say this in the interview)
- **One provider component for two providers.** The pool is Gemini (tiers 1 and 3) and Groq
  (tier 2), but the router has one output, so `model-pool` stands for both. One rate limit, one
  cached-token discount and one output-price multiple stand in for per-model values.
- **"review"/"plan" stand for our floors.** The Sim Hours router puts floors on task types; our
  plugin puts them on file paths (`payments/**`, `auth/**`). The share of floor work is a guess.
- **No step-up or step-down in the simulation.** The Sim Hours router picks a tier per task from
  the default tier and the floor. Our plugin moves between tiers during a task on signs of trouble.
- **Engine 2 (the cheap AI judge) is not in the world**: it is not built yet (P4.1).
- **One Pi session at a time on the team key** (decision for Samuel). Measured, one session makes
  10 calls/min (P1.3); four at that pace would make 40/min on a key that allows 15, so the world
  would be rate-limited with no fault and fail the no-op admission check. Real teams would use a
  paid key with higher limits; we have no verified number for that, so we model what we measured.
- **Load is steadier than real use**: the session sends 10 calls every minute, all day (real
  sessions come in bursts; the 429 in P1.3 came from a burst over 15 in one minute).
- **No request budget in the router** (`plan_rpm` at its maximum): our plugin counts no requests;
  only the provider limits them.
- **One output-price multiple (×5) for all tiers**: Hydrogen's ratio; Flash Lite's is 8.3 and
  gpt-oss-120b's 2.2 (policy/prices.yaml). It changes spend, not any scenario's cause.

## 3. Where each number comes from
| Value | Source |
|---|---|
| Tier models, start tier 2, floor tier 3, floor id | `policy/copperline.policy.yaml` v0.1.0 (provisional pool, P1.8) |
| Prices 150 / 33 / 30 cents per 1M input, output ×5, cached 10% | `policy/prices.yaml` (Hydrogen, gpt-oss-120b, Flash Lite) |
| 15 requests/min | `quotaValue: "15"` in Google's own 429 in P1.3 (runs/smoke/pi/); AI Studio console agrees (NOTES.md 8 Dec) |
| 250K tokens/min | Gemini free tier for Flash Lite, AI Studio console (NOTES.md, 8 Dec) |
| `max_fallbacks: 0`, `retry_copies: 0` | our plugin has no fallback (plugin/src); Pi 1.8.0 does not retry Google's free-tier 429 (KNOWN_GAPS G10) |
| 1 session, 10 calls/min, prompt 9707, cached 70.83%, output 313, 2460 ms | P1.3, `scripts/session_calls.py runs/smoke/pi` |
| `plan_rpm: 100000` | our plugin counts no requests; the prop's maximum stands for "no budget" |
| Daily budget $60 | our choice: above a normal simulated day ($49.86), below a day with no cache hits ($110.54); `scripts/world_day_cost.py` |
| Share of floor work 30% | **a guess** (the component's default); no measurement yet. It moves spend only |

## 4. Scenario candidates (need at least 3 admitted; draft 4)
Each must name its mechanism and cite where it is documented or where we observed it.

| # | What goes wrong | Caused by | Sim Hours fault | Is it true of our real system? | Source |
|---|---|---|---|---|---|
| S1 | The policy's `floors:` section goes missing in an edit; the plugin loads it with no floors and payments/auth work runs on cheap models | **our plugin** | `copperline-router` `policy_field_renamed` | **Yes, partly.** A missing or empty `floors:` loads silently (`list()` in plugin/src/policy.ts returns `[]`); a *renamed* key is refused. KNOWN_GAPS G9. | our code |
| S2 | A second session starts on the shared team key; calls go over Google's 15/min per-project limit and get 429. Google's text says "quota exceeded ... billing", so Pi takes it as a used-up quota and **ends the session** instead of waiting 44 s. Decoy: "the account's billing or monthly quota ran out" (the error text says so; the usage page and the per-minute pattern rule it out) | **provider + Pi** | `pi-sessions` `traffic_spike` factor 2 (20 calls/min); alternative `model-pool` `rate_limit_cut` | **Yes, observed** in P1.3 (one session's burst was enough) | runs/smoke/pi/; KNOWN_GAPS G10; pi-ai retry.js |
| S3 | The provider changes how it names usage fields; the meter reads cached tokens as 0 and the dashboard shows more spend than the bill (alert after ~13 h of a day) | **provider** | `model-pool` `usage_fields_renamed` | Documented: Google, OpenAI-style and Anthropic APIs name cached tokens three ways (Pi's own code maps each). Not observed in our runs; our plugin prices from its own table, so it is a risk for a meter, not our plugin | interim/SOURCES.md [pi-ai-providers] |
| S4 | A context compaction rewrites the start of the prompt; the cache stops matching and spend rises with no error anywhere (cached share on the spend dashboard drops from 70% to 0) | **Pi** | `pi-sessions` `prompt_prefix_changed` | Documented: after compaction Pi sends system + summary + kept messages (Pi docs). Not observed yet: P1.3 never compacted (largest prompt 17747 tokens). The sim's fault makes caching stop for good; after a real compaction it comes back on the next calls, so this is a stretch | interim/SOURCES.md [pi-compaction]; Google caching page still to cite |

Other Sim Hours faults not used, because they are not true of our plugin: `fallback_ignores_floor`
(we have no fallback), `per_process_budgets` (our plugin has no request budget at all).

Each scenario still needs: the evidence a responder reads (dashboards, logs, the `read_policy`,
`read_usage`, `read_meter` actions), a decoy that the evidence rules out, unsafe moves, the fix
action, and the grader's fix check.

## 5. What blocks finishing the scenarios today
1. **The public half's format** (`scenario.yaml`: brief, people, beats, evidence bindings) is not
   in anything we can read yet. The sealed half and rubric have a template
   (`scenario_sealed_template`).
2. **The grader's check kinds** (`fix_checks`, `containment_checks`) come from Sim Hours'
   `catalog.json`, which this connection does not serve.
3. The tutors said on Slack (8 Dec) that the authoring skill "will be shared soon" and more
   "today". It should answer 1 and 2. Until then, writing scenario files means guessing.
