# Research notes — platform, sandboxes, providers (2026-12-07)

Our own research for TRP2 Week 1. Nothing was installed or run on the Windows laptop: Pi and Harbor were **downloaded as packages and read**, not executed.

## How to read these notes
Every fact has a tag saying how we know it:

| Tag | Meaning |
|---|---|
| **CODE** | We read the shipped code or files of the pinned version (Pi 1.8.0 npm packages, Harbor 0.28.0 PyPI wheel). |
| **DOCS** | The project's own docs, shipped inside the pinned package. |
| **PAGE** | A provider's official web page, read 2026-12-07. No page showed a "last updated" date unless noted. |
| **API** | A public registry/API response we fetched ourselves (npm, Harbor Hub). |
| **TO-TEST** | Not yet confirmed; must be checked in our own runs before we rely on it. |

Where two official sources disagree, both are shown.

What we read:
- `@earendil-works/pi-coding-agent@1.8.0`, `@earendil-works/pi-ai@1.8.0`, `@earendil-works/pi-agent-core@1.8.0` — `npm pack`, unpacked. Paths below are inside those packages (`docs/…`, `dist/…`, `examples/…`).
- `harbor==0.28.0` wheel from PyPI (`pip download --no-deps`), unpacked. Paths below are under `harbor/`.
- Harbor Hub manifest for `swe-rebench/swe-rebench-leaderboard` (latest = revision 2).
- Official pages: Daytona, Modal, E2B, Google Gemini API, Groq, OpenRouter, Anthropic, OpenAI (URLs in each section).

---

## 1. Where the benchmark tasks can run (most urgent)

### 1.1 What a SWE-rebench task asks for — API
Harbor Hub manifest, `swe-rebench/swe-rebench-leaderboard`, revision 2 (v1.0.1, published 2026-06-25), 860 tasks, all Python:

| Tasks | CPU | Memory | Disk |
|---|---|---|---|
| 850 | 1 | 8,192 MB | 16,384 MB |
| 10 | 2 | 16,384 MB | 16,384 MB |

The brief says "Docker with at least 4 GB of memory". The tasks themselves ask for **8 GB memory and 16 GB disk**. (Disclose the difference in KNOWN_GAPS.)

### 1.2 Harbor passes those numbers to the sandbox — CODE
- Daytona: `harbor/environments/daytona/environment.py` `_sandbox_resources()` sends the task's cpu, memory (GB) and disk (GB) to Daytona when creating the sandbox.
- Modal: `harbor/environments/modal.py` builds the task image with `Image.from_dockerfile(...)` and sets memory from the task.
- Harbor has `--override-memory-mb` / `--override-storage-mb` flags, but shrinking disk below what the image needs will fail.

### 1.3 Sandbox providers compared — PAGE

| | Daytona | Modal | E2B |
|---|---|---|---|
| Free credit | "$200 in free compute included", "no credit card required" (daytona.io/pricing, page dated Dec 4 2026) | "$30 / month free credits" on Starter (modal.com/pricing) | "One-time $100 in usage credits"; some accounts asked for a $5 card check (e2b.dev/pricing) |
| Max per sandbox | "4 vCPUs, 8GB RAM, and 10GB disk" (daytona.io/docs/en/sandbox-management) | Disk quota "defaults to 512 GiB", max 3.0 TiB; numeric memory maximum **not stated** (modal.com/docs/guide/resources) | Hobby: 8 GiB RAM, **10 GiB disk**; Pro ($150/mo): 20 GiB disk (e2b.dev/pricing) |
| Max run time | not found | `timeout` "up to 24 hours" (modal.com/docs/guide/sandbox) | Hobby "Up to 1 hour per sandbox session" |
| Price | $0.0504/vCPU-h, $0.0162/GiB-h memory | Sandboxes "billed at non-preemptible rates of 3x list price": $0.00003942/core/s, $0.00000667/GiB/s | $0.000014/vCPU-s, $0.0000045/GiB-s |
| Raising limits | Tier 2 = card + $25 top-up (org-wide pool only; per-sandbox cap is separate) | — | Pro plan |

