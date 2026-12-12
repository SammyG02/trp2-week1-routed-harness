# Memo: model routing for Pi at Copperline

To: VP of Engineering · From: Samuel G · Date: 12 Dec 2026

## Recommendation

**Do not roll out the router as it is.** On our small test it cost 57% less than the strong model alone but fixed
fewer tasks than the cheap model alone, and the test cannot yet say which is best: before every fix the cheap model
made, it had found the project's published fix on the internet. **Next step: repeat the test with internet access
limited to the model provider, then choose.**

## What the test showed

A pilot: five recent GitHub issues (SWE-rebench), judged by each project's own tests, each run once per set-up
([RESULTS.md](RESULTS.md)):

| Set-up | Tasks fixed | Fixed without seeing the published fix | Cost (paid) |
|---|---|---|---|
| A: strong model (Gemini 4 Hydrogen) on every step, standing in for today | 2 of 5 | 2 | $2.24 |
| B: cheap model (DeepSeek V4.1 Flash) on every step | 4 of 5 | 0 | $0.15 |
| Best: the router, starting cheap, stepping up on trouble | 2 of 5 | 1 | $0.97 |

- **The agents used the internet.** The cheap model read the maintainers' fix before each of its 4 fixes, the router
  on 1 of its 2, the strong model never. So "tasks fixed" partly measures looking the answer up
  ([KNOWN_GAPS.md](KNOWN_GAPS.md) G25).
- **Cost is clear:** the router cost 57% less than the strong model, less on every task, and 6 times the cheap model
  (12 times at list prices; DeepSeek's host charged about twice list). The cheap model was also fastest. Hydrogen is
  Google's cheapest Gemini 4 model; against a dearer one the savings could differ.
- **Where the router went wrong** ([FAILURES.md](FAILURES.md)): once it moved to the strong model, whose fix failed
  the same tests as the strong model's own run; once the cheap model, after a step down, wrote an incomplete fix. B
  passed both only after reading the published fix, so neither shows what the router should have done.
- **How far to trust this:** 5 tasks, one run each. The YouTube Music task cannot be passed in our set-up at all:
  its tests need the live service, and even the project's own fix fails them.

The repeat test should also give the router's cheap tier the same thinking setting as set-up B. If "payments and
login code always gets the strong model" matters more than cost, the router gives it while running the rest
cheaply; set-up A gives it at 2.3 times the router's cost (not exercised here).

## What an engineer will see

- Nothing changes in how Pi is used: the model is `copperline/auto`. It starts each task on DeepSeek V4.1 Flash,
  moves to Gemini 4 Hydrogen on trouble (failed commands, failing tests, the same file edited again and again, no
  progress), and back down when calm.
- Work on `payments/` or `auth/` paths the router can see runs on the strong model (paths built inside a script can
  be missed: G5).
- `/route` explains recent decisions in plain words. Each task ends with a receipt: models used, cost at list prices
  (the cheap model's real bill was about twice that), share read from cache, and a rough estimate of the strong
  model alone (on our tasks between half and 1.4 times what its own runs cost). The rules: [POLICY.md](POLICY.md).

## How to turn it off

`/route off` in a session (`/route on` to undo); `COPPERLINE_OFF=1` for a whole session; `pi remove ./plugin` to
remove it.
