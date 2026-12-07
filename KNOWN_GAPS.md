# Known gaps

Every gap we know of, disclosed when found (an undisclosed gap found in grading caps every row at 3).
Append-only; when a gap is closed, mark it closed with the commit that closed it — don't delete it.

| ID | Found | Gap | Effect on results or claims | Status |
|---|---|---|---|---|
| G1 | 2026-12-07 | The shared held-out list (sent by the program team by Friday) is unknown until it arrives: which SWE-rebench tasks, which repositories and which languages. Tuning tasks may not match it. | Rules tuned on one mix may route differently on another. | Open |
| G2 | 2026-12-07 | The brief says a task needs Docker with "at least 4 GB of memory"; the tasks themselves (Harbor Hub manifest, swe-rebench-leaderboard rev 2) ask for 8 GB memory and 16 GB disk (10 tasks: 16 GB memory). We size sandboxes by the task's own request. | None on results if the sandbox gets what the task asks for; a smaller sandbox could fail tasks for reasons unrelated to routing. | Open (disclosed) |
| G3 | 2026-12-07 | Harbor's token and cost totals do not include usage our plugin records separately (judge-engine calls, sub-task children via `pi.appendUsage`) or Pi cache-warming calls (Harbor 0.28.0, `agents/installed/pi.py`). | Using Harbor's totals alone would understate Best's cost. Our results script must add these back (P4.8). | Open |
| G4 | 2026-12-08 | The PC used for runs has a slow internet connection whose speed varies with the time of day (observed 7–8 Dec; NOTES.md). Task images and every model call go over it. | Time figures measured on this PC (wall-clock per task, latency per call) may include network waits a faster machine would not have. Plan: run A, B and Best on the same machine, and time the image pull separately from the task (P1.2 checks whether Harbor allows pulling the image before timing starts). | Open |