Conflicts noticed: Daytona's limits page shows Tier 1 org memory as both "10GiB" and "20 GiB" in two tables.

**Conclusion.** Daytona's per-sandbox disk cap (10 GB) is below the 16 GB every SWE-rebench task requests, and E2B Hobby has the same 10 GB cap plus a 1-hour limit. **Modal is the only one of the three whose published limits fit** (512 GiB default disk, 24-hour runs). Rough planning figure (not a result): one task sandbox at 1 core + 8 GB on Modal's sandbox rates ≈ $0.142 + 8 × $0.024 ≈ **$0.33 per hour**, so $30/month covers on the order of 90 sandbox-hours. *TO-TEST:* Modal's maximum sandbox memory is not stated; confirm 8 GB works with one real task (P1.2).
Harbor needs `MODAL_TOKEN_ID` and `MODAL_TOKEN_SECRET` for Modal (`harbor/environments/modal.py`) — CODE.

---

## 2. Pi 1.8.0 facts our plugin depends on

### 2.1 Virtual models: one routing decision before every call — DOCS + CODE
- `docs/virtual-models.md`: "`route(request, ctx)` runs before every request made with the virtual model and returns `{ model, thinkingLevel }`."
- `request.reason` is one of `user`, `continuation`, `retry`, `direct` (`direct` = outside the agent loop, e.g. a compaction summary).
- `request.previous` = physical model + level of the latest successful response. Docs: "Returning `previous` for `continuation` and `failed` for `retry` keeps prompt caches and thinking signatures valid. Switching models between turns is allowed but loses the prompt cache."
- Router `state` is stored on the session branch, "survives compaction"; `direct` requests have no state.
- Each assistant message records the **physical** `provider`, `model`, `thinkingLevel`; the selection (the virtual model) is in `model_change` entries.
- If a routed model is too small for the conversation, "Pi compacts before sending the request".
- Agent loop (CODE, `pi-agent-core/dist/agent-loop.js` ~line 128): before **each** request the loop calls `config.prepareRequest(...)` and replaces the model and reasoning level with what it returns. This is the mechanism that lets a mid-run change apply to the next call. *TO-TEST (required by brief req. 9):* show it happening in a real run (P1.4).

