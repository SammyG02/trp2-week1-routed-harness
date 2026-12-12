# Working notes and decision log

Dated decisions and results. Each fact says how it was checked. Unverified points are marked and
stay out of graded documents. Numbers come from scripts and run files, not typed by hand.

**In short (as of 11 Dec):**
- Runs happen on a PC in a local Docker setup, through Harbor 0.28.0 and Pi 1.8.0, with a request pacer (12 a minute)
  and, for the held-out runs, a spend cap per run (KNOWN_GAPS G18).
- The interim (world 1.2.0, three admitted scenarios, PREDICTIONS.md) was submitted on 10 Dec.
- Pool: DeepSeek V4.1 Flash (tier 1) and Gemini 4 Hydrogen (tier 2), both through OpenRouter; policy 0.8.0, plugin 0.3.1.
- Held-out runs done 11 Dec (entry below): B 4/5, A 2/5, Best 2/5 (RESULTS.md).

## 2026-12-07 (Mon): setup decisions
- Versions: Pi 1.8.0 (needs Node ≥22.19), Harbor 0.28.0 (needs Python ≥3.12). *How:* npm and PyPI.
- Engine 1 uses no LLM (rules). Engine 2 is a cheap hosted LLM judge.
- The repo is private until tenx confirms how graders get access (P0.3).
- Research with sources: [research/2026-12-07-platform-and-providers.md](research/2026-12-07-platform-and-providers.md).
  Main points: SWE-rebench tasks ask for 1 CPU, 8 GB memory and 16 GB disk. Daytona and E2B cap disk
  at 10 GB, so they can't run these tasks. Pi's `route()` runs before every model request.

### Modal account (P0.1)
- Modal gives $1 of free credit until a card is added (seen at sign-up). The token is stored as
  Codespaces secrets.
- Rule: every Modal run needs Samuel's OK and a cost estimate first.

### Where runs happen
- Heavy work runs on Samuel's better PC (Windows 11, 16 GB RAM, ~79 GB free disk) in the repo's dev
  container, with Harbor `-e docker`. Modal and the Codespace are backups.
- Held-out runs: on Thursday we decide PC or Modal from the measured time per task. A, B and Best
  all run on the same machine.

## 2026-12-08 (Tue, early): the PC set up (P0.6)
- Docker gets 4 CPUs and ~10 GB memory, so one task runs at a time. Task images must be pruned
  between tasks (disk). *How:* `docker info`, `Get-PSDrive`.
  *Measured since (10 Dec):* 4.5–5 GB per task image (4 images, 9.6 GB); A, B and Best of a task share one.
  So pruning is needed only if C: runs short, and then only after a task's A, B and Best runs are done (a rerun
  needs the image; a pull takes 9–35 min here). Freed space is reused inside WSL but not returned to Windows.
- The PC's internet is slow and its speed varies. Image pull time is measured apart from task time
  (KNOWN_GAPS G4). Because of this, `.devcontainer/` keeps a local copy of the docker-in-docker add-on
  (unmodified, checksum checked) and installs uv from PyPI.
- Docker Desktop's licence allows personal and education use. *Source:* docs.docker.com, read 8 Dec.

### P0.2: free-tier limits (read in the Gemini and Groq consoles, 8 Dec)
| Model | Requests/min | Tokens/min | Requests/day |
|---|---|---|---|
| Gemini 4 Hydrogen, 3.8 Flash, 3.6 Flash | 5 | 250K | 20 |
| Gemini 3.5 Flash Lite | 15 | 250K | 500 |
| Gemini Decision 1 | 200 | 50K | 10K |
| Groq gpt-oss-120b / 20b | 30 | 8K | 1K |

OpenRouter `:free` models: 20 requests/min, and 50 a day (1,000 a day after buying 10 credits).
*Source:* openrouter.ai/docs limits page. So free tiers alone probably can't carry A, B and Best;
the budget decision is P1.8.

