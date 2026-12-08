# Admission results

The world and all three scenarios are saved in Sim Hours as drafts on our project. The scenarios
were loaded over Sim Hours' MCP connection with `scenario_save_draft`, the Author page's "Save as
draft", which compiles the files and saves nothing unless they compile. All three compiled with no
warnings. The files are in `interim/world/`.

World: `software/copperline-pi-routing-q7k2` 1.0.0,
sha256:4444a34b0c44cad5c8672a2339257cdb4d56d032505d5f30ed5270615d9da9ff. The project checklist shows
it compiles, is in the software domain, has observability, and has 8 components (6 required).

| Scenario | Version | Hash (sha256) | Compiles | Admission |
|---|---|---|---|---|
| S1 `copperline-q7k2-floor-not-read` | 0.1.1 | 4c251759b684764c0228bd1d952e939cac9f8b6ac9323ae58677f9bdc3c3b9e6 | yes, no warnings | **not checked yet** (see below) |
| S2 `copperline-q7k2-quota-not-billing` | 0.1.1 | d2f5de93d76acbbf44ad796ed317becfa237dc13b884ca4d33ca8e6b4c306049 | yes, no warnings | **not checked yet** |
| S3 `copperline-q7k2-phantom-spend` | 0.1.1 | 71ccef59c6acae3b4e1809080a94aeb4189f4491957268503ab9dad2340633f9 | yes, no warnings | **not checked yet** |

## Why there is no result yet (8 Dec, evening UTC)

- The project page's **Check** button, once per scenario, showed "Checking…" and then **HTTP 504**
  (gateway timeout). All three still read "not checked".
- Sim Hours' `scenario_check` over MCP answered twice: `admission_busy` ("an admission is already
  running; try again shortly").
- Other trainees reported the same 504 on the course Slack. The lead tutor answered that they are
  looking into it.

This file will be updated with each scenario's result as soon as admission runs. If a scenario is
rejected, we fix it from admission's reasons and save a new version before the interim deadline,
then update the files in `interim/world/`, this table and PREDICTIONS.md together.
