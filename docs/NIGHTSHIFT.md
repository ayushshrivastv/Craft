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
- [ ] Record the video, review the evidence, submit the feedback form and obtain approval to submit the entry.

## Cloud setup

Import the authorized GitHub repository into SonarQube Cloud. Select CI-based analysis and keep the required quality gate unchanged. Store its token as the GitHub Actions secret `SONAR_TOKEN` and set variables `SONAR_ORGANIZATION` and `SONAR_PROJECT_KEY`. The [official scan action](https://github.com/SonarSource/sonarqube-scan-action) reads `sonar-project.properties` and the LCOV file. The main-branch workflow fails if configuration is absent and waits for the gate. Verify that the analysis revision is the submitted main commit. Keep a link to the analysis. The local test suite cannot prove a Cloud result.

## Three-minute recording plan

| Time | Screen and narration |
| --- | --- |
| 0:00–0:18 | Show the installed `craft` binary and `craft doctor`. Introduce the single objective in the terminal. Hide sign-in details. |
| 0:18–0:43 | Submit it. Expand the planner and one child. Point out the locked specification and the tool events. |
| 0:43–1:05 | Show two workers with overlapping timestamps and separate directories. Inspect a patch and its test result. |
| 1:05–1:32 | In a separate disposable project show the first accepted merge, terminate the controller, then run `craft resume ID`. Compare the pre-crash SHA and queue with the recovered log. |
| 1:32–1:55 | Run the generated library tests. Show both merge parents and the OpenCode dependency repair. |
| 1:55–2:20 | Show the real overnight timeline with start, end, checkpoints and no intervening approvals. Use a recorded time lapse and label it. |
| 2:20–2:42 | Open `/report` and show requirements, blockers, check results and the delivered branch. |
| 2:42–3:00 | Show Tirion development evidence and the passing main-branch Cloud analysis only after it exists. Close on the repository link. |

Keep the [official rules](https://www.wemakedevs.org/hackathons/nightshift/rules) and [FAQ](https://www.wemakedevs.org/hackathons/nightshift#faq) alongside the recording checklist. Do not combine runs or count simultaneous agent time toward elapsed hours.