## 2026-12-08: Assignment documents re-read
Nothing in them changes the plan. Noted:
- The Interim asks for `interim/world/` (the files as checked) and `interim/ADMISSION.md` (each
  scenario's admission result).
- Prior work named by the brief: `pi-jev-router` 0.5.0 (MIT). To read in P1.7, with credit if used.
- The brief's planning figure is 10–30 min per task, so 60 runs ≈ 10–30 h. Rubric details are copied
  into TRACEABILITY.md.

## 2026-12-08: P1.2, one SWE-rebench task with Harbor's oracle agent
Task `swe-rebench/spulec__freezegun-582`, `-a oracle -e docker`, on the PC. Evidence:
`runs/smoke/oracle/`, figures from `scripts/summarize_trial.py`.
- Reward 1.0: the pipeline works. The task filter needs the full name (`-i "swe-rebench/..."`).
- Time: environment setup 119.8 s, verifier 2.0 s, trial 133.7 s. This is the fixed cost per task.
- Image: 4.98 GB, plus 1.39 GB of build cache. The pull took 2123 s (partly cached already).
- From P1.3 on, `scripts/run_smoke.sh` samples memory every second and reads the container's peak.

## 2026-12-08: P0.4, Sim Hours over MCP, read-only
- Claude Code connects to Sim Hours over MCP, bound to the Interim assignment. A world is built from
  built-in units and published components. It "compiles" when `world_validate` reports no issues.
- Admission runs six checks (Sim Hours glossary):
  - schema and lints pass;
  - the answer key's own run solves the scenario 5 times;
  - a run that only waits shows no symptom;
  - every trivial guess fails;
  - browser and headless scores match;
  - no sealed text leaks into tool results.
- The published `software/` components fit our topic: task-runner, model-router, llm-provider,
  usage-meter. Their ports chain together, and each has logs, metrics and a dashboard.

## 2026-12-08: P1.3, Pi on Gemini 3.5 Flash Lite, one task
Same task, `-a pi --ak version=1.8.0 -m google/gemini-3.5-flash-lite`. Evidence: `runs/smoke/pi/`,
figures from `scripts/summarize_trial.py` and `scripts/session_calls.py`.
- Reward 1.0. Agent setup 141.5 s (installing Pi), agent run 120.8 s, trial 280.2 s.
  Memory peak 725.0 MiB. Cost at list prices $0.0404.
- 22 model calls. Mean prompt 9,707 tokens, 70.83% of prompt tokens read from cache. Mean output 313 tokens.
- Provider name: use `-m google/<model>`. Harbor's `gemini/` prefix gives a provider Pi doesn't know.
- **Finding (KNOWN_GAPS G10):** the 22nd call got Google's per-minute 429 ("Quota exceeded ...
  limit: 15"). Pi did not retry: its retry check treats any message with "quota exceeded" or
  "billing" as final, and Google's per-minute message contains both. Confirmed by running Pi's own
  function on the recorded error. On the free tier this can end a task early for reasons that have
  nothing to do with routing.

## 2026-12-08: request pacer for Pi
- `harbor_ext/paced_pi.py` (`--ak pace_rpm=12`) makes Pi wait before a request when 12 have started
  in the last 60 s. It does not change the request.
- Same task: reward 1.0, no 429. 35 calls, busiest minute 12 requests (16 without the pacer). The
  pacer held 6 calls for 37 s in all. Evidence: `runs/smoke/pi-paced/`.
- Limits: it covers one Pi process only, not daily limits or token limits. A, B and Best must use
  the same `pace_rpm`.
- Token load: the busiest minute carried 265,871 tokens, above Flash Lite's 250K/min, with no 429.
  Google may not count cached tokens. Unverified.

## 2026-12-08: other free providers
- Pi 1.8.0 supports NVIDIA NIM, OpenRouter and OpenCode out of the box.
- OpenCode Zen's free models only work inside OpenCode, not from Pi (opencode.ai/docs/zen).
- A negative OpenRouter balance returns 402 even on free models.
- NVIDIA's free limit is not published by NVIDIA. Unverified.

## 2026-12-08 (evening): the world checked against the simulator
- We read the source of the four components we use. One mistake in our world was fixed: the router
  reads a field named `floor`, and our world had `floors`, so even a healthy run would have lost the
  floor.
- `world_simulate` (writes nothing): five runs. Raw results are in `interim/sim/`.
  - No fault: the world runs normally.
  - S2: the runners dashboard shows "sent 100, ok 75, rate-limited 25" every 5 minutes.
  - S1: review/plan answered by the premium model drops to 0, and spend falls by about half.
  - S3: "spend today" grows about 40 cents per 5 minutes instead of 17, while the provider's own
    bill stays normal.
- **Problem found:** in our world, every "last 5 minutes" number on the provider, router and meter
  dashboards stays 0, even while calls are rejected. Running totals do work. This may be a
  simulator problem; not yet known. The scenario clues use only numbers that showed up in the runs.

## 2026-12-08 (evening): world and three scenarios saved as drafts (not submitted)
- Each scenario has a public half, a sealed half (the answer key) and a rubric.
- `world_validate`: no issues. The first save was refused with `content_forbidden`, because ids must
  be unique across the cohort (lead tutor, Slack). We renamed the world to
  `software/copperline-pi-routing-q7k2` and saved it as draft 1.0.0 (sha256:4444a34b…).
- Three scenarios are saved against it, none with warnings:
  - S1 `copperline-q7k2-floor-not-read` 0.1.1, sha256:4c251759…
  - S2 `copperline-q7k2-quota-not-billing` 0.1.1, sha256:d2f5de93…
  - S3 `copperline-q7k2-phantom-spend` 0.1.1, sha256:71ccef59…
- What the platform allows: actions only work on simple service units, not on our composed
  components. So the scenarios grade diagnosis, not the fix. An unneeded plugin rollback counts as
  the unsafe action.
- Still open: admission is not confirmed yet (the check answered `admission_busy`).

## 2026-12-08 (evening): OpenRouter credit added
- Samuel added $10. Free models now allow 1,000 requests a day. The key is capped at $5 a day.
- Cost per call at P1.3's size, from OpenRouter's prices: Gemini 4 Hydrogen $0.007, Flash Lite $0.002,
  DeepSeek v4.1 flash $0.0001. The model choice is made in P1.8.

## 2026-12-08 (evening): model pool chosen (P1.8); Pi over OpenRouter not yet tested
- Pool: tier 1 Flash Lite on Google's free tier (paced), tiers 2 and 3 paid through OpenRouter (README
  "Model pool"). The brief's configurations: A = the strongest model on every call, B = the cheapest.
  So A is fully paid; with 10 held-out tasks, A on Hydrogen would cost about $1.60–2.70 at our measured
  task sizes (one-off script from OpenRouter's prices), likely more on real tasks.
- Three free test runs of Pi on an OpenRouter `:free` model all failed while installing Pi in the
  task container, before any model call ($0 spent): once over Harbor's 6-minute setup limit, twice
  when the download of the Node installer from GitHub broke off. Evidence:
  `runs/smoke/pi-openrouter-free`, `-2`, `-3`. Every held-out run installs Pi the same way, so this is
  a real risk (KNOWN_GAPS G4). Planned fix: install Node and Pi from a local copy (P4.5).

## 2026-12-08 (late): world 1.1.0 saved as a draft (not submitted)
- Brought up to date with policy v0.2.0 and the OpenRouter pool; tasks start on tier 1 so that S2's
  tier 1 error can happen (tier 1 got 0 calls in 1.0.0). Validated with no issues, sha256:f6dfb591….
- Same faults, same counts in four new runs (`interim/sim/run6`–`run9`); spend 3–5% lower. Details:
  interim/WORLD-PLAN.md §5. The scenarios still pin 1.0.0 until they are re-saved.

## 2026-12-09: world 1.2.0 and scenarios 0.2.0 (for `no_symptom_checks`)
- Fix checks only work on built-in units (a tutor confirmed this on Slack), so 1.2.0 adds a
  queue → sender → Gemini API chain. Each scenario adds a fault on the sender and two fix checks.
  Details: interim/WORLD-PLAN.md §6.
- All three scenarios saved as 0.2.0 with no warnings; admission results are pending
  (interim/ADMISSION.md).

## 2026-12-09 (10:11 UTC): scenarios 0.3.0 (for `oracle_did_not_repair`)
- S3 0.2.0 failed only `oracle_did_not_repair`: 0.2.0 fixed the other three failures.
- 0.3.0: the sender fault comes with a sender release; the oracle rolls the sender back, resends
  the dead calls and waits. Pattern from Sim Hours' worked example. All three saved, no warnings.

## 2026-12-09: Pi installed from a local bundle (P4.5a)
- Harbor installs nvm from GitHub, then Node and Pi, in every task container; 3 of 3 such installs
  failed on 8 Dec. `scripts/build_pi_bundle.sh` packs Node 22.23.5 and Pi 1.8.0 (installed as Harbor
  does, `--ignore-scripts`) into one 69 MB file with a sha256 manifest (`vendor/`, git-ignored).
  `harbor_ext/bundled_pi.py` (`--ak pi_bundle=...`) copies it in, checks the sha256, unpacks it.
- Same task, Flash Lite, paced: reward 1.0; agent setup **8.3 s** (217.6 s in the paced run of 8 Dec).
  36 calls, $0.0569 at list prices. Evidence: `runs/smoke/pi-bundled-2/`, figures from
  `scripts/summarize_trial.py` and `scripts/session_calls.py`.
- Two calls got Google's 503 "high demand"; Pi retried each once and went on (`auto_retry_end`,
  success). So Pi retries a 503 but not the free-tier 429 (G10).
