# Compaction as a cache reset (10 Dec)

**Question.** Does the router treat a compaction as a cache reset, in a real Pi 1.8.0 run? Held-out tasks never
compact (both models have 1,048,576-token windows; our prompts stay under ~50k tokens), so compaction is forced
here: Best on `gidgethub__gidgethub-225` with Pi's `compaction.reserveTokens` = 1,030,000 and `keepRecentTokens`
= 6,000, so Pi compacts once the context passes ~18,500 tokens. Only this experiment sets them
(`--ak compaction_reserve_tokens`, `harbor_ext/bundled_pi.py`); A, B and Best use Pi's defaults.

| Run | Plugin | Compactions | What the trace shows |
|---|---|---|---|
| `run/` | 0.3.0, first version | 2 | `compacted: false` after both. The call after the first read 0 of 9,410 prompt tokens from cache ($0.00147 at list) but was priced warm ($0.00042). Cause 1: the plugin looked for the summary only after the last answer; Pi puts it first and keeps recent answers after it. |
| `run-2-402/` | | 0 | Ended on the first Hydrogen call: OpenRouter 402, the key's $5 daily limit could not cover Pi's ~932k max output (KNOWN_GAPS G17, FAILURES I3). Fixed by capping output at 65,536 tokens in every configuration. |
| `run-3-missed/`, `run-4-missed/` | timestamp fix | 2, 1 | Still `compacted: false`. Cause 2: Pi hands the router `convertToLlm(messages)`, where the summary is a user message starting "The conversation history before this point was compacted…", not a `compactionSummary` message. |
| `run-5/` | + both forms, + `messages`/`summaries` in the trace | 1 | The summary is seen (position 1) but the call right after it was routed at 16:08:14.754, before the summary (16:08:20.788). Cause 3: **Pi routes a call before it decides to compact**, then sends it with the compacted context. |
| `run-6-final/` | 0.3.0 as frozen | 1 | Trace line 17: `compactedBeforeLastCall: true`; the call before it read 0 of 8,561 tokens from cache, $0.0132 against $0.0073 estimated (1.82x). `scripts/check_estimates.py` lists it apart. Task passed. |

**What the router does now.** A summary newer than the last answer → the next call is priced cold (`compacted`;
happens when Pi compacts before routing, e.g. a manual `/compact` or a new prompt). A summary between the last two
answers → the last call ran cold although it was priced warm (`compactedBeforeLastCall`). Pi's order (route, then
compact) means the router cannot price that one call right without predicting Pi's compaction; DESIGN.md §6.

Evidence was rebuilt offline with Pi's own `buildSessionContext` and `convertToLlm` on the session files to confirm
causes 2 and 3 before each rerun. Cost of the six runs: about $0.35.