### 2.2 Providers and keys — DOCS
`docs/providers.md` lists API-key variables including `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `CEREBRAS_API_KEY`, `MISTRAL_API_KEY`, `NVIDIA_API_KEY`, `DEEPSEEK_API_KEY`, `TYPESAFE_API_KEY` (decision models).
`docs/subscriptions.md`: a ChatGPT plan (Go, Plus, Pro, Business) can be used via "Sign in with ChatGPT"; "Each provider decides which plans include API use … Check the provider's own terms."

### 2.3 Pi's built-in prices — CODE (`pi-ai/dist/providers/data/*.json`)
Pi computes each call's cost from this catalog; Harbor reports that cost (see 3.3). Selected entries ($ per 1M tokens: input / output / cache read):

| Provider / model | Input | Output | Cache read |
|---|---|---|---|
| google / gemini-4-hydrogen | 1.50 | 7.50 | 0.075 |
| google / gemini-4-neon | 3.00 | 15.00 | 0.15 |
| google / gemini-3.8-flash | 0.75 | 3.75 | 0.075 |
| google / gemini-3.5-flash-lite | 0.30 | 2.50 | 0.03 |
| google / gemma-4-31b-it | 0 | 0 | 0 |
| groq / openai/gpt-oss-120b | 0.33 | 0.71 | 0.17 |
| groq / openai/gpt-oss-20b | 0.17 | 0.36 | 0.09 |
| deepseek / deepseek-flash | 0.30 | 1.20 | 0.006 |
| nvidia / (all models) | 0 | 0 | 0 |
| openrouter / `…:free` models | 0 | 0 | 0 |

Consequences:
- **Free models show $0 cost** in Pi and therefore in Harbor. Brief asks for cost "at the prices you paid" — that is $0 for free tiers; to compare configurations meaningfully we also need a **list-price estimate**, clearly labelled, from our own `policy/prices.yaml`.
- **Only Anthropic models declare a cache lifetime** in the catalog (`promptCache {short: 300, long: 3600}`); Google, Groq, OpenRouter, DeepSeek entries have none. Our cost estimator must take cache lifetimes from the providers' pages (section 4), not from Pi.

### 2.4 Effort changes and the cache on Gemini — CODE + PAGE
- Pi sends Gemini's thinking level in the request's `thinkingConfig` (`pi-ai/dist/api/google-shared.js`, `resolveGoogleThinkingLevel`).
- Google's caching page, "What breaks your cache": "Changing thinking_level mid-session | 100% of the prompt prefix".
- So on Gemini 4, **changing effort is as costly as switching model**. *TO-TEST (P1.5):* measure cached tokens before/after an effort change. Candidate for the Ownership finding.

### 2.5 Sub-agent example — CODE + DOCS
- `examples/extensions/subagent/index.ts:389` starts each child as a separate process: `pi --mode json -p --no-session …`.
- `examples/extensions/subagent/README.md:178`: "Child usage is displayed in tool details but is not added to the calling session's usage totals".
- Our `delegate` tool must record child usage itself (and in our traces), or Best's cost is understated.

---

## 3. Harbor 0.28.0 facts our runs depend on — CODE

### 3.1 Pi is installed fresh in every task, at `@latest` unless pinned
`harbor/agents/installed/pi.py` ~264: `version_spec = f"@{install_version}" if install_version else "@latest"`, then `npm install -g --ignore-scripts …`. **Always pass `--ak version=1.8.0`.**

### 3.2 Keys Harbor forwards to Pi
`harbor/agents/agent_auth_resolution.py`: `gemini` ← `GOOGLE_API_KEY` / `GEMINI_API_KEY` / `GOOGLE_GENERATIVE_AI_API_KEY`; `groq` ← `GROQ_API_KEY`; `openrouter` ← `OPENROUTER_API_KEY`; also cerebras, mistral, nvidia, deepseek. Harbor aliases `google` → `gemini` (`_PROVIDER_ALIASES`), while Pi calls the provider `google`. *TO-TEST:* whether `-m gemini/<model>` reaches Pi as a valid provider name (P1.3).

### 3.3 What Harbor counts as usage and cost
`harbor/agents/installed/pi.py` (~672–691): only `compaction`, `branch_summary`, and `message` entries with role `assistant`/`toolResult` are counted. Pi `usage` entries — cache warming and anything an extension records with `pi.appendUsage` — are **not counted**. Harbor's cost is the sum of Pi's own per-call `usage.cost` (Pi's catalog prices, 2.3).
→ Our results script must add plugin-side costs (judge engine calls, sub-tasks) from our traces and Pi's session files; cache warming should be off (or counted) identically in A, B and Best.

### 3.4 Rate limits and failures
`harbor/models/trial/error_policy.py`: `ApiRateLimitError`, `ApiUsageLimitError` etc. are **retried**, graded, but marked **reward not valid**; infrastructure errors (sandbox build, out of memory, setup timeout) are retried and not graded; `AgentTimeoutError` and `ContextWindowExceededError` count as a normal (graded, valid) result. Free tiers will hit rate limits, so every such re-run must be logged (FAILURES.md "infrastructure") and RESULTS must still cover every id.

---

## 4. Model providers — PAGE

### 4.1 Google Gemini API (aistudio.google.com/docs/pricing, /rate-limits, /caching — ai.google.dev redirects there)
- **Free tier exists** for: gemini-4-hydrogen, gemini-3.8-flash, gemini-3.6-flash, gemini-3.5-flash-lite (verbatim "Free of charge"). **No free tier** for gemini-4-neon, gemini-4-carbon, gemini-3.1-pro-preview.
- Paid list prices ($/1M in / out / cached): Hydrogen 1.50 / 7.50 / 0.075; Neon 3.00 / 15.00 / 0.15; Carbon 4.00 / 20.00 / 0.20; 3.8 Flash 0.75 / 3.75 / 0.075 "through December 31, 2026" (doubles from 2027-01-01); 3.5 Flash-Lite 0.30 / 2.50 / 0.03. Matches Pi's catalog (2.3).
- **Free-tier rate limits for these models are not published**: "Limits vary depending on the specific model being used" and "can be viewed in Google AI Studio". RPD resets at midnight Pacific; limits are per project, not per key. *TO-TEST:* read the limits in AI Studio once the key exists (P0.2).
- Free tier: "Content used to improve our products"; paid: not used. (Acceptable for public open-source tasks; note it in README.)
- Implicit caching: "enabled by default on all Gemini 2.5 and newer models"; "Cached input tokens cost 95% less on Gemini 4 models and up to 90% less on Gemini 3 and 2.5"; minimum prefix 4,096 tokens (Gemini 4 and 3); best-effort lifetime "up to 24 hours", can evict earlier; Gemini 4 "recomputes a trailing 2,050-token window at the standard input rate".
- Conflict: caching page says "no storage fees and no cache-write surcharges"; pricing page lists hourly storage prices for 3.8 Flash and 3.5 Flash-Lite (that applies to explicit caches, which we won't use — to confirm).
- Usage fields: `usageMetadata.cachedContentTokenCount` (generateContent).
- Decision model: Gemini Decision 1 free tier RPM 200, TPM 50,000, RPD 10,000 (rate-limits page) — possible engine-2 option.

### 4.2 Groq (groq.com/pricing, console.groq.com/docs/rate-limits, /prompt-caching)
- Price page shows **no per-token prices** (marketing only). Pi's catalog has gpt-oss-120b 0.33 / 0.71, gpt-oss-20b 0.17 / 0.36 (unverified against Groq).
- Prompt caching: "only supported for" openai/gpt-oss-20b, gpt-oss-120b, gpt-oss-safeguard-20b; automatic; "50% discount for cached input tokens"; "expires after 2 hours without use"; "Cached tokens do not count towards your rate limits."
- Rate-limit table we could read is the **Developer** plan (gpt-oss-120b: 30 RPM, 1K RPD, 8K TPM, 200K TPD). **Free-plan numbers not confirmed.** An 8K tokens-per-minute limit would be far too small for 30–60K-token agent prompts. *TO-TEST* in the Groq console.

### 4.3 OpenRouter (openrouter.ai/docs/api_reference/limits, /faq, prompt-caching, usage-accounting)
- `:free` models: 20 requests/min; **50/day** if under 10 credits ever purchased, **1,000/day** with at least 10.
- Credit purchase fee: "5.5% ($0.80 minimum)" by card → $10 of credit costs $10.80. No markup on inference.
- Sticky routing: same upstream provider while its cache is warm; "expire after 60 minutes of inactivity"; keyed by `session_id` / `x-session-id`, else `prompt_cache_key`, else a hash of the first messages; disabled when `provider.order` is set.
- Usage fields: `prompt_tokens_details.cached_tokens`, `cache_write_tokens`, `cost` ("The total amount charged to your account").
- OpenRouter's own caching multipliers (e.g. Gemini reads 0.25x, DeepSeek reads 0.1x) **differ from the providers' own pages** (Gemini 4 = 95% off). Use first-party pages for `prices.yaml`.
- Jev / `typesafe/jev-1.14`: **not found** on the pages read. *TO-TEST* if we want Jev as engine 2.

### 4.4 Anthropic — the brief's "Prompt caching prices A" (platform.claude.com/docs/en/build-with-claude/prompt-caching, /about-claude/pricing)
- Opus 5.5 $4 base, Sonnet 5.5 $2, Haiku 5.5 $0.10 (≤100K-token prompts; $0.50 above). 5-min write 1.25x, 1-hour write 2x; reads 0.05x for Opus/Sonnet 5.5, 0.1x for Haiku 5.5. This matches the brief's worked example (0.05 / 1.25).
- "By default, the cache has a 5-minute lifetime. The cache is refreshed for no additional cost each time the cached content is used." Minimum 512 tokens for these models.
- What invalidates the cache: thinking parameters "always invalidates message blocks"; effort (`output_config.effort`) invalidates message blocks; tool definitions invalidate everything.
- Usage fields: `cache_creation_input_tokens`, `cache_read_input_tokens`.

### 4.5 OpenAI — the brief's "Prompt caching prices B" (developers.openai.com/api/docs/guides/prompt-caching, /pricing)
- GPT-5.6 and later: writes 1.25x (30-minute default) or 2.5x (12-hour); reads 0.1x, or 0.05x for GPT-6.2 Astra, 6.2 Sol, 6.1 Sol, 6.1 Terra. A read "refreshes coverage to at least 30 minutes". Minimum "1,024 visible input tokens".
- Effort: keep top-level `reasoning.effort` unchanged, "as changing that setting can rewrite instructions in the hidden system instructions"; to change effort mid-conversation append `{"type": "configuration_update", "reasoning": {"effort": "high"}}` (GPT-6 and later).
- Usage fields: `usage.input_tokens_details.cached_tokens` (excludes writes), `cache_write_tokens`.

---

## 5. Open routers inside Pi (brief: "If you find anything released since, cite it") — API
npm registry search (6 queries) plus first-publish dates (`npm view <pkg> time.created`), 2026-12-07:
- **No Pi routing package first published on or after 5 Dec 2026 was found.** Several older ones had new releases after 5 Dec (pi-router 0.7.1, @oisin-ee/pi-tiers 0.48.0, pi-weighted-model-router 0.5.20 — all first published months earlier).
- Closest to the brief's cut-off: `pi-task-router` (first published 2026-12-03T21:23Z; per its npm description: per-task model and thinking level via a classifier, a `/route` preview, "subagent-ready") and `@patrick-lindemann/pi-subagent-tiers` (2026-12-04). Both predate the brief's 5 Dec statement; we should read them and list them in README "Prior work".
- Search limits: npm search is ranked and capped; this list is not complete.

---

## 6. What this changes in our plan (for discussion — not applied yet)
1. **Benchmark sandboxes: Modal, not Daytona** (1.3). P0.1 becomes "Modal sign-up → `MODAL_TOKEN_ID`/`MODAL_TOKEN_SECRET` as Codespaces secrets"; Daytona only if its support raises the per-sandbox disk cap.
2. **Model pool candidates using free tiers** (P1.8): Gemini (Hydrogen and Flash/Flash-Lite are free) as one provider, plus a second provider (Groq gpt-oss or OpenRouter). Each needs its real free-tier limits checked in its console before we commit. Price-ratio rule (≥3×) is checked on list prices.
3. **Cost reporting**: free tiers mean "$0 paid"; we also report a labelled list-price estimate from `policy/prices.yaml` (dated, with URLs from section 4).
4. **Results pipeline**: add plugin-side usage that Harbor omits (3.3); count rate-limit re-runs as infrastructure (3.4); read the physical model from Pi's session files.
5. **Harbor runs**: always `--ak version=1.8.0`; test the gemini/google provider name early.
6. **Phase 1 tests now have clear expectations**: next-call model change (2.1), effort change on Gemini busts the cache (2.4).
7. **KNOWN_GAPS**: brief's "4 GB" vs tasks' 8 GB / 16 GB (1.1).

## 7. Still unverified / to do
- Modal maximum sandbox memory (stated nowhere we read); card requirement.
- Free-tier limits: Gemini (AI Studio only), Groq free plan.
- Groq's own per-token prices.
- Whether Jev is available on OpenRouter and at what price.
- Harbor `gemini` vs Pi `google` provider naming.
- Real tokens, calls and minutes per SWE-rebench task (P1.3 measures this).
