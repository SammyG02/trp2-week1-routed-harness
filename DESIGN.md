# Design: the Copperline router for Pi

Pinned platform: **Pi 1.8.0** (`@earendil-works/pi-coding-agent`), **Harbor 0.28.0**, Harbor's Pi agent
subclassed as `harbor_ext.bundled_pi:BundledPi` (A, B) and `harbor_ext.routed_pi:RoutedPi` (Best). Policy
v0.8.0 ([POLICY.md](POLICY.md)). Code: [`plugin/src/`](plugin/src/).

## 1. How a decision is made

Pi asks the virtual model `copperline/auto` which real model to use before **every** model call
(`pi.registerVirtualModel`, `route()` in `index.ts`). For each call:

1. `features.ts` reads the messages Pi is about to send: call number, run signals (`signals.ts`), paths the
   session named, prefix size and new tokens, seconds since the last call, whether Pi compacted.
2. The **engine** gives advice: `{tier, confidence, reason}`. Advice only.
3. `policy.ts` `decide()` (pure: no clock, no Pi) applies the rules in the order of POLICY.md and returns the
   tier, the rule ids that fired, the stay/switch estimate and the router's state. **Floors are applied last**,
   after the engine, the step rules and the cost ceiling, so nothing goes below a floor.
4. The decision is written to the trace (one JSONL line) and the chosen model and effort go back to Pi.

Requests outside the task's work (`reason: "direct"`, e.g. a compaction summary) stay on the model in use;
Pi's retries of a failed call stay on the failed model (its cache); `/route off` keeps the model in use.

## 2. Two engines, one interface

`Engine.advise(features, ctx?) → {tier, confidence, reason, usage?, detail?}` (`types.ts`).

| Engine | Uses | Sees |
|---|---|---|
| `rules` (`engines/rules.ts`) | no AI model | run signals and call number |
| `jev` (`engines/jev.ts`) | TypeSafe's Jev 1.14 through OpenRouter, via Pi's `ctx.modelRegistry.classify` (~$0.00003 a call) | the latest tool calls, their results (clipped), the calls before, the agent's last note, the signals |

Jev is asked *which kind of step comes next* (explore / change / verify / finish); `change` maps to the top
tier, the rest to tier 1, and the confidence is the summed probability. **Neither engine reads the task
text**, so a sentence planted in a ticket does not reach them. The policy names the engine; `COPPERLINE_ENGINE`
or `/route engine <name>` swaps it with no policy change. Engine usage is added to Pi with `pi.appendUsage`.

## 3. Two levels of routing

| Level | When | Context the model receives | What it costs |
|---|---|---|---|
| 1: between calls | every call of the session | Pi's whole context, unchanged (the plugin never rewrites a request) | the next call on the new model reads no cache, unless that model answered earlier in the session and its cache is still warm (then it reads its own last prompt: section 4) |
| 2: sub-tasks (`delegate` tool, `delegate.ts`) | when the agent calls `delegate` | only the spec the agent wrote, a 3-line header, the files it names, and the repository on disk; a fresh `pi --no-session --no-extensions` with read-only tools for search/review | the child's calls (reported with `appendUsage`, traced, in the receipt) plus the parent's call that writes the spec; no warm cache is lost, the child starts empty |

The tier of a sub-task comes from `delegate.tiers` by kind (search 1, review 2, edit 1), raised by any floor the
spec's paths touch. The child process runner is adapted from Pi's MIT example `examples/extensions/subagent`.
The agent never chose `delegate` in a Harbor run; it is shown working in `experiments/delegate-smoke/` (KNOWN_GAPS G22).

## 4. The switch-cost model (`cost.ts`)

Before every switch the router prices the next call both ways, at list prices from `policy/prices.yaml`:

```
prompt   = prefix + new        prefix = tokens of the previous request (input + cache reads + cache writes, as Pi reports)
                               new    = previous answer's output + text added since, at 4 characters a token
cached   = prefix if the model is unchanged and the cache is warm; on a switch BACK to a model that answered
           earlier (since the last compaction, within its cache lifetime), that model's last prompt; else 0
           warm = not the first call, no compaction since, prefix ≥ the model's minimum cacheable size,
                  seconds since the last call ≤ the cache lifetime
cost     = (cached − tail)·cache_read + tail·input + (prompt − cached)·input·write_multiplier + out·output
           tail = tokens at the end always billed at the input price (2,050 on Gemini 4)
           out  = the session's average output per call
```

