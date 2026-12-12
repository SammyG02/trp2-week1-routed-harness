# Copperline routing policy, version 0.8.0

The router picks which AI model answers each step of a coding task. **This page says how it decides.**
The rules live in one file, [`policy/copperline.policy.yaml`](policy/copperline.policy.yaml), and this page
describes that file. The two always carry the same version number. Every decision the router makes
records the names of the rules behind it, written here in `CAPITALS`.

## The models it may use

| Tier | Model | Maker | Thinking effort | Price per million tokens (new input / output / input the provider already has cached) |
|---|---|---|---|---|
| 1 (cheap) | DeepSeek V4.1 Flash | DeepSeek | low | $0.12 / $0.48 / $0.0024 |
| 2 (strong) | Gemini 4 Hydrogen | Google | medium | $1.50 / $7.50 / $0.075 |

Both go through OpenRouter. Prices were checked on OpenRouter on 9 Dec 2026; [`policy/prices.yaml`](policy/prices.yaml)
lists each price with its source and date. Tier 2 costs about 12 to 16 times as much as tier 1. "Thinking effort" is how much the model reasons before it
answers; each tier always runs at its own effort, so the router changes effort only together with the model.
(Pinned to DeepSeek without this policy, Pi runs it at high effort: KNOWN_GAPS G21.)

## Why switching models is not free

An agent sends the whole conversation again on every step. A provider keeps the start of it "cached" for a
few minutes and charges a small fraction for that part. A different model cannot use another model's cache,
so the first step after a switch pays full price for the whole conversation. **The router prices every
switch before making it**: what the next step costs if it stays, what it costs if it switches, and how many
steps it takes for the switch to pay for itself.

## The rules, in the order they are applied

1. **Start** (`START-TIER`). A task starts on tier 1.
   *Why start cheap and step up, not start strong and step down:* cost. The strong model spent about $0.03 on
   its first 6 steps alone in each trial run, more than the cheap model's whole run ($0.011 to $0.027). The cheap
   model's 5 trial passes are weaker evidence than they looked: in 4 of them it had downloaded the project's own
   code from the internet first (KNOWN_GAPS G28). Starting on tier 2 would pay for those steps on every task, because coming
   down takes 6 calm steps (rule 4). Trouble shows at the step it happens, so stepping up is quick; that a
   task is easy only shows after several calm steps. Starting on tier 2 was never tried (KNOWN_GAPS G19).
2. **Advice** (`ENGINE-ADVICE`). An "engine" may suggest a tier. Its suggestion counts only if it is at
   least 60% sure; otherwise it is ignored and recorded (`ENGINE-LOW-CONFIDENCE-IGNORED`). Advice to go
   down only goes through rule 4. The engine is advice only: the rules decide.
3. **Step up when there is trouble.** Any of these moves the next step up one tier. Only new trouble
   counts, so the same failures raise the tier once.

   | Rule | Fires when | Why |
   |---|---|---|
   | `UP-FAILED-COMMANDS` | 2 shell commands really failed in the last 8 steps (a search finding nothing is not a failure) | The model is stuck |
   | `UP-FAILING-TESTS` | 2 test runs reported failures in the last 8 steps | The fix is harder than it looked |
   | `UP-SAME-FILE-EDITS` | the same file was edited 3 times in the last 8 steps | Going in circles |
   | `UP-NO-PROGRESS` | after the first sign of progress (a file changed or a test run that passed), 6 steps in a row changed no file and passed no test (reading and exploring before that first sign does not count). A passing test run on unchanged code counts as that first sign (KNOWN_GAPS G26) | Not getting anywhere |

4. **Step down when calm, and only if it saves money** (`DOWN-CALM-AND-PAYS`). After 6 calm steps in a row (a calm step is one where
   no step-up rule fired and the model did not change; failures already counted by an earlier step-up do not
   make a step un-calm), the router may go down one tier, but only if the switch pays for itself within 5 steps. If a step down is
   asked for (by the engine) but the session is not calm long enough or the switch does not pay, it stays and
   records `DOWN-CALM-AND-PAYS:BLOCKED`. With our two tiers a step down always pays at once, so in our runs every
   block came from the calm count (DESIGN.md §4).
5. **Don't switch back and forth** (`HOLD-MIN-GAP`). At least 3 steps between two switches, because each
   switch throws the cache away.