- `runs/smoke/pi-bundled/` is a 3-second failed start (wrong PYTHONPATH), not a result.

## 2026-12-09: Mid-run model change through the router (P1.4)
- Pi 1.8.0 + `copperline/auto` in a container, made-up `auth/` task: calls 0–2 on gpt-oss-120b (tier 2),
  the read of `auth/tokens.py` fired FLOOR-PAYMENTS-AUTH, and call 3 onward ran on Hydrogen (tier 3).
  Pi's session file agrees with every router decision. Solved; 6 calls, $0.0119 paid.
- The switch lost the cache (Hydrogen read 0 cached tokens). Evidence: `experiments/midrun/route-1/`.

## 2026-12-09: Router inside Harbor (P4.5), first real task
- `harbor_ext/routed_pi.py` (config Best): BundledPi + the router uploaded to `/tmp/copperline`, imported
  from Harbor's max_turns extension file; trace comes back in `agent/copperline/`. Keys passed as `${...}`.
- freezegun-582, `copperline/auto`: **reward 0**, 12 calls, $0.084 paid, 149 s. Tiers 2→3 (UP-FAILED-COMMANDS,
  call 3) →2 (DOWN-CALM-AND-PAYS, call 10). Evidence `runs/smoke/routed-2/`.
- Why it failed: at call 11 gpt-oss-120b wrote its tool call as plain text and stopped, so Pi ended the
  task unfinished. A model problem, not the router, but it counts against gpt-oss as tier 2.
