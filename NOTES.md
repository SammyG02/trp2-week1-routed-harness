# Working notes and decision log

Dated, append-only. Facts here are either **verified** (with how) or marked **unverified**. Nothing unverified goes into graded documents.

## 2026-12-07 (Mon)

### Verified
- Pi package `@earendil-works/pi-coding-agent` latest = **1.8.0**, requires node >=22.19.0. *How:* `npm view` on 2026-12-07.
- Harbor (PyPI `harbor`) latest = **0.28.0**, requires python >=3.12; extras `daytona`, `modal`, `e2b` exist. *How:* PyPI JSON API on 2026-12-07.
- The tenx documents were updated on 2026-12-07 (only configs A, B, Best on a shared held-out list; deadlines 20:00 UTC). *How:* compared old vs updated .docx text.

### From documentation, still to confirm in our own runs
- Pi `pi.registerVirtualModel(...)` with `route(request, ctx)` runs before every provider request (Pi docs, virtual-models page).
- Whether `pi.setModel()` during an agent run reaches the next LLM call — third-party code says no; test P1.4.
- Harbor's built-in `pi` agent runs `pi --print --mode json` and records input/cache/output tokens + cost (Harbor source `agents/installed/pi.py`).
- `ibragim-badertdinov/swe-rebench-07-2026` has 111 tasks in Go, Java, Python, Rust, TypeScript (Harbor hub page).

### Not used as a source
- LangChain video "How to Build a Model Router in the Harness": not used as evidence (its thread count differs from the brief's). Cited at most as prior work, after checking the written post.

### Decisions
- Dev environment: GitHub Codespace (container; Pi never runs on the Windows host).
- Benchmark runs: Daytona sandboxes (fallbacks Modal, E2B).
- Engine 1: no-LLM rules. Engine 2: cheap hosted LLM judge.
- Repo created **private**; visibility to be changed once tenx confirms grader access (P0.3).
- **Pending:** API budget mode and model pool (P1.8), after measuring one real task.

### Open questions for tenx (P0.3)
- How many held-out ids, and when on Friday does the list arrive?
- Repo public or private? How does the grader get access?
- Is the Monday Sim Hours sitting still happening?
