# Mid-run model change through `route()` (9 Dec 2026)

A made-up 4-line task (`task/`): `auth/tokens.py` has a wrong comparison; 3 unit tests fail.
Pi 1.8.0 from the local bundle, in a Docker container (`run_in_container.sh`), model `copperline/auto`,
policy v0.2.0. Paid OpenRouter calls.

| Call | Router decision (`traces/`) | Model Pi really used (`sessions/`) | Tool | Cost |
|---|---|---|---|---|
| 0 | tier 2, START-TIER | openai/gpt-oss-120b | bash | $0.00007 |
| 1 | tier 2 | openai/gpt-oss-120b | bash | $0.00008 |
| 2 | tier 2 | openai/gpt-oss-120b | read `auth/tokens.py` | $0.00009 |
| 3 | **tier 3, FLOOR-PAYMENTS-AUTH, switched** | google/gemini-4-hydrogen | edit | $0.00392 |
| 4 | tier 3 | google/gemini-4-hydrogen | bash (tests) | $0.00355 |
| 5 | tier 3 | google/gemini-4-hydrogen | (done) | $0.00416 |

Result: tests pass (`fix.diff`: `>` became `<=`). 6 calls, $0.0119, 27 s.

What it shows:
- The switch takes effect at the very next call: the call after the `auth/` read ran on Hydrogen.
- Each router decision matches the model in Pi's own session file.
- The switch lost the cache: gpt-oss read 1056–1376 cached tokens per call; Hydrogen's calls read 0.
