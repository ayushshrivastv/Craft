# Craft

**Describe it. Craft it. Wake up to working software.**

Craft runs a team of software agents in your terminal. Give it one objective in an empty folder or a Git repository. A planner reads the project, sub-planners split up work, and Tirion workers edit independent Git worktrees. Each patch goes through sandboxed checks, a separate review, and a tested integration merge. The result is a local branch and a morning report. You decide when to use it.

## Install

Use Node.js 24 LTS (minimum 22.18), npm, Git 2.38 or later and the [Tirion CLI](https://www.tirioncode.com/reference/getting-started/install/). Local validation requires macOS with `sandbox-exec` or Linux with working `bubblewrap` user namespaces. Install the language tools the target project uses. Run `craft doctor` on each host. This release was exercised on macOS.

The release archive installs directly through npm. The archive uses the proposed scope `@ayushshrivastv`. Registry ownership is unverified and the package has not been published.

```sh
npm install -g ./ayushshrivastv-craft-cli-0.1.0.tgz
craft --version
```

From a source checkout, run `npm ci`, `npm run check` and `npm pack` to create that archive.

## Connect ChatGPT

```sh
craft login --codex
craft doctor
```

This is for an existing, file-backed Codex sign-in with ChatGPT. Tirion uses its [read-only external OAuth file](https://www.tirioncode.com/reference/models/credentials/) route. Craft checks for the file, stores the path in a private Tirion profile and selects an available model. It never parses or copies your sign-in tokens. The default locations are `$CODEX_HOME/auth.json` (otherwise `~/.codex/auth.json`) and `$CRAFT_HOME` (otherwise `~/.config/craft`). Use Codex to refresh expired access.

If you use a keychain-only login or prefer another provider, run `craft login` to open Tirion setup. Choose OpenAI and ChatGPT for a separate subscription sign-in. ChatGPT limits apply to each agent. API keys have separate billing. Craft reports usage returned by Tirion and leaves unreported cost blank. A token count does not determine a subscription balance.

## First project

```sh
mkdir duration-kit && cd duration-kit
craft
```

Paste this into the composer and press Enter.

> Create a small dependency-free ESM library. In parse.mjs implement parseMilliseconds for positive integers ending in ms or s. In format.mjs implement displayMilliseconds, using s for exact seconds and ms otherwise. Reject invalid values. Give each module its own node:test file. Use node --test.

In a Git repository start at its root. Craft takes the committed HEAD, preserves staged, unstaged and untracked files, and keeps its data under `.craft/`. A nonempty project needs a baseline commit. Use `/file instructions.md` to load text into the prompt, or `craft run --file instructions.md`. Files must be inside the workspace. Never attach credentials.

| In the terminal | Action |
| --- | --- |
| Enter · Ctrl+J | Submit or insert a newline |
| ↑ ↓ · Ctrl+A/E | Navigate text and history or move to line boundaries |
| Tab · ↑ ↓ · Enter | Select an agent, move between siblings and expand tools, changes and checks |
| Esc · Page Up/Down | Close details or scroll |
| Ctrl+P | Open the command palette |
| /plan · /new · /sessions | Switch Plan/Build, start fresh or browse runs |
| /runtime | Inspect Omega checkpoints, Tirion tool calls and the Git merge queue |
| /logs · /report | Inspect the event stream or verification summary |
| Ctrl+C · /stop · /resume | Detach, request a checkpointed stop, or resume the open run |

The expandable tree sits between your objective and the answer. Activity consists of tool names, observed results and public summaries. A check beside an agent means that invocation returned successfully. A task is integrated only after a validated merge. A follow-up in a finished conversation creates a linked specification revision against the preceding integration commit. Use `/new` to start again from the workspace HEAD.

## Run unattended

```sh
craft init
craft plan "Inspect the existing CLI and propose fixes for invalid flags"
craft run --workers 2 --minutes 480 --timeout 1200 --detach \
  --check 'node --test' "Repair the flag parser and add regression tests"
craft status
craft runtime
craft agents
craft logs
craft sessions
craft report
craft report --json
```

An explicit `--check` replaces auto-discovery. Repeat it for build, lint and test gates. With no commands, Craft looks for supported Node/Bun scripts, Node tests, pytest, Go or Cargo tests. Supply checks for other tools. A missing check blocks acceptance. In a monorepo use a scoped command such as `--check 'cd packages/opencode && bun test test/cli/tui/transcript.test.ts'`. The supervisor requires each patch to pass on its own and in combination.

Schedule a single start with `--at 2027-01-15T22:00:00Z` using a future timestamp. Keep the host awake. The wall-clock budget is a maximum including time spent stopped after the run starts. Extend an interrupted session with `craft resume ID --minutes 600 --detach`. For a server, install and authenticate on that server, then use normal SSH.

```sh
ssh -t devbox 'cd /srv/my-project && craft'
ssh devbox 'cd /srv/my-project && craft status'
ssh devbox 'cd /srv/my-project && craft resume --detach'
```

Reopening `craft` attaches to a live controller. `craft resume ID` follows its events or recovers the session. The server must allow detached processes after logout. SSH does not forward provider credentials. Each project has one controller on one host.

## Controls and delivery

```sh
craft config
craft config concurrency 3
craft config retries 2
craft config theme dark
craft config workerShell false
craft config checks '["npm run build","npm test"]'
```

Use `--provider` and `--model` for Tirion profiles, or save them with `craft config`. Settings are snapshotted at session creation. The defaults allow three concurrent workers, 18 tasks, two repair attempts, 35 requests per invocation, a 900-second process timeout and an eight-hour run. `--network` permits package installation traffic and supported Tirion registry access. By default leave it off. Read the [execution boundaries](docs/ARCHITECTURE.md) before enabling network or loading dependencies.

Use the branch printed by `craft status`. Review it with `git log --oneline craft/ID` and, for an existing checkout, `git diff HEAD...craft/ID`. Run `git switch craft/ID` only when ready. Craft never pushes, deploys or changes your current branch. It can deliver a partial branch with independently verified changes. Read the remaining blockers in `.craft/sessions/ID/REPORT.md`. Status `completed` requires all tasks merged, all requirements verified, passing final checks and any configured quality gate.

## Engineering notes

- [Architecture, permissions and recovery](docs/ARCHITECTURE.md)
- [References and implementation decisions](docs/RESEARCH.md)
- [NightShift evidence, quality gate and demo script](docs/NIGHTSHIFT.md)
- [Project examples](examples/OBJECTIVES.md)

**AI tooling disclosure.** Tirion generated the initial implementations of the terminal renderer, Git worktree and integration layer, sandboxed validation, reporting and several tests. OpenAI Codex assisted with planning, research, the control plane, Omega and Tirion integration, revisions, testing, documentation and packaging. Runtime agents use Tirion via Omega. [OpenCode](https://github.com/anomalyco/opencode) supplied the terminal palette and layout reference. See [NOTICE](NOTICE) and [MIT license](LICENSE).
