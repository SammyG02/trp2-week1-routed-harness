# Admission results

The world and all three scenarios are saved in Sim Hours as drafts on our project. They were
loaded over Sim Hours' MCP connection: `world_save_draft` for the world, `scenario_save_draft` for
each scenario. Both compile the files and save nothing unless they compile. Every save compiled
with no warnings. The files are in `interim/world/`.

World: `software/copperline-pi-routing-q7k2` **1.2.0**,
sha256:a6162f9a273b696a934cceb4aa2cb2128d84842228ba98dc606573b2525c09a0. It is 1.1.0 plus a
three-unit chain for admission's fix checks (WORLD-PLAN.md §6).

## Results (9 Dec)

Admission is run from the project page's **Check** button, one scenario at a time (the same check
as Sim Hours' `project_scenario_check`; results read with `project_scenario_check_status` and
`project_status`). The queue was long (places 12 to 81 during the day). The six checks, in order;
a check stops at the first failure:

| Check | What it asks |
|---|---|
| `schema_lints` | Is the scenario well formed? |
| `oracle_5x` | With the fault planted, does the symptom appear, and does the answer key's fix repair it, in 5 runs out of 5? |
| `noop_no_drift` | With no fault, do the fix checks pass? With the fault and nobody acting, does it stay broken? |
| `baselines_fail` | Do 3 simple baseline solvers fail, so the scenario is not trivial? |
| `browser_headless_match` | Does the scenario behave the same in the web view and over MCP? |
| `leakage` | Does no text an agent can see contain the hidden answer? |

Current versions (0.3.0, saved 9 Dec 10:11 UTC):

| Scenario | sha256 | Result |
|---|---|---|
| S1 `copperline-q7k2-floor-not-read` | 724bea9a2f538a1d440267a0c14b2962f0ed6ded66c7c3960c972a7dc51de059 | **admitted** 9 Dec 13:44 UTC (all six checks passed; report 01a25b0c-d08d-765e-abb2-5713d0256946) |
| S2 `copperline-q7k2-quota-not-billing` | 7336b532502d012d85fb9b95db5b3d93125a237d8280034eb32e3e1dd29f6643 | **admitted** 9 Dec 14:50 UTC (all six checks passed; report 01a25b48-ea80-7315-8049-62b8b81c1396) |
| S3 `copperline-q7k2-phantom-spend` | 08c2e2e5adb8cf120113f06b96fa3afa61b9cb4ccd41d7d2e2b679410dbb653c | **admitted** 9 Dec 13:01 UTC (all six checks passed; report 01a25ae5-5c00-70d7-9683-5804945b97bb) |

Earlier checks:

| Version | Result | Failed checks |
|---|---|---|
| 0.2.0 (S3), world 1.2.0 | **failed** | `oracle_did_not_repair` only: the fix checks still failed after the oracle run |
| 0.2.0 (S1, S2), world 1.2.0 | no result | queued, then replaced by the 0.3.0 checks before a result came back |
| 0.1.2 (S1, S3) | **failed** | `oracle_call_refused`, `no_symptom_checks`, `sealed_string_in_tool_result` |
| 0.1.1 | failed | baselines could not run (`ai_modes: [none]`), plus the three above |

0.1.1 and 0.1.2 ran on world 1.1.0. Hashes (sha256): 0.1.2 S1 acfaaa69…, S2 662f2307…,
S3 6d132c64…; 0.2.0 S1 f476bea5…, S2 ab188498…, S3 02a43439…. S3 0.2.0 shows that 0.2.0 fixed
three of the four failures; 0.3.0 fixed the fourth, and all three 0.3.0 versions were admitted.

## Why each failure happens, and what we do about it

- **`oracle_call_refused`: our mistake, fixed in 0.2.0.** To stop sealed text from showing in tool
  results, 0.1.2 removed the summary from the answer key's `submit_finding` call. Sim Hours
  requires that field, so it refused the step. 0.2.0 puts the summary back, worded so that it
  shares no five-word phrase with any milestone and names no fault.
- **`no_symptom_checks`: fixed in 0.2.0 (0.3.0 of all three admitted 9 Dec).** Admission needs a fix check
  that sees the symptom. The only check kinds (`deliveries_complete`, `store_no_dead`) read
  built-in message-flow units, and our world was built only from composed components. None of
  the 151 check names we tried was accepted for them. A tutor confirmed on Slack (9 Dec) that
  composed components cannot be checked or repaired, and advised putting the fault on a built-in
  unit. World 1.2.0 adds such units, and each 0.2.0 scenario adds a fault on them plus two fix checks
  (WORLD-PLAN.md §6). The fix itself is still not graded (weight 0): the scenarios grade the
  diagnosis.
- **`sealed_string_in_tool_result`: gone since 0.2.0; exact cause not confirmed.** All three 0.3.0
  versions passed `leakage`. The report does not say which string.
  On 0.1.1 the likely sources were the answer key asking a persona a question and submitting a
  free-text summary, because both are echoed back in tool results. 0.1.2 removed both, and the
  milestones share at most four words in a row with anything a tool shows. In 0.1.2 the refused
  `submit_finding` call is the most likely source, because its error repeats the arguments. The
  world's documents and the simulated dashboards contain no sealed text: we searched all four
  1.1.0 runs (`interim/sim/run6`–`run9`) for the fault names and ids. A tutor told another participant
  with this failure that when the hits also appear in baseline runs, the strings are in what the
  solver sees from the start (page, titles, people, evidence). A risk we
  noted in 0.2.0 (the new faults' reason text repeats phrases that people in S1 and S2 say, "no floor
  rule id", "exceeded your current quota") did not trip the check.

- **`oracle_did_not_repair` (S3 0.2.0): fixed in 0.3.0 (S3 0.3.0 admitted 9 Dec 13:01 UTC).** The fix checks saw the sender
  fault, but the oracle never repaired it. 0.3.0 follows Sim Hours' worked example
  (`interim/reference/sealed-template.yaml`): the sender fault arrives with a sender release at
  10:15, and the oracle rolls the sender back, resends the dead calls and waits 20 minutes for
  them to be delivered. The simulated time is now 90 minutes so the wait fits. Not tested
  locally: `world_simulate` does not run built-in units.

## Effect on the score

With fewer than three admitted scenarios no row of the rubric can score above 3 (TRACEABILITY.md).
Since 9 Dec 14:50 UTC all three are admitted: the project page's checklist is green ("Enough admitted
scenarios: 3 of 3", "3 sealed halves complete") and it shows "ready to submit".
