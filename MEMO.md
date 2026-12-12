# Memo: model routing for Pi at Copperline

To: VP of Engineering · From: Samuel G · Date: 12 Dec 2026

## Recommendation

**Do not roll out the router as it is.** On our small test it cost 57% less than the strong model alone, but it
fixed fewer tasks than the cheap model alone, and the test cannot yet say which of the three is best: in every task
the cheap model fixed, it had first found the project's published fix on the internet. **Next step: run the test
again with internet access limited to the model provider, before choosing.**

## What routing saved and what it cost on these tasks

A small pilot: five recent GitHub issues from SWE-rebench, chosen by the program team and judged by each project's
own tests; each run once in each of three set-ups ([RESULTS.md](RESULTS.md)):

| Set-up | Tasks fixed | Fixed without seeing the published fix | Total cost (paid) |
|---|---|---|---|
| A: the strong model (Gemini 4 Hydrogen) on every step, standing in for the one model you run today | 2 of 5 | 2 | $2.24 |
| B: the cheap model (DeepSeek V4.1 Flash) on every step | 4 of 5 | 0 | $0.15 |
| Best: the router, starting cheap and stepping up on trouble | 2 of 5 | 1 | $0.97 |

- **The test machines could reach the internet, and the agents used it.** The cheap model read the
  maintainers' fix (in a newer release or the fix itself) before each of its 4 fixes; the router did on 1 of its 2;
  the strong model never looked. So the "tasks fixed" column partly measures looking the answer up ([KNOWN_GAPS.md](KNOWN_GAPS.md),
  item G25).
- **Cost is clear:** the router cost 57% less than the strong model and less on every task, and 6 times the cheap
  model (12 times at list prices: the host serving DeepSeek charged about twice its list price). The cheap model
  was also the fastest. Hydrogen is the cheapest of Google's Gemini 4 models; against a dearer model the savings
  could differ.
- **Where the router went wrong** ([FAILURES.md](FAILURES.md)): on one task it moved to the strong model, whose fix
  failed the same tests as the strong model's own run; on another the cheap model, back in charge after a step
  down, wrote an incomplete fix. Neither loss tells us what the router should have done, because set-up B passed
  both only after reading the published fix.
- **How far to trust this:** 5 tasks, one run each. One task (YouTube Music) cannot be passed in our set-up at all:
  its tests need the live service, and even the project's own fix fails them.

**Next step:** repeat the test with the network limited to the model provider, and with the router's cheap tier
set to the same thinking level as set-up B, on tasks it has not seen. Choose between the cheap model alone and the router
only after that. If a rule like "payments and login code always gets the strong model" matters more to you than
cost, only the router gives it (it was not exercised on these tasks: none touched such code).

## What an engineer will see

If you run the router in the second test:

- Nothing changes in how Pi is used. The model is `copperline/auto`; before each step it picks DeepSeek V4.1 Flash
  (cheap) or Gemini 4 Hydrogen (strong), and starts every task on the cheap one.
- It moves to the strong model when the session shows trouble (failed commands, failing tests, the same file edited
  again and again, no progress), and back down when things are calm and the switch pays for itself.
- Work that touches `payments/` or `auth/` runs on the strong model, for every path the router can see in the
  session (a path built inside a script can be missed: [KNOWN_GAPS.md](KNOWN_GAPS.md), item G5).
- `/route` explains the last decisions in plain words and the cost so far. Each task ends with a receipt: which
  models ran, the cost at list prices (the real bill for the cheap model was about twice that), the share read from cache, and a rough estimate of
  the cost on the strong model alone (same steps priced on it; on our tasks it came to between half and 1.4 times what the strong model's own
  runs cost).
- The rules are one page, [POLICY.md](POLICY.md).

## How to turn it off

- In a session: `/route off` keeps every later step on the model in use; `/route on` turns routing back on.
- For a whole session: start Pi with `COPPERLINE_OFF=1`.
- To remove it: `pi remove ./plugin`, then pick a model as before.
