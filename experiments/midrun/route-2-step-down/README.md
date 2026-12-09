# Step down Hydrogen -> Flash Lite, both through OpenRouter (9 Dec 2026)

Why: in `runs/tuning/p0.3.0/Best/` (policy v0.3.0, Flash Lite on Google's own API, Hydrogen through
OpenRouter) the step down at call 13 ended the task: Google answered 400 "Function call is missing a
thought_signature". Pi replays another model's tool calls to Google without a signature
(pi-ai `dist/api/google-shared.js`, the toolCall branch: the signature is kept only for the same
provider and model), and Google requires one on earlier function calls of a Gemini 3-class model.

Test: same made-up task as `../route-1/`, test policy `policy.yaml` (both tiers through OpenRouter,
start on tier 2, step down after 1 calm call, floor path that never matches).

| Call | Model | Rule | Tools |
|---|---|---|---|
| 0 | gemini-4-hydrogen | START-TIER | bash, bash |
| 1 | gemini-3.5-flash-lite | DOWN-CALM-AND-PAYS | read, read |
| 2-4 | gemini-3.5-flash-lite | none | edit, bash, done |

Result: solved (`fix.diff`), 5 calls, 1 switch, $0.0054. The step down after another model's tool
calls works when both models go through the same API (OpenRouter).