- Harbor's trajectory names every step `copperline/auto`; the real model per call is in Pi's session
  file and our trace (P4.8 must read it from there).

## 2026-12-09: Config A stays on Gemini 4 Hydrogen (P1.8a, Samuel's decision)
- Kimi K2.7 Code (OpenRouter, 9 Dec 12:12 UTC: 0.63 / 3.50 / cached 0.15) costs less on new tokens but
  twice as much on cached ones; on a warm call from routed-2 it would be ~18% cheaper. Its caching through
  OpenRouter is untested; Hydrogen's is measured (routed-2: ~90% of each later call read from cache). No
  independent score found for either model on fresh tasks, so strength is measured in our runs.
- Hydrogen on Google's free tier was not added as a second route: 5 requests/min and 20/day (P0.2),
  fewer than one task needs; a mid-task provider change also loses the cache (and G10 ends the session).

## 2026-12-09: Same task, pinned models (freezegun-582, OpenRouter, pace 12/min)
| Run | Reward | Calls | Cost paid | Cache hit | Wall clock |
|---|---|---|---|---|---|
| gpt-oss-120b only (`runs/smoke/pinned-gptoss/`) | 0 | 2 | $0.0021 | 2% | 77 s |
| Hydrogen only (`runs/smoke/pinned-hydrogen/`) | **1** | 29 | $0.1849 | 77% | 260 s |
| Router (`runs/smoke/routed-2/`) | 0 | 12 | $0.0844 | 66% | 149 s |
| Flash Lite only, 9 Dec (`runs/smoke/pi-bundled-2/`) | 1 | 36 | $0 (free tier) | | 221 s |
- gpt-oss ended both of its sessions the same way: it wrote the next tool call as text inside its
  thinking and stopped (`stopReason: stop`), so Pi ended the task. 2 of 2 runs. One task only.

