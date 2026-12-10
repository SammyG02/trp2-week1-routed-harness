# Memo: model routing for Pi at Copperline

To: VP of Engineering · From: Samuel G · Date: 12 Dec 2026

## Recommendation

*To be written from RESULTS.md once the held-out runs are done (TODO P5.11). It must be the recommendation those
results support.*

## What routing saved and what it cost on these tasks

*From RESULTS.md: tasks passed by A (always the strong model), B (always the cheap model) and Best (the router);
cost per passed task; where Best did worse than A.*

## What an engineer will see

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
