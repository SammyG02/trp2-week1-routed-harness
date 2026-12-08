# Sources

For each mechanism used in the world and scenarios: where it is documented, or where we observed it in our own runs.
Cited by alias in the text; full references at the end. Only verified sources are listed.

## Mechanisms
| Mechanism | Documented (alias) or observed (run path) | Used in scenario |
|---|---|---|
| One Pi session on Gemini 3.5 Flash Lite makes about 10 calls/min (22 calls in 2.1 min of agent time); prompt 9707 tokens per call on average, 70.83% of prompt tokens read from cache, 313 output tokens, 2460 ms per call | observed: runs/smoke/pi/ (P1.3, 8 Dec), printed by `scripts/session_calls.py runs/smoke/pi` | world props; S2, S4 |
| Gemini free tier allows 15 requests per minute for gemini-3.5-flash-lite; over it the answer is 429 RESOURCE_EXHAUSTED "You exceeded your current quota ... check your plan and billing details ... Quota exceeded for metric ... limit: 15", retryDelay 44s | observed: the 429 body in runs/smoke/pi/ (session file, last assistant message, `errorMessage`) | S2 |
| Pi 1.8.0 treats an error whose text contains `quota exceeded` or `billing` as not retryable, before it checks for `429`/`rate limit`; such an error ends the session | [pi-retry] (code); observed: runs/smoke/pi/ `pi.txt` ends with `agent_end` `willRetry: false` and no `auto_retry_start` | S2 |
| Pi's agent-level retry is on by default (3 tries, 2 s base backoff) for transient errors | [pi-settings] | S2 (why the stop is a surprise) |
| Pi's compaction replaces older messages with a summary: the next request is system prompt + summary + kept messages, so everything after the system prompt differs from the previous request | [pi-compaction] | S4 |
| Providers name cached prompt tokens differently: Google `cachedContentTokenCount`, OpenAI-style `prompt_tokens_details.cached_tokens`, Anthropic `cache_read_input_tokens` (Pi reads each into one `cacheRead` field) | [pi-ai-providers] (code) | S3 |
| A missing or empty `floors:` section loads silently with no floors; renamed keys are refused | our code: plugin/src/policy.ts `list()` and `checkKeys`; KNOWN_GAPS G9 | S1 |

## References
<!-- Alias: Author/organisation, title, URL, date opened. -->

- [pi-retry] Earendil Works, Pi 1.8.0 (npm `@earendil-works/pi-coding-agent`), installed file `node_modules/@earendil-works/pi-ai/dist/utils/retry.js`: `NON_RETRYABLE_PROVIDER_LIMIT_ERROR_PATTERN` (lines 4–28), `RETRYABLE_PROVIDER_ERROR_PATTERN` (29–), `isRetryableAssistantError` (261). Read 8 Dec 2026 in the dev container.
- [pi-settings] Earendil Works, Pi 1.8.0, `docs/settings.md` lines 131–137 (`retry.*`). Read 8 Dec 2026.
- [pi-compaction] Earendil Works, Pi 1.8.0, `docs/compaction.md`, "How It Works" (lines 43–80). Read 8 Dec 2026.
- [pi-ai-providers] Earendil Works, Pi 1.8.0, pi-ai `dist/api/` files: google-generative-ai.js:174–176 (`cachedContentTokenCount`), openai-completions.js:1128 (`prompt_tokens_details?.cached_tokens`), anthropic-messages.js:604 and 754–755 (`cache_read_input_tokens`). Read 8 Dec 2026.
