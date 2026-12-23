# NightShift submission kit

## Submission draft

Craft lets developers hand a software objective to a team in their terminal. An Omega workflow turns the locked request into independent work areas. Tirion agents edit private Git worktrees while the developer can inspect each worker’s actions in the conversation. A separate reviewer examines every passing patch. A serial merge queue validates the combined tree and sends regressions to a reconciler. The morning report links each requirement to evidence or a blocker. A durable record of agent results and Git changes lets the controller recover after a crash.

## Evidence checklist

- [x] Source, MIT license, OpenCode attribution, package manifest and installation guide.
- [x] Tirion development sessions for terminal rendering, validation, Git integration and reporting. Keep raw developer histories private. Share the reviewed metadata export.
- [x] Real Omega/Tirion greenfield run with parallel workers. A separate recovery demonstration preserves a first merge through a forced termination. The resulting duration library passes eight tests.
- [x] Existing-repository repair. OpenCode’s floating ghostty-web reference changed upstream. The pinned dependency and lockfile passed a fresh filtered frozen install and 128 selected tests.
- [x] Local deterministic tests cover rejected checks, repair, approval holds, mid-wave interruption, merge recovery and specification edits. These fixtures do not count as live model evidence.
- [ ] Verify an uninterrupted six-hour window in genuine activity logs. A scheduled budget or idle time is insufficient.
- [ ] Obtain authorization for a public licensed repository and any registry release.
- [ ] Configure SonarQube Cloud and verify the unchanged quality gate on the public main branch.
- [x] Record the terminal demo, a separate 22-second product ad and a continuous LogKit run.
- [ ] Review the evidence, submit the feedback form and obtain approval to submit the entry.

## Cloud setup

[Craft on SonarQube Cloud](https://sonarcloud.io/dashboard?id=ayushshrivastv_Craft&branch=main) uses the GitHub app’s automatic analysis. The app scans pushes to `main`. Keep the required quality gate unchanged. Sonar [supports one analysis method at a time](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/ci-based-analysis/overview-of-integrated-cis).

Set the GitHub Actions repository variable `SONAR_PROJECT_KEY` to the public project key. Craft uses `ayushshrivastv_Craft`. The workflow runs the tests and collects local coverage separately. It then calls Craft’s quality check to look up the analysis for the full commit SHA on `main` and query its gate by analysis ID. Only `OK` passes. If the project key is missing, the result fails, or no matching verdict arrives within ten minutes, the check fails. Public results require no token.

## Video guide

The uncut terminal MP4 preserves the entire foreground terminal at normal speed. The three-minute demo uses the same LogKit session, a second view of its activity, commands inspecting the saved records, and a separately identified OpenCode run. An additional 22-second cut is designed for sharing. All three keep the terminal unobstructed.

| Time in demo | What to inspect |
| --- | --- |
| 0:00–0:25 | Start Craft, give it the LogKit objective and watch it assign two tasks. |
| 0:25–0:46 | Use `/runtime` to see Omega coordinate workflow stages and record checkpoints. Inspect Tirion tool calls in `craft logs`. |
| 0:46–1:06 | Compare the worker start times and their isolated Git worktrees. |
| 1:06–1:37 | Follow the rejected path test through repair and a second review. |
| 1:37–2:13 | See the forced controller interruption, inspect the queued change and resume the session. |
| 2:13–2:37 | Inspect the delivery branch, try both functions and run all nine tests. |
| 2:37–3:00 | Check the separate OpenCode maintenance result, including follow-up corrections, and return to LogKit. |

Keep the [official rules](https://www.wemakedevs.org/hackathons/nightshift/rules) and [FAQ](https://www.wemakedevs.org/hackathons/nightshift#faq) alongside the recording checklist. Do not combine runs or count simultaneous agent time toward elapsed hours.