It also prices the steady state (each later call warm, on either model) and the **payback**: how many later
calls repay the switch's extra cost. Example from `runs/smoke/routed-2/` (22,403-token prompt): the first
Hydrogen call after a switch cost $0.034; the next ones, ~90% from cache, $0.006–0.007. A step **down** only
happens if it pays back within 5 calls. **Every** decision after the first records staying priced against each
other tier (`estimates`: `stayUsd`, `switchUsd`, payback), whether or not a switch was weighed, and the next
decision records the usage the provider reported for that call (`previousCallUsage`), so estimates can be checked
against bills.
Checked on 255 recorded tuning calls (`experiments/estimate-check/`): first calls after a switch cost 0.91x
the estimate (median; 0.60x before switch-back pricing), calls that stay 1.05x, totals within 9%. On the held-out
Best runs (`experiments/estimate-check-heldout/`, 178 calls): switches 0.80x (9), stays 1.02x, total within 11%. The estimator
uses list prices; OpenRouter bills DeepSeek at the serving host's price (0.89x–2.10x list,
`experiments/openrouter-hosts/`).

**When a step-up pays.** Step-ups are not gated by price (only the floors and the cost ceiling limit them): a
trouble signal says the cheap tier is failing, and a call's price says nothing about that. They are priced and
recorded all the same. In the 6 held-out step-ups (`traces/`, decisions with an `UP-` rule and a tier change) the first
Hydrogen call was estimated at $0.015–0.089 against $0.0002–0.0008 for staying, 21–196x. Over a whole task, Best
cost $0.08–0.52 more than B on the 4 tasks where it stepped up (RESULTS.md, "Task by task"). If a passed task is worth
what A paid per pass ($1.12), a step-up pays only if it raises the chance of passing by about 7–46 percentage points.
Nothing in our runs shows it did: Best passed 1 of those 4 tasks (CLAIMS.md H5), on one run each.

## 5. What a switch loses

Each switch decision records it in the trace (`switchLoses`): the warm cached tokens the old model had, why the
cache was cold anyway if it was, and how many thinking blocks of other models Pi will not send.

- **The cache.** A model cannot read another model's cache: the next call pays full input price (section 4).
  Observed: `experiments/midrun/route-1/` (Hydrogen read 0 cached tokens after the switch).
- **The previous model's reasoning.** Pi drops thinking blocks from another model and strips its signatures
  (pi-ai `dist/api/transform-messages.js`, `transformMessages`). The new model sees tool calls, results and
  visible text only.
- **Provider formats.** Google's own API rejects another model's replayed tool calls without a
  `thought_signature` (400), so a step down into it ended a session (`runs/tuning/p0.3.0/`). Since v0.4.0 every
  tier goes through one API (OpenRouter), where switches both ways work (`experiments/midrun/route-2-step-down/`).
- **Effort.** Changing effort on a Gemini 4 model loses the cache (`effort_change_resets_cache` in prices.yaml).

## 6. Compaction

Pi compacts when the context passes the model's window minus 16,384 tokens (Pi `docs/compaction.md`; both pool
models have 1M-token windows) and keeps the last 20,000 tokens. The router treats a compaction as a **cache
reset**: when a `compactionSummary` follows the last answer, the prefix is 0 and the whole context counts as new,
so the next call is priced cold. The summary call itself stays on the model in use (`DIRECT-KEEP-MODEL`).
**Where this stops holding:** Pi 1.8.0 routes a call *before* it decides to compact, then sends that call with the
compacted context. So the first call after an automatic compaction is priced on the old, warm context; the next
decision records `compactedBeforeLastCall` (`experiments/compaction/`: priced $0.00042, really $0.00147, 0 of 9,410
tokens cached). The summary is recognised as Pi sends it to the router: a user message with Pi's summary prefix.
Floors and money spent live in the router's state (stored by Pi on the session branch), so they survive
compaction removing the messages that set them.

## 7. Does a model change take effect at the next call?

Yes. Tested on Pi 1.8.0 in a container: `experiments/midrun/route-1/` — the call after the `auth/` read was
routed to tier 3 (policy v0.2.0, which had three tiers) and Pi's session file shows that call answered by that model; every router decision matches
the model Pi recorded. `scripts/check_routing_matches.py` repeats the check over every committed trace: on
11 Dec, 30 traces and 750 routed requests (the 5 held-out Best runs, retries and the forced compactions included),
0 mismatches between the model routed and the model that answered.
