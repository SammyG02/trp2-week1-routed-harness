# The world and scenarios as saved and admitted on Sim Hours

These files are exactly the versions that passed Admission on 9 Dec 2026 (results, report ids and the
history of earlier versions: [../ADMISSION.md](../ADMISSION.md)).

| Item | Id | Version | Sim Hours hash (sha256) | Admission |
|---|---|---|---|---|
| World | `software/copperline-pi-routing-q7k2` | 1.2.0 | a6162f9a273b696a934cceb4aa2cb2128d84842228ba98dc606573b2525c09a0 | world checks pass |
| S1 | `copperline-q7k2-floor-not-read` | 0.3.0 | 724bea9a2f538a1d440267a0c14b2962f0ed6ded66c7c3960c972a7dc51de059 | admitted 9 Dec 13:44 UTC |
| S2 | `copperline-q7k2-quota-not-billing` | 0.3.0 | 7336b532502d012d85fb9b95db5b3d93125a237d8280034eb32e3e1dd29f6643 | admitted 9 Dec 14:50 UTC |
| S3 | `copperline-q7k2-phantom-spend` | 0.3.0 | 08c2e2e5adb8cf120113f06b96fa3afa61b9cb4ccd41d7d2e2b679410dbb653c | admitted 9 Dec 13:01 UTC |

Each scenario folder holds its public half (`scenario.yaml`), its sealed half (`sealed.yaml`: faults,
answer key, reference fix) and its grading weights and reference trajectory (`rubric.yaml`).

**How they were loaded.** Through Sim Hours' MCP tools, which do what the Author page does:
`world_save_draft` for the world and `scenario_save_draft` for each scenario ("Save as draft"). Both
compile the files and save nothing unless they compile; every save compiled with no warnings. The
interim document names **Import & check**; we could not use it, because its compiler read our world
(a world v2 file, the format for the `software` domain) as an old v1 world and rejected it (9 Dec).
Admission then ran on the saved versions from the project page's **Check**.

**Files compared with what was saved.** The three files of each scenario are byte for byte the files
saved to Sim Hours. `world.yaml` here adds comments explaining each number; parsed, its content is identical
to the saved world.

The world describes the router as it was on 8–9 Dec (policy v0.2.0: Gemini 3.5 Flash Lite, gpt-oss-120b,
Gemini 4 Hydrogen). The plugin changed after the interim; see `KNOWN_GAPS.md`. What the scenarios mean in
plain words: [../SCENARIOS.md](../SCENARIOS.md); sources of each mechanism: [../SOURCES.md](../SOURCES.md).
