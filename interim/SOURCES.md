# Sources

For each mechanism our world and scenarios use: where it is documented, or where we saw it in our
own runs. The text cites sources by a short name in brackets, such as [pi-retry]. The full
references are at the end. Only sources we checked ourselves are listed.

## Mechanisms

| Mechanism | Where it is documented, or where we saw it | Used in |
|---|---|---|
| One Pi session on Gemini 3.5 Flash Lite makes about 10 calls a minute (22 calls in 2.1 minutes of agent time). Per call on average: a prompt of 9,707 tokens, of which 70.83% came from the cache; 313 output tokens; 2,460 ms. | Seen: runs/smoke/pi/ (run P1.3, 8 Dec). Printed by `scripts/session_calls.py runs/smoke/pi`. | world numbers; S2, S4 |
| Gemini's free tier allows 15 requests a minute for gemini-3.5-flash-lite. Over that, the answer is a 429 error: "You exceeded your current quota ... check your plan and billing details ... Quota exceeded for metric ... limit: 15", with "retry in 44s". | Seen: the 429 answer in runs/smoke/pi/ (session file, last assistant message, `errorMessage`). | S2 |
| Pi 1.8.0 does not retry an error whose text contains `quota exceeded` or `billing`. It checks for those words before it checks for `429` or `rate limit`, so such an error ends the session. | [pi-retry] (Pi's code). Seen: runs/smoke/pi/ `pi.txt` ends with `agent_end` and `willRetry: false`, with no retry. | S2 |
| Pi retries short-lived errors by default (3 tries, waiting 2 seconds and longer between them). | [pi-settings] | S2 (why stopping is a surprise) |
| Our request pacer keeps a session at 12 requests or fewer in any minute. The same task ran with no 429. | Seen: runs/smoke/pi-paced/. Printed by `scripts/session_calls.py runs/smoke/pi-paced`. | S2 (the fix) |
| Pi's compaction replaces older messages with a summary. The next request is the system prompt, then the summary, then the messages kept, so everything after the system prompt is different from the request before. | [pi-compaction] | S4 |
| Providers name cached prompt tokens differently: Google `cachedContentTokenCount`, OpenAI-style `prompt_tokens_details.cached_tokens`, Anthropic `cache_read_input_tokens`. Pi reads each one into a single `cacheRead` field. | [pi-ai-providers] (Pi's code) | S3 |
| If our policy file's `floors:` section is missing or empty, it loads with no floors and no warning. A renamed key is rejected. | Our code: plugin/src/policy.ts, `list()` and `checkKeys`; KNOWN_GAPS G9. | S1 |

## References

- [pi-retry] Earendil Works, Pi 1.8.0 (npm `@earendil-works/pi-coding-agent`), installed file
  `node_modules/@earendil-works/pi-ai/dist/utils/retry.js`: `NON_RETRYABLE_PROVIDER_LIMIT_ERROR_PATTERN`
  (lines 4–28), `RETRYABLE_PROVIDER_ERROR_PATTERN` (line 29 on), `isRetryableAssistantError`
  (line 261). Read 8 Dec 2026 in the dev container.
- [pi-settings] Earendil Works, Pi 1.8.0, `docs/settings.md`, lines 131–137 (`retry.*`). Read 8
  Dec 2026.
- [pi-compaction] Earendil Works, Pi 1.8.0, `docs/compaction.md`, section "How It Works" (lines
  43–80). Read 8 Dec 2026.
- [pi-ai-providers] Earendil Works, Pi 1.8.0, pi-ai `dist/api/` files:
  google-generative-ai.js lines 174–176 (`cachedContentTokenCount`), openai-completions.js line 1128
  (`prompt_tokens_details?.cached_tokens`), anthropic-messages.js lines 604 and 754–755
  (`cache_read_input_tokens`). Read 8 Dec 2026.
