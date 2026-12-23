# Craft · Night Shift

**Finished** · 06h 00m 24s logged · 6 hour target

[Timestamped event log](night-shift.jsonl) · [SonarQube Cloud](https://sonarcloud.io/project/overview?id=ayushshrivastv_Craft) · [GitHub checks](https://github.com/ayushshrivastv/Craft/actions)

Craft is checking for intermittent failures and addressing four terminal theme findings from SonarQube. The maintenance controller runs on a local copy of Craft and uses Craft’s Omega workflows, shared memory and checkpoints. Only run evidence is published to this folder.

| Run | Evidence |
| --- | --- |
| Session | `1797993856599-d81088` |
| First event (UTC) | 2026-12-23T02:44:16.646Z |
| Latest recorded event (UTC) | 2026-12-23T08:44:41.421Z |
| Test baseline | [`f6c68701`](https://github.com/ayushshrivastv/Craft/commit/f6c68701f96d657716f2a7b0c239c91fddcc5e71) · Node v24.24.0 · Omega 1.9.0 |
| Live Tirion assignments | 24 succeeded, 0 failed, 24 session starts |
| Omega tool jobs | 513 results recorded |
| Test rounds | 438 finished, 0 with failures or incomplete checks |
| Individual test executions | 10950 passed, 0 failed, 0 skipped, 0 cancelled |
| Recovery scenarios | 438 rounds confirmed both recovery checks |
| Controller restarts | 0 |
| Last observed main gate | OK on [`ec1b0ea1`](https://github.com/ayushshrivastv/Craft/commit/ec1b0ea1bc67f6dae4f66bc0f442a269a3816944) · 13 open findings |

## Changes and handoffs

Omega reads SonarQube findings on `main` and assigns planning, editing and independent review to Tirion. Only the worker can write to the isolated candidate. The verifier checks the reviewed patch with TypeScript, a theme regression test and Biome in a sandbox.

[Pull request #1](https://github.com/ayushshrivastv/Craft/pull/1) · [`22bd5dfd`](https://github.com/ayushshrivastv/Craft/commit/22bd5dfd7e96c6fbee94917d0bacdabb911d0248) · [Candidate checks](https://github.com/ayushshrivastv/Craft/pull/1/checks)

At 2026-12-23T08:44:25.160Z, the SonarQube gate reported **OK**, the GitHub Sonar check reported **success** and CI reported **success**. Decision for [`22bd5dfd`](https://github.com/ayushshrivastv/Craft/commit/22bd5dfd7e96c6fbee94917d0bacdabb911d0248) — **ready for human review**.

The controller holds candidates unless the expected PR head passes SonarQube and CI and the observed main gate is green. All merges are left to the maintainer. The main gate shown here is for the SHA linked above. Each log update triggers its own scan.

## Reliability checks

Each round runs the baseline test suite across varying time zones, concurrency levels and thread pool sizes. The crash tests kill isolated fixture processes and check that Omega restores work without repeating completed tasks. Those tests use controlled model fixtures. Live Tirion sessions are counted separately.

| Recent round | UTC | Time zone | Concurrency | Passed | Failed | Duration |
| ---: | --- | --- | ---: | ---: | ---: | ---: |
| 434 | 08:41:28 | America/New_York | 1 | 25 | 0 | 51.2s |
| 435 | 08:42:08 | Asia/Kolkata | 4 | 25 | 0 | 39.8s |
| 436 | 08:42:58 | UTC | 1 | 25 | 0 | 50.0s |
| 437 | 08:43:42 | America/Los_Angeles | 2 | 25 | 0 | 44.0s |
| 438 | 08:44:21 | Pacific/Auckland | 3 | 25 | 0 | 39.3s |

### Latest Tirion assessment

Through round 438 · overall reliability, unresolved findings and morning handoff · **stable**

## Morning handoff

Logged 06h 00m 24s. Review the candidate and its current checks before merging.
0 test rounds require attention. Craft performed no merges.

## Reading the log

Every line contains a UTC timestamp, elapsed seconds and an event. Match `omega.assign` to `omega.result` by agent ID. Patch digests tie the worker, review and checks to the candidate. Test results include SHA-256 fingerprints of local TAP output. Credentials, model transcripts and raw tool output stay private.