6. **Budget** (`COST-CEILING`). Once a task has spent $0.50 at list prices, the router stops stepping up.
   What a task spends includes its helper agents (sub-tasks, below) and the engine's questions.
7. **Sensitive code, applied last** (`FLOOR-PAYMENTS-AUTH`). Once the task touches a file or folder under
   `payments/` or `auth/` (reads, edits, lists, searches or names it in a command), every later step runs on
   tier 2. Nothing can go below this: not the engine, not the budget, not anything written in the task.
   *Why:* mistakes in payments or login code are the most expensive mistakes Copperline can make.

**Target time per model call: 60 seconds.** Measured and reported, never used to pick a model: every decision
records whether the previous call took longer, and the receipt shows the median call time and how many calls
went over. We have no measurement that says which model to choose for speed, so speed does not move the tier.

**A policy file must name at least one sensitive-code floor.** A file without one is refused and Pi stops at
start-up, so the floor can never disappear silently.

## Sub-tasks (`DELEGATE-BY-KIND`)

The agent may hand a self-contained piece of work to a fresh helper agent, with a written description of
the job instead of the whole conversation. A helper starts with nothing cached, so using a cheaper model for
it costs nothing extra.

| Kind of sub-task | Tier | The helper may |
|---|---|---|
| search across files | 1 | read only |
| review a change | 2 | read only |
| a small, exactly described edit | 1 | read and change files |

At most 4 sub-tasks per task, 10 minutes each. The sensitive-code rule applies to any file the description
names.

## The two engines

- **rules**: no AI model. Looks at the step count and the signs of trouble above, never at the task text.
  *This is the default.*
- **jev**: asks a small decision model (TypeSafe's Jev, about $0.00003 a question) what kind of step comes
  next (look around, change code, check the change, finish). It is never shown the task text, so a sentence
  planted in a ticket cannot steer it.

Changing the engine changes no rule on this page.

## See what it did, or turn it off

- `/route` explains the last few decisions in plain words and shows the cost so far.
- At the end of each task, a **receipt** shows which models ran, the cost, how much came from the cache, and
  an *estimate* of what staying on tier 2 the whole time would have cost.
- `/route off` keeps every later step on the model in use; `/route on` turns routing back on.
  `COPPERLINE_OFF=1` starts Pi with routing off.
- `/route engine jev` or `/route engine rules` swaps the engine for the session.
- Every decision is written as one line to a trace file (`~/.copperline/traces/`, or the run's log folder).
- The receipt and `/route` price calls at **list prices**; OpenRouter billed DeepSeek at about twice list in our
  held-out runs (KNOWN_GAPS G16), so for tier 1 the real bill can be higher than the receipt says.

**Other names a decision can record** (built into the code, not set in the policy file): `DIRECT-KEEP-MODEL` (a
call outside the task's work, such as a compaction summary, stays on the model in use); `RETRY-SAME-MODEL` (Pi retries
a failed call on the same model and cache); `ROUTER-OFF` (routing is off); `ENGINE-ADVICE-INVALID` (the engine's
answer was unusable and was ignored); `NO-STEP-DOWN-RULE` (the engine advised going down, but the policy has no
step-down rule); `STATE-TIER-OUT-OF-RANGE` and `STATE-INVALID-RESET` (the saved router state named a tier this
policy lacks, or could not be read: moved to the nearest tier, or started over).

## Version history

| Version | Date | Change |
|---|---|---|
| 0.8.0 | 10 Dec | No routing rule changed. The budget also counts sub-tasks and engine questions; the 60-second target is measured and reported; a policy file without floors is refused |
| 0.7.0 | 9 Dec | No-progress rule counts only after the first change (as written then; the code also counts a passing test run as the first sign: KNOWN_GAPS G26); rules engine ignores the task text (tuning: both moved exploring tasks to the expensive model) |
| 0.6.0 | 9 Dec | Sub-tasks (delegate) added |
| 0.5.0 | 9 Dec | Tier 1 = DeepSeek V4.1 Flash; engine jev available |
| 0.4.0 | 9 Dec | Tier 1 through OpenRouter (a step down to Google's own service broke the session) |
| 0.3.0 | 9 Dec | Two tiers; gpt-oss-120b removed after it failed the same task 3 times out of 3 |
| 0.2.0 | 8 Dec | Three tiers, the paid ones through OpenRouter |
