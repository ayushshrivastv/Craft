# Craft · Night Shift

**In progress** · 03h 42m 00s logged · 6 hour target

[Timestamped event log](night-shift.jsonl) · [SonarQube Cloud](https://sonarcloud.io/project/overview?id=ayushshrivastv_Craft) · [GitHub checks](https://github.com/ayushshrivastv/Craft/actions)

Craft is checking for intermittent failures and addressing four terminal theme findings from SonarQube. The maintenance controller runs on a local copy of Craft and uses Craft’s Omega workflows, shared memory and checkpoints. Only run evidence is published to this folder.

| Run | Evidence |
| --- | --- |
| Session | `1797993856599-d81088` |
| First event (UTC) | 2026-12-23T02:44:16.646Z |
| Latest recorded event (UTC) | 2026-12-23T06:26:17.322Z |
| Test baseline | [`f6c68701`](https://github.com/ayushshrivastv/Craft/commit/f6c68701f96d657716f2a7b0c239c91fddcc5e71) · Node v24.24.0 · Omega 1.9.0 |
| Live Tirion assignments | 16 succeeded, 0 failed, 16 session starts |
| Omega tool jobs | 305 results recorded |
| Test rounds | 258 finished, 0 with failures or incomplete checks |
| Individual test executions | 6450 passed, 0 failed, 0 skipped, 0 cancelled |
| Recovery scenarios | 258 rounds confirmed both recovery checks |
| Controller restarts | 0 |
| Last observed main gate | OK on [`e364cc88`](https://github.com/ayushshrivastv/Craft/commit/e364cc8826a20b0adcbc0720eab9ccb98d0358bc) · 13 open findings |

## Changes and handoffs

Omega reads SonarQube findings on `main` and assigns planning, editing and independent review to Tirion. Only the worker can write to the isolated candidate. The verifier checks the reviewed patch with TypeScript, a theme regression test and Biome in a sandbox.

[Pull request #1](https://github.com/ayushshrivastv/Craft/pull/1) · [`22bd5dfd`](https://github.com/ayushshrivastv/Craft/commit/22bd5dfd7e96c6fbee94917d0bacdabb911d0248) · [Candidate checks](https://github.com/ayushshrivastv/Craft/pull/1/checks)

At 2026-12-23T06:19:40.635Z, the SonarQube gate reported **OK**, the GitHub Sonar check reported **success** and CI reported **success**. Decision for [`22bd5dfd`](https://github.com/ayushshrivastv/Craft/commit/22bd5dfd7e96c6fbee94917d0bacdabb911d0248) — **ready for human review**.

The controller holds candidates unless the expected PR head passes SonarQube and CI and the observed main gate is green. All merges are left to the maintainer. The main gate shown here is for the SHA linked above. Each log update triggers its own scan.

## Reliability checks

Each round runs the baseline test suite across varying time zones, concurrency levels and thread pool sizes. The crash tests kill isolated fixture processes and check that Omega restores work without repeating completed tasks. Those tests use controlled model fixtures. Live Tirion sessions are counted separately.

| Recent round | UTC | Time zone | Concurrency | Passed | Failed | Duration |
| ---: | --- | --- | ---: | ---: | ---: | ---: |
| 254 | 06:23:23 | UTC | 1 | 25 | 0 | 50.1s |
| 255 | 06:24:03 | America/Los_Angeles | 4 | 25 | 0 | 38.3s |
| 256 | 06:24:52 | Pacific/Auckland | 1 | 25 | 0 | 49.6s |
| 257 | 06:25:37 | Europe/London | 2 | 25 | 0 | 44.7s |
| 258 | 06:26:17 | Asia/Kathmandu | 3 | 25 | 0 | 39.4s |

### Latest Tirion assessment

Through round 243 · sandbox enforcement and controlled fixtures · **stable**

## Reading the log

Every line contains a UTC timestamp, elapsed seconds and an event. Match `omega.assign` to `omega.result` by agent ID. Patch digests tie the worker, review and checks to the candidate. Test results include SHA-256 fingerprints of local TAP output. Credentials, model transcripts and raw tool output stay private.
