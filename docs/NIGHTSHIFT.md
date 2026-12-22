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

Import the authorized GitHub repository into SonarQube Cloud. Select CI-based analysis and keep the required quality gate unchanged. Store its token as the GitHub Actions secret `SONAR_TOKEN` and set variables `SONAR_ORGANIZATION` and `SONAR_PROJECT_KEY`. The [official scan action](https://github.com/SonarSource/sonarqube-scan-action) reads `sonar-project.properties` and the LCOV file. The main-branch workflow fails if configuration is absent and waits for the gate. Verify that the analysis revision is the submitted main commit. Keep a link to the analysis. The local test suite cannot prove a Cloud result.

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
