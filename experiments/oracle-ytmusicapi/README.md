# Harbor's reference solution on sigma67__ytmusicapi-909_interface (12 Dec)

`scripts/run_smoke.sh experiments/oracle-ytmusicapi swe-rebench/sigma67__ytmusicapi-909_interface oracle -e docker`:
Harbor's `oracle` agent applies the task's own fix, with no model. Run after the held-out runs, to check whether
the task can be passed in our container; it is not a held-out result and is not in RESULTS.md.

Result: reward 0. The same 3 of 25 target tests fail as in A, B and Best (`test_get_playlist_audiobook` x2,
`test_get_playlist_author`): they call the live YouTube Music service, which answers logged out
(`jobs/*/*/verifier/test-stdout.txt`). So no configuration could have passed this task here.