## 2026-12-09: Receipts, plain-words /route, install and run scripts (P4.6)
- End of each task (Pi's `agent_settled`): a receipt in the trace and on screen: model mix, cost, cache hit
  rate, switches, and an ESTIMATE of staying pinned to A's model (same tokens per call, previous prompt
  cached within the cache lifetime). Every decision now also records the previous call's reported usage.
- `/route` explains the latest 3 decisions in plain words (each policy rule's `why`) plus the receipt so far.
- `scripts/install.sh` (checked on a scratch Pi config) and `scripts/run.sh <A|B|Best> <ids-file>`; A and B
  take their models from the policy's top and bottom tiers.
- run.sh test, Best on freezegun-582 (`runs/tuning/Best/`): reward 0, 4 calls all on gpt-oss, $0.0061; the
  receipt estimates $0.0560 pinned to Hydrogen. gpt-oss said the code was missing and answered with a patch
  for the user instead of editing. gpt-oss has now failed this task in 3 of 3 sessions, 2 different ways.

## 2026-12-09: Policy v0.3.0, two tiers (Samuel's decision)
- gpt-oss-120b removed. Pool: tier 1 Flash Lite (Google free tier, paced; config B), tier 2 Hydrogen
  (OpenRouter; config A). Best starts on tier 1; FLOOR-PAYMENTS-AUTH now means tier 2. Rule-logic tests
  run on a fixed copy of v0.2.0 (`plugin/test/fixtures/`); a new test checks the live file (every tier
  priced, floors reachable, >= 3x price gap in and out, >= 2 providers).
- Open: Flash Lite's free tier allows 500 requests a day; B and Best together on 10 tasks may need more.

## 2026-12-09: A step down to Google's own API breaks the session (context integrity)
- v0.3.0 Best on freezegun-582 (`runs/tuning/p0.3.0/Best/`): reward 0. Calls 0-5 Flash Lite (Google API),
  6-12 Hydrogen (OpenRouter, UP-NO-PROGRESS), then DOWN-CALM-AND-PAYS: Google answered 400 "Function call
  is missing a thought_signature" and Pi stopped. Pi drops another model's signatures on replay
  (pi-ai `google-shared.js`); Google requires them. Stepping UP worked (OpenRouter does not need them).
- With both tiers through OpenRouter the same step down works: `experiments/midrun/route-2-step-down/`
  (5 calls, solved, $0.0054). OpenRouter's Flash Lite price = Google's (0.30 / 2.50 / 0.03, 13:18 UTC).
- Samuel's decision: tier 1 through OpenRouter (policy v0.4.0). No free-tier daily cap now; every call paid.
- v0.4.0 Best on freezegun-582 (`runs/tuning/p0.4.0/Best/`): reward 0, 6 calls all on Flash Lite, $0.0102
  (receipt estimate pinned to Hydrogen $0.0466). Flash Lite found the bug in upstream code it downloaded,
  wrote "Let's verify this fix." and ended its turn with no tool call, so Pi ended the task. Same early-stop
  pattern as gpt-oss, other model. (Flash Lite pinned on Google's API solved this task on 9 Dec: one sample each.)

## 2026-12-09: DeepSeek V4.1 Flash, engine 2 (jev), cache warming off
- DeepSeek V4.1 Flash pinned on freezegun-582 (`runs/tuning/models/deepseek-v4.1-flash/`): **reward 1**, 36 calls,
  $0.0133, 89% of input from cache, 260 s. The first cheap model to solve it through OpenRouter. Policy v0.5.0:
  tier 1 = DeepSeek V4.1 Flash, tier 2 = Hydrogen (two model makers; G12 narrowed to "one API, OpenRouter").
- Engine 2 `jev` (`plugin/src/engines/jev.ts`): asks Jev 1.14 which kind of step comes next (explore / change /
  verify / finish) from the latest tool calls, results and the agent's note, never the task text; change ->
  top tier. Live in Pi (`experiments/engine-jev/`): answers 0.51-0.94 confident, ~$0.00003 a call, usage added
  with `pi.appendUsage` and traced as `engine_usage`. First try failed: classify() needs the catalog entry
  from `findOfType("classifier", ...)`, not just provider and id.
- `harbor_ext/bundled_pi.py` writes Pi's `cacheWarming: "off"` for A, B and Best (Pi's default "idle" can add
  refresh calls; none were seen in our sessions so far).

## 2026-12-09: Level 2 (delegate tool) and the first Best passes
- `plugin/src/delegate.ts` + policy `delegate:` (v0.6.0): the agent can hand a written spec to a fresh Pi
  (`--no-session --no-extensions`, read-only tools for search/review); tier by kind (search 1, review 2,
  edit 1), raised by the floors for paths the spec names; at most 4 per task, 600 s each. Child usage goes
  to `pi.appendUsage` (kind subagent), the trace (`delegate_route`, `delegate_end`) and the receipt.
  Process runner adapted from Pi's MIT example `examples/extensions/subagent/index.ts` (credited in the file).
- Smoke in a container (`experiments/delegate-smoke/`, prompt asked for one delegate): 6 child calls on
  DeepSeek, $0.0017, but 258 s for a small search.
- Best on freezegun-582, policy v0.5.0: rules engine `runs/tuning/p0.5.0-rules/` **reward 1**, 18 calls, 0
  switches, $0.0035 (receipt estimate pinned to Hydrogen $0.0997); jev engine `runs/tuning/p0.5.0-jev/`
  **reward 1**, 28 calls, 3 switches (UP-NO-PROGRESS, DOWN-CALM-AND-PAYS, UP-FAILING-TESTS), $0.1131
  (estimate pinned $0.1768), engine calls $0.00084. One task, one run each.

## 2026-12-09: Tuning set 1 (`tuning/tasks-1.txt`, policy v0.6.0, rules engine; A not run, to save money)
| Task | B (DeepSeek) | Best | Best's receipt: estimate pinned to Hydrogen |
|---|---|---|---|
| macbre__sql-metadata-553 | pass, 51 calls, $0.016 | pass, 44 calls (36 Hydrogen), $0.314, 3 switches | $0.395 |
| pallets__click-3239 | infra: EnvironmentStartTimeoutError (no call made; rerun) | pass, 37 calls (25 Hydrogen), $0.234 | $0.346 |
| gidgethub__gidgethub-225 | pass, 23 calls, $0.016 | pass, 37 calls (13 Hydrogen), $0.164 | $0.327 |
- Image pulls before timing: 516, 600, 631 s (`runs/tuning/set1-pulls.txt`).
- Best passes 3 of 3 but costs 10-20x B; B passes 2 of 2. Where Best's money went: UP-NO-PROGRESS (6 calls with no
  file changed) fires during normal exploration. B's first edit came at call 38 (sql-metadata) and 15 (gidgethub),
  so 6 calls is too few. In click, the rules engine's first-call advice ("task text mentions a hard kind of work",
  confidence 0.6 = the bar) started the task on Hydrogen.
