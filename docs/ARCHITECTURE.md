# Runtime architecture

## What runs where

The interactive terminal and the controller are separate processes. `src/cli.ts` starts the same installed executable in detached controller mode, redirects diagnostics to a private log and polls snapshots for foreground commands. Each project has one controller lock. The same CLI works on a host reached through SSH. A controller runs its workers on its own machine. It does not distribute work across a fleet.

```text
objective → immutable specification → Omega root planner
                                          ├─ area planner → task graph
                                          └─ area planner → task graph
                                                      ↓
     shared memory ← accepted changes ← serial merge queue
             ↓                              ↑         ↓
    independent Tirion worktrees → checks → review    integration tests
             ↑                                        ↓
             └── clean retry ← reconciler ← failed candidate
                                                      ↓
                                  final checks → verifier → branch + report
```

## Protocol and decisions

1. Preserve the exact submitted text in the session. The root planner derives numbered acceptance criteria before coding. Freeze them once in `SPEC.md`. Compare the session file, state digest and active project mirror on phase transitions and before accepting work. `PLAN.md`, `DECISIONS.md`, `MEMORY.md` and `PROGRESS.md` are mutable views. Each new instruction on a finished session gets a new ID, parent link, version and Git baseline. The digest detects accidental changes. It cannot authenticate a malicious local account that controls all the files.
2. Use Zod for settings, provider results and handoffs. Root planning fans out to at most eight areas. Each sub-planner gets a share of the total task budget and may divide its area into up to six tasks. Empty or oversized decompositions are consolidated into one assignment that retains the audit. A failed planner blocks that area. Dependencies may refer only to earlier tasks or areas, so cycles and unknown references cannot execute.
3. Register each role with `@future-agi/omega-sdk`. `AgentWorkflowRunner` from `omega-core` executes dependency-ready batches with bounded concurrency and synchronous checkpoints. A custom Omega provider uses a real Tirion process per invocation. The workflow, key, prompt and durable receipts are scoped to the session. `FileMemoryStore` from `omega-memory` shares team contracts and accepted change summaries. Scheduling uses a persisted one-shot timestamp in the controller. The foreground terminal can exit independently.
4. Give read-only agents inspection tools. Workers get file editing plus the configured shell policy. Feed prompts through stdin. Validate stream version, process outcome, exit status, sandbox state and the result-file schema. Stream tool actions and public summaries. Reasoning events are ignored. A missing or invalid result fails the invocation. Transient failures have bounded backoff. Every process has a deadline and request budget.
5. Fetch the baseline SHA into a private bare repository, including shallow boundaries. Allocate detached, isolated worktrees with pinned bases and materialize each task commit as `task-ID-ATTEMPT` in the private store. No staging in the developer checkout. Ignore sensitive paths and reject unsafe additions. Require a meaningful patch and a successful check suite before independent review.
6. Persist accepted task IDs in order. Calculate the merged tree with [git merge-tree](https://git-scm.com/docs/git-merge-tree), then use commit-tree to create a two-parent candidate. Check it out and rerun validation. This avoids a working-tree merge that could trigger an unrelated stash failure. A rejected candidate never advances the integration ref. The reconciler receives the failure and earlier patch, then assigns a bounded retry against the new baseline. Repeated errors, exhausted budgets or requests for permission become blockers. Their dependents wait while unrelated tasks continue.
7. Recheck the integrated tree. The verifier maps evidence to every numbered criterion. A missing verdict is blocked. When every planned task has merged and the verifier identifies a concrete gap, one more scoped reconciliation task may run within the remaining budget. It must pass the same checks and review. Final failure or incomplete evidence yields a partial report. Only reviewed, accepted work is delivered to a new local `craft/ID` branch. Inspect its diff before switching branches. No commits are pushed.

## Recovery

`.craft/sessions/ID` contains state, frozen graphs, Omega superstep checkpoints, event records, isolated worktrees, prior patches, merge acceptance records and the reports. State writes use a unique temporary file, flush and rename. The lock identifies the controller PID. Each invocation stores a receipt before the workflow advances. Restoring a checkpoint can replay a sibling node. That node returns its saved receipt if one exists. For incomplete calls, Tirion receives a deterministic session ID and `--resume-existing`. External side effects cannot be made exactly-once.

After candidate validation the controller writes the expected merge SHA, then performs a compare-and-swap on the integration ref. On restart it reconciles the saved candidate with the ref and expected parents. An unexpected head stops the run. Completed worker commits remain part of the graph. Lost terminals can reattach with `craft`. A dead controller needs `craft resume`. There is no boot daemon.

## Boundaries

- Use a dedicated account or disposable VM for unfamiliar repositories. The Git worktree is for change isolation. It does not restrict processes. The Tirion adapter requires its shell sandbox, scopes access to the workspace, fails on approval prompts, disables recursive tool-driven spawning and passes only an allowlisted environment. Set `workerShell false` for file-only coding.
- The validator launches checks through macOS sandbox-exec or Linux bubblewrap with scratch HOME and temp storage, selected tool paths and a minimal environment. Unavailable isolation is a failure. No blanket unsandboxed fallback. The validator blocks network for ordinary tests. Opting into network lets the installation step use outbound connections. Its OS policy does not implement per-registry egress filtering. Tirion receives a separate registry allowlist. Do not include secrets in a checkout, commands, specs or install scripts.
- Dependency copies are private per checkout. Absolute links and unsupported hard links may fail validation. Supply only trusted, compatible dependencies. Generated builds can consume disk, memory and CPU. Concurrency, timeouts, task, request and repair budgets bound the work. Use OS-level quotas for hard resource limits.
- Tirion and the chosen model service receive the relevant project context. Review their data policies. Private histories, prompts and patches stay in the local session directory or Tirion storage. Redaction in reports is best-effort. Inspect artifacts before sharing. Keep `.craft` private and untracked.
- Ctrl+C detaches the client and leaves the controller running. Use `craft stop ID` to interrupt the controller. A session scheduled with `--at` still requires an awake host. Use an SSH host configured to allow detached jobs if the laptop will sleep.
- `craft config sonarProject KEY` enables an exact branch and revision check against SonarQube Cloud. If analysis is missing, inaccessible or stale, completion stays pending or partial. The local controller never uploads the repository. After an independently authorized CI analysis use `craft quality ID` to query the gate again. Historical reports preserve their original status.

## Developer verification

Run `npm ci && npm run check`. Tests use local Git, actual test subprocesses, two kill-and-resume paths, terminal keystrokes, a failing fixture that must be repaired, and controlled approval and gate results. Planner and model responses in deterministic tests are fixtures. Run real authentication separately with `craft doctor`, then test a project in a clean folder.

Export evidence after a real run using `node /path/to/craft/scripts/evidence.mjs ID /new/output/path` from the project root. The export checks merge parents, integration check records and event counts. It regenerates reports with the current formatter and replaces local project and home prefixes. Review the resulting patch and logs before distribution.
