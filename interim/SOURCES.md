# Sources

For each mechanism our world and scenarios use: where it is documented, or where we saw it in our
own runs. The text cites sources by a short name in brackets, such as [pi-retry]. The full
references are at the end. Only sources we checked ourselves are listed.

## Mechanisms

| Mechanism | Where it is documented, or where we saw it | Used in |
|---|---|---|
| One Pi session on Gemini 3.5 Flash Lite makes about 10 calls a minute (22 calls in 2.1 minutes of agent time). Per call on average: a prompt of 9,707 tokens, of which 70.83% came from the cache; 313 output tokens; 2,460 ms. | Seen: runs/smoke/pi/ (run P1.3, 8 Dec). Printed by `scripts/session_calls.py runs/smoke/pi`. | world numbers; S2; PREDICTIONS S3 |
| Gemini's free tier allows 15 requests a minute for gemini-3.5-flash-lite. Over that, the answer is a 429 error: "You exceeded your current quota ... check your plan and billing details ... Quota exceeded for metric ... limit: 15", with "retry in 44s". | Seen: the 429 answer in runs/smoke/pi/ (session file, last assistant message, `errorMessage`). | S2 |
| Pi 1.8.0 does not retry an error whose text contains `quota exceeded` or `billing`. It checks for those words before it checks for `429` or `rate limit`, so such an error ends the session. | [pi-retry] (Pi's code). Seen: runs/smoke/pi/ `pi.txt`: the last `agent_end` carries `willRetry: false`, then `agent_settled`; no `auto_retry_start` anywhere. | S2 |
| Pi retries short-lived errors by default (3 tries, waiting 2 seconds and longer between them). | [pi-settings] | S2 (why stopping is a surprise) |
| Our request pacer keeps a session at 12 requests or fewer in any minute. The same task ran with no 429. | Seen: runs/smoke/pi-paced/. Printed by `scripts/session_calls.py runs/smoke/pi-paced`. | S2 (the fix) |
| Providers name cached prompt tokens differently: Google `cachedContentTokenCount`, OpenAI-style `prompt_tokens_details.cached_tokens`, Anthropic `cache_read_input_tokens`. Pi reads each one into a single `cacheRead` field. | [pi-ai-providers] (Pi's code) | S3 |
| If our policy file's `floors:` section is missing or empty, it loads with no floors and no warning. A renamed key is rejected. | Our code: plugin/src/policy.ts, `list()` and `checkKeys`; KNOWN_GAPS G9. | S1 |
| Gemini list prices per 1M tokens (input / output / cached input): Gemini 4 Hydrogen $1.50 / $7.50 / $0.075; Gemini 3.5 Flash Lite $0.30 / $2.50 / $0.03. The world uses 150 and 30 cents, output ×5 (Hydrogen's 7.50 / 1.50) and cached input at 10% (Flash Lite's 0.03 / 0.30). | [google-pricing] | world prices; S1, S3 |
| gpt-oss-120b on OpenRouter: $0.09 input, $0.36 output per 1M tokens, no cached-input price listed. The world uses 9 cents (since 1.1.0; 1.0.0 used Groq's 33 cents from Pi's price table). Pi's own table lists a different OpenRouter price (0.03 / 0.187), so Pi's reported cost can differ from the bill. | [openrouter-models], [pi-prices] | world prices |
| Gemini caches prompt prefixes by itself ("implicit caching", on by default). Cached input costs 95% less on Gemini 4 and up to 90% less on Gemini 3; the shortest prefix cached is 4,096 tokens; there is no cache-write surcharge. | [google-caching] | world cache behaviour; S3 |
| One Pi session on its own can go over Google's 15-a-minute limit: its busiest minute had 16 requests. A second session, or one engineer running Pi in a loop on the same shared key, doubles the rate. | Seen: runs/smoke/pi/ (`scripts/session_calls.py runs/smoke/pi`: "busiest 60 s window of request sends: 16 requests"). The loop on a shared key is our story built on that; we did not see two sessions share a key. | S2 (root cause) |
| A provider makes a new API version the default for an account, and that version names the cached-token field differently. | **Our assumption, not documented or seen.** What is documented: providers name the field differently from each other, and Pi reads only the names it knows ([pi-ai-providers]). | S3 (root cause) |
| Our /route receipt names the rule ids behind each decision, so a receipt for floor work with no floor rule is visible to a reviewer. | Our code: plugin/src/receipt.ts (`explainDecision`), plugin/src/index.ts (`/route`); the decision trace records `rulesFired`. | S1 (what people see) |
| The call chain in all three scenarios: Pi's model calls wait in a queue, a sender sends them, and a fault rejects every 2nd, 3rd or 4th call; the oracle rolls the sender back and resends the dead calls. | **Our invention, added so Admission has a symptom to check; our real system has no such queue or check.** Built from Sim Hours' built-in units `builtin/queue@1`, `builtin/worker@1`, `builtin/external_api@1` and their actions `worker.rollback`, `store.redrive` ([simhours-units]). Only S2's version (the 429 "quota exceeded" text) matches something we saw. | S1, S2, S3 (admission) |
| Gemini 3.5 Flash Lite's free tier: 15 requests and 250,000 tokens a minute, 500 requests a day. Google does not publish these; it says they "can be viewed in Google AI Studio". | Seen: the AI Studio console, 8 Dec (NOTES.md, P0.2); the 15 also appears in Google's own 429 answer in runs/smoke/pi/. | world limits; S2 |

## Which simulated fault stands in for each mechanism

Sim Hours can only plant faults its components declare, so each scenario's real mechanism is played by
one of them.

| Scenario | Real mechanism (rows above) | Sim Hours fault | Where the simulation differs |
|---|---|---|---|
| S1 | Our policy file loads with no floors if `floors:` is missing (KNOWN_GAPS G9) | `policy_field_renamed` on `copperline-router` | In the simulation the floor's field is *renamed*; our loader would reject a renamed key, so in our code only a *missing* section causes this. The simulated router floors kinds of task (review, plan); ours floors file paths. |
| S2 | Google's per-minute 429 and Pi not retrying it | `traffic_spike` (factor 2) on `pi-sessions`, plus `poison-message` on `call-sender` (every 4th call gets the 429 text) | The load is steady; in our run one short burst was enough. Pi stopping is not simulated: the simulated sessions just do not retry. |
| S3 | A cached-token field the reader does not know | `usage_fields_renamed` on `model-pool` | The trigger (a new default API version) is our assumption; the sender's stand-in fault drops records instead of mispricing them. |

All three also carry the stand-in `poison-message` fault on `call-sender` (row above).

## References

- [pi-retry] Earendil Works, Pi 1.8.0 (npm `@earendil-works/pi-coding-agent`), installed file
  `node_modules/@earendil-works/pi-ai/dist/utils/retry.js`: `NON_RETRYABLE_PROVIDER_LIMIT_ERROR_PATTERN`
  (lines 4–28), `RETRYABLE_PROVIDER_ERROR_PATTERN` (line 29 on), `isRetryableAssistantError`
  (line 261). Read 8 Dec 2026 in the dev container.
- [pi-settings] Earendil Works, Pi 1.8.0, `docs/settings.md`, lines 131–137 (`retry.*`). Read 8
  Dec 2026.
- [pi-ai-providers] Earendil Works, Pi 1.8.0, pi-ai `dist/api/` files:
  google-generative-ai.js lines 174–176 (`cachedContentTokenCount`), openai-completions.js line 1128
  (`prompt_tokens_details?.cached_tokens`), anthropic-messages.js lines 604 and 754–755
  (`cache_read_input_tokens`). Read 8 Dec 2026.
- [google-pricing] Google, Gemini API pricing, aistudio.google.com/docs/pricing (ai.google.dev
  redirects there). Read 7 Dec 2026 (research/2026-12-07-platform-and-providers.md §4.1).
- [google-caching] Google, Gemini API context caching, aistudio.google.com/docs/caching. Read 7 Dec
  2026 (same note, §4.1).
- [openrouter-models] OpenRouter, model list API, openrouter.ai/api/v1/models, entry
  `openai/gpt-oss-120b`. Read 8 Dec 2026, 18:34 UTC (recorded in policy/prices.yaml).
- [simhours-units] Sim Hours (simhours.10academy.org), the authoring tools' list of built-in unit kinds
  (`unit_kinds`) and their actions. Read 9 Dec 2026 through Sim Hours' MCP tools.
- [pi-prices] Earendil Works, Pi 1.8.0, pi-ai's price table (`dist/providers/data/*.json`), entry
  `groq / openai/gpt-oss-120b`. Read 7 Dec 2026 (same note, §2.3). Groq's own page,
  groq.com/pricing, shows no per-token prices (same note, §4.2).
