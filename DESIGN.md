# Design: the Copperline router for Pi

Pinned platform: **Pi 1.8.0** (`@earendil-works/pi-coding-agent`), **Harbor 0.28.0**, Harbor's Pi agent
subclassed as `harbor_ext.bundled_pi:BundledPi` (A, B) and `harbor_ext.routed_pi:RoutedPi` (Best). Policy
v0.8.0 ([POLICY.md](POLICY.md)). Code: [`plugin/src/`](plugin/src/).

## 1. How a decision is made

Before **every** model call Pi asks the virtual model `copperline/auto` which real model to use (`route()` in
`index.ts`). `features.ts` reads what Pi is about to send (call number, run signals from `signals.ts`, paths named,
prefix and new tokens, time since the last call, compaction); the **engine** advises `{tier, confidence, reason}`;
`policy.ts` `decide()` (pure: no clock, no Pi) applies the rules in POLICY.md's order and returns the tier, the rules
fired, the stay/switch estimates and the new state. **Floors are applied last**, after the engine, the step rules and
the cost ceiling. The decision goes to the trace (one JSONL line) and the model and effort back to Pi. Calls outside
the task's work (a compaction summary) and Pi's retries stay on the model in use; so does everything after `/route off`.

## 2. Two engines, one interface

`Engine.advise(features, ctx?) → {tier, confidence, reason, usage?}` (`types.ts`). `rules` (`engines/rules.ts`)
uses no AI model and sees the run signals and call number. `jev` (`engines/jev.ts`) asks TypeSafe's Jev 1.14
(through Pi's `classify`, ~$0.00003 a call) which kind of step comes next, from the latest tool calls, results and
the agent's last note; `change` maps to the top tier. **Neither reads the task text**, so a sentence planted in a
ticket does not reach them. The policy names the engine; `COPPERLINE_ENGINE` or `/route engine <name>` swaps it
with no policy change. In the held-out runs the `rules` engine changed no decision (KNOWN_GAPS G30).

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

It also prices the steady state (each later call warm) and the **payback**: how many later calls repay the
switch's extra cost (`runs/smoke/routed-2/`: the first Hydrogen call after a switch $0.034, the next ones, ~90% from
cache, $0.006–0.007). Every decision records staying priced against each other tier (`estimates`), and the next
decision records the usage the provider reported (`previousCallUsage`), so estimates can be checked against bills:
switches 0.91x the estimate and stays 1.05x (median, 255 tuning calls, `experiments/estimate-check/`); 0.80x and
1.02x on the held-out Best runs (178 calls, `experiments/estimate-check-heldout/`), at list prices. OpenRouter bills
DeepSeek at the serving host's price (0.89x–2.10x list, `experiments/openrouter-hosts/`; G16).

**When a switch pays.** A step **down** happens only if it pays back within 5 calls. With tiers about 12x apart that
test never bound: all 3 held-out step-downs and all 5 blocked ones had a payback of 0 calls, so the calm-steps count
did all the blocking (the `:BLOCKED` label does not say which). Step-**ups** are not gated by price, since a trouble
signal says the cheap tier is failing; they are priced all the same. In the 6 held-out step-ups the first Hydrogen
call was estimated at 21–196x the cost of staying ($0.015–0.089 against $0.0002–0.0008), and Best cost $0.08–0.52
more than B on the 4 tasks where it stepped up (RESULTS.md). Valuing a pass at A's cost per pass ($1.12), a step-up
pays only if it raises the chance of passing by about 7–46 points. Nothing shows it did: Best passed 1 of those 4
tasks (CLAIMS.md H5).

## 5. What a switch loses

Each switch records it in the trace (`switchLoses`): the old model's warm cached tokens and the thinking blocks Pi
will not send.
- **The cache.** A model cannot read another's cache, so the next call pays full input price, unless the new model
  answered earlier and its own cache is still warm (section 4). Seen in `experiments/midrun/route-1/`.
- **The previous model's reasoning.** Pi drops other models' thinking blocks and signatures (pi-ai
  `transform-messages.js`); the new model sees tool calls, results and visible text only.
- **Provider formats.** Google's own API rejects replayed tool calls without a `thought_signature` (400), which
  ended a session after a step down (`runs/tuning/p0.3.0/`). Since v0.4.0 every tier goes through OpenRouter, where
  switches both ways work (`experiments/midrun/route-2-step-down/`).
- **Effort.** Changing effort on a Gemini 4 model also loses its cache (`effort_change_resets_cache`, prices.yaml).

## 6. Compaction

Pi compacts near the model's window (1M tokens for both models) and keeps the last 20,000 tokens. The router treats a
compaction as a **cache reset**: the prefix is 0 and the next call is priced cold; the summary call stays on the
model in use. **Where this stops holding:** Pi 1.8.0 routes a call *before* it decides to compact, so the first call
after an automatic compaction is priced warm and runs cold; the next decision records `compactedBeforeLastCall`
(`experiments/compaction/`: priced $0.00042, really $0.00147). No held-out run compacted. Floors and money spent live
in the router's state, so they survive compaction.

## 7. Does a model change take effect at the next call?

Yes. `experiments/midrun/route-1/` (Pi 1.8.0 in a container): the call after the `auth/` read was routed to the
floor tier and Pi's session file shows it answered by that model. `scripts/check_routing_matches.py` repeats the
check over every committed trace: 750 routed requests in 30 traces (188 in the held-out Best runs), 0 mismatches.
