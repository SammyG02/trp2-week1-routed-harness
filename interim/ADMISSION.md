# Admission results

The world and all three scenarios are saved in Sim Hours as drafts on our project. They were
loaded over Sim Hours' MCP connection: `world_save_draft` for the world, `scenario_save_draft` for
each scenario. Both compile the files and save nothing unless they compile. Every save compiled
with no warnings. The files are in `interim/world/`.

World: `software/copperline-pi-routing-q7k2` **1.2.0**,
sha256:a6162f9a273b696a934cceb4aa2cb2128d84842228ba98dc606573b2525c09a0. It is 1.1.0 plus a
three-unit chain for admission's fix checks (WORLD-PLAN.md §6).

## Results (9 Dec)

Admission is run from the project page's **Check** button, one scenario at a time. The queue is
long (places 12 to 26).

| Scenario | Version | sha256 | Result |
|---|---|---|---|
| S1 `copperline-q7k2-floor-not-read` | 0.2.0 | f476bea5d7b2b853d096be91ce943e5aeceed797136f95c4d45e9c30d0f59aa9 | waiting in the check queue |
| S2 `copperline-q7k2-quota-not-billing` | 0.2.0 | ab18849819941e7cb883040ae544ff71ae89f1cdd4627acb5a24dd6030b1096b | waiting in the check queue |
| S3 `copperline-q7k2-phantom-spend` | 0.2.0 | 02a4343975464d0e535b367d3de21aa77b8446666b060c22d29c38a37134adc6 | waiting in the check queue |

Earlier checks, on world 1.1.0:

| Version | Result | Failed checks |
|---|---|---|
| 0.1.1 | failed | baselines could not run (`ai_modes: [none]`), plus the three below |
| 0.1.2 (S1, S3) | **failed** | `oracle_call_refused`, `no_symptom_checks`, `sealed_string_in_tool_result` |

0.1.2 hashes (sha256): S1 acfaaa69…, S2 662f2307…, S3 6d132c64…. The S2 0.1.2 check never ran
before 0.2.0 replaced it.

## Why each failure happens, and what we do about it

- **`oracle_call_refused`: our mistake, fixed in 0.2.0.** To stop sealed text from showing in tool
  results, 0.1.2 removed the summary from the answer key's `submit_finding` call. Sim Hours
  requires that field, so it refused the step. 0.2.0 puts the summary back, worded so that it
  shares no five-word phrase with any milestone and names no fault.
- **`no_symptom_checks`: addressed in 0.2.0, waiting for the result.** Admission needs a fix check
  that sees the symptom. The only check kinds (`deliveries_complete`, `store_no_dead`) read
  built-in message-flow units, and our world was built only from composed components. None of
  the 151 check names we tried was accepted for them. A tutor confirmed on Slack (9 Dec) that
  composed components cannot be checked or repaired, and advised putting the fault on a built-in
  unit. World 1.2.0 adds such units, and each 0.2.0 scenario adds a fault on them plus two fix checks
  (WORLD-PLAN.md §6). The fix itself is still not graded (weight 0): the scenarios grade the
  diagnosis.
- **`sealed_string_in_tool_result`: cause not confirmed.** The report does not say which string.
  On 0.1.1 the likely sources were the answer key asking a persona a question and submitting a
  free-text summary, because both are echoed back in tool results. 0.1.2 removed both, and the
  milestones share at most four words in a row with anything a tool shows. In 0.1.2 the refused
  `submit_finding` call is the most likely source, because its error repeats the arguments. The
  world's documents and the simulated dashboards contain no sealed text: we searched all four
  1.1.0 runs (`interim/sim/run6`–`run9`) for the fault names and ids. A tutor told another participant
  with this failure that when the hits also appear in baseline runs, the strings are in what the
  solver sees from the start (page, titles, people, evidence). One
  risk in 0.2.0: the new faults' reason text repeats phrases that people in S1 and S2 say ("no
  floor rule id", "exceeded your current quota"). If this check fails again, we reword those reasons first.

## Effect on the score

Until three scenarios are admitted, no row of the rubric can score above 3 (TRACEABILITY.md).
The world itself passes its checks. At the time of writing, "Enough admitted scenarios" reads 0 of 3.
