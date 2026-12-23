# Craft · Night Shift

**In progress** · 00h 40m 05s logged · 6 hour target

[Timestamped event log](night-shift.jsonl) · [SonarQube Cloud](https://sonarcloud.io/project/overview?id=ayushshrivastv_Craft) · [GitHub checks](https://github.com/ayushshrivastv/Craft/actions)

Craft is checking for intermittent failures and addressing four terminal theme findings from SonarQube. The maintenance controller runs on a local copy of Craft and uses Craft’s Omega workflows, shared memory and checkpoints. Only run evidence is published to this folder.

| Run | Evidence |
| --- | --- |
| Session | `1797993856599-d81088` |
| First event (UTC) | 2026-12-23T02:44:16.646Z |
| Latest recorded event (UTC) | 2026-12-23T03:24:22.259Z |
| Test baseline | [`f6c68701`](https://github.com/ayushshrivastv/Craft/commit/f6c68701f96d657716f2a7b0c239c91fddcc5e71) · Node v24.24.0 · Omega 1.9.0 |
| Live Tirion assignments | 7 succeeded, 0 failed, 7 session starts |
| Omega tool jobs | 52 results recorded |
| Test rounds | 40 finished, 0 with failures or incomplete checks |
| Individual test executions | 1000 passed, 0 failed, 0 skipped, 0 cancelled |
| Recovery scenarios | 40 rounds confirmed both recovery checks |
| Controller restarts | 0 |
| Last observed main gate | OK on [`9ab54eaa`](https://github.com/ayushshrivastv/Craft/commit/9ab54eaa94d7e1143679a0a3c3bfdd22290ec011) · 13 open findings |

## Changes and handoffs

Omega reads SonarQube findings on `main` and assigns planning, editing and independent review to Tirion. Only the worker can write to the isolated candidate. The verifier checks the reviewed patch with TypeScript, a theme regression test and Biome in a sandbox.

[Pull request #1](https://github.com/ayushshrivastv/Craft/pull/1) · [`22bd5dfd`](https://github.com/ayushshrivastv/Craft/commit/22bd5dfd7e96c6fbee94917d0bacdabb911d0248) · [Candidate checks](https://github.com/ayushshrivastv/Craft/pull/1/checks)

At 2026-12-23T03:22:08.094Z, the SonarQube gate reported **OK**, the GitHub Sonar check reported **success** and CI reported **success**. Decision for [`22bd5dfd`](https://github.com/ayushshrivastv/Craft/commit/22bd5dfd7e96c6fbee94917d0bacdabb911d0248) — **ready for human review**.

The controller holds candidates unless the expected PR head passes SonarQube and CI and the observed main gate is green. All merges are left to the maintainer. The main gate shown here is for the SHA linked above. Each log update triggers its own scan.

## Reliability checks

Each round runs the baseline test suite across varying time zones, concurrency levels and thread pool sizes. The crash tests kill isolated fixture processes and check that Omega restores work without repeating completed tasks. Those tests use controlled model fixtures. Live Tirion sessions are counted separately.

| Recent round | UTC | Time zone | Concurrency | Passed | Failed | Duration |
| ---: | --- | --- | ---: | ---: | ---: | ---: |
| 36 | 03:20:37 | Asia/Kolkata | 1 | 25 | 0 | 55.8s |
| 37 | 03:21:23 | UTC | 2 | 25 | 0 | 45.7s |
| 38 | 03:22:06 | America/Los_Angeles | 3 | 25 | 0 | 42.5s |
| 39 | 03:23:02 | Pacific/Auckland | 1 | 25 | 0 | 54.4s |
| 40 | 03:24:22 | Europe/London | 4 | 25 | 0 | 79.5s |

### Latest Tirion assessment

Through round 21 · concurrent file access in Git and worktrees · **stable**

## Reading the log

Every line contains a UTC timestamp, elapsed seconds and an event. Match `omega.assign` to `omega.result` by agent ID. Patch digests tie the worker, review and checks to the candidate. Test results include SHA-256 fingerprints of local TAP output. Credentials, model transcripts and raw tool output stay private.