- OpenRouter spend so far: $1.27 of $10.

## 2026-12-09: Tuning set 1 again, policy v0.7.0 (rules engine)
| Task | B (DeepSeek) | Best v0.6.0 | Best v0.7.0 | Best v0.7.0 receipt: estimate pinned to Hydrogen |
|---|---|---|---|---|
| sql-metadata-553 | pass $0.016 | pass $0.314 | pass $0.088 (9 of 44 calls on Hydrogen) | $0.401 |
| click-3239 | pass $0.027 (rerun, `runs/tuning/set1-rerun/`) | pass $0.234 | pass $0.277 (21 of 51; 6 switches) | $0.494 |
| gidgethub-225 | pass $0.016 | pass $0.164 | pass $0.068 (8 of 25) | $0.165 |
- v0.7.0 cut Best's cost on 2 of 3 tasks. Still 3-10x B, which passes all 3. What moves Best up now:
  UP-FAILED-COMMANDS (2 failed commands) at calls 4, 17, 18; in click, up and down 3 times each.
- Spend so far $1.73 of $10. Evidence: `runs/tuning/set1-p0.7.0/`.

## 2026-12-10: Final-rubric fixes (plugin 0.3.0, policy 0.8.0)
- Every decision records stay vs switch for each other tier (`estimates`); each switch records what it loses
  (`switchLoses`: warm cache tokens, other models' thinking blocks Pi drops). A policy without floors is refused (G9);
  sub-task and engine spend count toward the budget (G13); the latency target is measured and reported (G8).
- **OpenRouter serves DeepSeek from several hosts at different prices** (0.89x–2.10x list per host, 1.17x overall over
  313 calls; Hydrogen exactly list) and keeps a session on one host (292 of 293 calls). `experiments/openrouter-hosts/`.
- **A switch back to a model used earlier reads its last prompt from cache** (DeepSeek: 44,224 of 49,229 tokens). The
  estimator now prices that: switch estimates 0.60x -> 0.91x of actual (median, 20 switches). `experiments/estimate-check/`.
- Results script `scripts/make_results.py` (matches Harbor's cost to the cent on tuning set 1); check run
  `runs/tuning/check-p0.8.0/` (pass, $0.042, 1 switch).

- **Hydrogen on Google's free tier checked again (10 Dec, ~16:50 UTC), to stretch the $7.37:** the key reaches
  `gemini-4-hydrogen`, but two test calls both got 503 "high demand". Its free limits are 5 requests/min and 20/day
  (P0.2), about one A task a day, worth ~$0.15/day. Mixing it with OpenRouter inside a session would break: a move
  into Google's API needs the thought signatures Pi strips (F1), a free-tier 429 ends the session (G10), and the
  cache restarts on each API change. Not used.

## 2026-12-10: Best's engine is `rules` (P4.7)
- The only head-to-head: freezegun-582, policy v0.5.0, one run each. rules: pass, $0.0035, 18 calls, all on tier 1.
  jev: pass, $0.1131 ($0.00084 of it engine calls), 28 calls, 18 on tier 2 (`runs/tuning/p0.5.0-rules/`, `p0.5.0-jev/`).
- jev's steps up came from the trouble rules (UP-NO-PROGRESS at call 6, a v0.5.0 rule fixed in v0.7.0;
  UP-FAILING-TESTS at call 17), not from its advice; its advice took it down once (call 13). So the gap is mostly
  how the two sessions went, not the engine.
- Chosen: rules. Same outcome, no model call to pay for or wait on, and each decision traces to a rule alone.
  jev was not run on tuning set 1, to keep the budget for the held-out runs: one task, one run each, so this
  rests on cost and simplicity, not on a measured pass-rate difference.

## 2026-12-10: Routed model = answering model, re-checked
- `scripts/check_routing_matches.py` reported 26 mismatches in 534 decisions: the script paired decision N with
  answer N, which drifts when a call fails (Pi saves the failed answer; the router counts the retry, not the failure)
  and after a compaction (callIndex drops). Paired in order instead: 537 routed requests, 24 traces, 0 mismatches
  (DESIGN.md §7). The routing was never wrong.

## 2026-12-11: Why A failed gidgethub-225 (both runs)
- Both A runs fixed the crash but wrote `f"{message}: {errors!r}"`, copying the `repr(...)` style of the code
  below it. `!r` adds quotes; the hidden test `test_422_errors_as_string` checks the exact text, so it failed
  (1 failed, 56 passed; `verifier/test-stdout.txt` in `runs/tuning/cap-check/A/`, `parallel-check/A/`).
  The bug report says nothing about the message's format.
- B and Best wrote `f"{message}: {errors}"` and passed. In Best (`parallel-check/Best/`) Hydrogen wrote that fix
  (call 16; calls 1-8 on DeepSeek, 9-18 on Hydrogen). So it was a formatting choice, not a gap in Hydrogen's
  ability; 2 runs on 1 task support no claim that the strong model alone fails tasks.

## 2026-12-11: Practice run before the held-out runs (`runs/tuning/preflight/`)
- Held-out pipeline (`run_heldout.sh`, commit 05d3ebc) on gidgethub-225 with the spend cap set low on purpose
  (`SPEND_CAP_USD=0.10`): first Harbor runs of plugin 0.3.1 and of the spend cap (added after the last tuning run).
- Plugin 0.3.1 loaded. The cap stopped A at $0.1160 (fail) and Best at $0.1102 (pass: its fix was already in place,
  so the verifier passed it; G18). B passed at $0.0130, under the cap. A run can pass the cap by one call (checked
  after each call). make_results.py named both capped runs. Budget after: $7.13, held-out cap $0.65.

## 2026-12-11: Held-out runs (`runs/heldout/`, tag `heldout-freeze` = 4028869)
- 15 runs, 12:55–14:01 UTC, spend cap $0.65 per run; no infrastructure rerun, no 402 or 429; one run capped (A,
  hermes-webui). $3.36 spent. B 4/5 ($0.15), A 2/5 ($2.24), Best 2/5 ($0.97); 0 routing mismatches in 188 requests.
- Found after the runs: B ran DeepSeek at high thinking (Pi raises its default, medium, which DeepSeek lacks), Best's
  tier 1 at low (KNOWN_GAPS G21). The agent never used the `delegate` tool in a Harbor run (G22).
- Why Best lost to B on two tasks: FAILURES.md F3, F4. Nothing was rerun or changed after the runs.

## 2026-12-12: Checks after the runs (no rerun, nothing in the plugin changed)
- Harbor's reference solution (no model) on ytmusicapi: reward 0, the same 3 live-network tests fail as for A, B and Best
  (`experiments/oracle-ytmusicapi/`). No configuration could pass that task in our container (KNOWN_GAPS G23).
- Paid against list price (RESULTS.md, new table): B paid 2.02x list (DeepSeek's host), Best 1.06x, A 1.00x. At list
  prices Best cost 12.1x B, not 6.3x.
- **Found by an independent review of the run files: the task containers have internet access, and agents read the
  maintainers' fix online** in all 4 of B's passes and in Best's copier pass; A never fetched anything (KNOWN_GAPS
  G25; RESULTS.md now lists every such run). Counting only runs that did not see the fix: A 2, Best 1, B 0. The memo
  no longer recommends the cheap model alone. Not rerun.
- Same review: POLICY.md described `UP-NO-PROGRESS` as starting only after the first code change; the code also
  starts it at a passing test run (G26). POLICY.md corrected; code unchanged.

- Same review, second round: the tuning runs had the same lookups (G28); POLICY.md rule 1 now rests on cost, not on the cheap model's tuning passes.
- Round 5 of the review: the engine changed no held-out decision (G30); no difference in DeepSeek's reasoning between B (high) and Best (low) was seen, so the docs no longer blame low thinking (G21).
