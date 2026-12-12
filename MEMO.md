# Memo: model routing for Pi at Copperline

To: VP of Engineering · From: Samuel G · Date: 12 Dec 2026

## Recommendation

**Do not roll out the router as it is. On our test, the cheap model alone did best: run a trial of DeepSeek V4.1
Flash on its own, and keep the router for a second test.** Routing did not pay on these tasks, and you asked for
that answer if it was the true one.

## What routing saved and what it cost on these tasks

A small pilot: five recent GitHub issues from SWE-rebench, chosen by the program team and judged by each project's own tests; each run once
in each of three set-ups ([RESULTS.md](RESULTS.md)):

| Set-up | Tasks fixed | Total cost (paid) | Cost per fixed task |
|---|---|---|---|
| A: the strong model (Gemini 4 Hydrogen) on every step, standing in for the one model you run today | 2 of 5 | $2.24 | $1.12 |
| B: the cheap model (DeepSeek V4.1 Flash) on every step | **4 of 5** | **$0.15** | **$0.04** |
| Best: the router, starting cheap and stepping up on trouble | 2 of 5 | $0.97 | $0.48 |

- **Against what you run today (A), the router fixed the same tasks for 57% less**, and it cost less than A on every
  task. Hydrogen is the cheapest of Google's Gemini 4 models; if your engineers run a stronger, dearer model, the
  savings against it could be larger or smaller.
- **Against the cheap model alone (B), the router lost**: 2 fewer tasks fixed, at 6 times the cost (12 times at list
  prices: the host serving DeepSeek to B charged about twice its list price), and B was also the fastest. On one task the router
  moved to the strong model, which wrote the same wrong fix A wrote; on another the cheap model, set by our policy
  to think less than B did, wrote an incomplete fix ([FAILURES.md](FAILURES.md)).
- **How far to trust this:** 5 tasks, one run each, so one task more or less changes the picture. B ran the cheap
  model at a higher thinking setting than the router uses, which may explain part of the gap
  (details: [KNOWN_GAPS.md](KNOWN_GAPS.md), item G21). One task (YouTube Music) cannot be passed in our test set-up at all: its tests
  need the live service, and even the project's own fix fails them.

**Next step:** a router version whose cheap tier thinks as much as B did, tested on tasks it has not seen, against
the cheap model alone. Until it wins that test, the cheap model alone is the better buy. If a rule like "payments
and login code always gets the strong model" matters more to you than cost, only the router gives it (it was not
exercised on these tasks: none touched such code).

## What an engineer will see

If you run the router in the second test:

- Nothing changes in how Pi is used. The model is `copperline/auto`; before each step it picks DeepSeek V4.1 Flash
  (cheap) or Gemini 4 Hydrogen (strong), and starts every task on the cheap one.
- It moves to the strong model when the session shows trouble (failed commands, failing tests, the same file edited
  again and again, no progress), and back down when things are calm and the switch pays for itself.
- Work that touches `payments/` or `auth/` always runs on the strong model.
- `/route` explains the last decisions in plain words and the cost so far. Each task ends with a receipt: which
  models ran, the cost, the share read from cache, and an estimate of the cost on the strong model alone.
- The rules are one page, [POLICY.md](POLICY.md).

## How to turn it off

- In a session: `/route off` keeps every later step on the model in use; `/route on` turns routing back on.
- For a whole session: start Pi with `COPPERLINE_OFF=1`.
- To remove it: `pi remove ./plugin`, then pick a model as before.
