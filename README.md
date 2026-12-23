<p align="center">
  <a href="https://github.com/ayushshrivastv/Craft">
    <img src=".github/assets/craft.svg" width="92" alt="Craft" />
  </a>
</p>
<p align="center"><strong>Craft</strong> runs a team of coding agents in your terminal.</p>
<p align="center">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-0E54C6?style=flat-square" /></a>
  <a href="package.json"><img alt="Node.js 22.18 or newer" src="https://img.shields.io/badge/Node.js-22.18%2B-0E54C6?style=flat-square" /></a>
  <a href="#installation"><img alt="macOS and Linux" src="https://img.shields.io/badge/platform-macOS%20%7C%20Linux-0E54C6?style=flat-square" /></a>
  <a href="https://github.com/future-agi/omega"><img alt="Omega runtime" src="https://img.shields.io/badge/runtime-Omega-0E54C6?style=flat-square" /></a>
  <a href="https://www.tirioncode.com/reference/automate/headless/"><img alt="Tirion coding agent" src="https://img.shields.io/badge/agent-Tirion-0E54C6?style=flat-square" /></a>
  <a href="https://sonarcloud.io/project/overview?id=ayushshrivastv_Craft"><img alt="SonarQube quality gate on main" src="https://img.shields.io/sonar/quality_gate/ayushshrivastv_Craft/main?server=https%3A%2F%2Fsonarcloud.io&amp;label=SonarQube&amp;style=flat-square" /></a>
  <a href="https://www.npmjs.com/package/@ayushshrivastv/craft-cli"><img alt="Craft CLI on npm" src="https://img.shields.io/npm/v/@ayushshrivastv/craft-cli?style=flat-square&amp;color=0E54C6" /></a>
</p>
<p align="center">
  <a href="#installation">Installation</a> ·
  <a href="#first-run">First run</a> ·
  <a href="#agents">Agents</a> ·
  <a href="#omega-tirion-and-sonarqube">Omega, Tirion and SonarQube</a> ·
  <a href="#unattended-runs">Unattended runs</a>
</p>

[![Craft plans five gameplay changes, starts parallel workers, merges their patches and runs 47 tests in the terminal](.github/assets/craft-terminal.webp)](https://github.com/ayushshrivastv/Craft/raw/refs/heads/main/.github/assets/craft-terminal.mp4)

<p align="center">
  <a href="https://youtu.be/O3aQxmcpovg">Watch the Demo here</a><br />
  <a href="https://www.npmjs.com/package/@ayushshrivastv/craft-cli">https://www.npmjs.com/package/@ayushshrivastv/craft-cli</a>
</p>
<p align="center">Co-developed with <strong>Harshit Srivastava</strong></p>

---

### Installation

Install [Node.js](https://nodejs.org/) 22.18 or later, npm, Git 2.38 or later and the [Tirion CLI](https://www.tirioncode.com/reference/getting-started/install/). Craft includes Omega. To run project checks, you need `sandbox-exec` on macOS or Bubblewrap with working user namespaces on Linux.

Install [Craft from npm](https://www.npmjs.com/package/@ayushshrivastv/craft-cli).

```sh
npm install --global @ayushshrivastv/craft-cli
craft --version
```

<details>
<summary>Build and install from source</summary>

```sh
git clone https://github.com/ayushshrivastv/Craft.git
cd Craft
npm ci
npm install --global "$(npm pack --silent)"
craft --version
cd ..
```

</details>

Run `craft login` to choose a provider in Tirion. If you already use ChatGPT through Codex and have a local `auth.json` file, use `craft login --codex` instead. Tirion [reads that file directly](https://www.tirioncode.com/reference/models/credentials/). Craft stores the path without copying your tokens. Each agent counts toward your provider's usage limits.

### First run

Start in an empty directory or at the root of a Git repository with at least one commit. Run `craft doctor` there to check your tools, sign-in and sandbox.

```sh
mkdir duration-kit && cd duration-kit
craft doctor
craft
```

Paste this objective into the prompt and press **Enter**.

> Build a JavaScript library with no dependencies. Write one module that parses `250ms` and `3s` into milliseconds. Write another that formats `3000` as `3s` and `3250` as `3250ms`. Reject invalid input. Give each module its own tests and run `node --test`.

Craft starts from the last commit in an existing repository. It leaves your branch and uncommitted work alone. When the run finishes, `craft status` prints the local branch and `craft report` shows which requirements passed, failed or still need attention.

### Agents

Use **Build** to implement an objective or type `/plan` to explore a project without changing its code. Press **Tab** during a run, select an agent with the arrow keys and press **Enter** to inspect its tools, changes and checks.

- **Planners** turn the objective into acceptance criteria. Craft locks both in `SPEC.md`. Sub-planners divide the work into tasks and record which tasks depend on others.
- **Workers** edit separate Git worktrees so independent tasks can run in parallel.
- **Reviewers** inspect each patch after its checks pass. Craft queues approved patches, merges them one at a time and tests each combined result.
- **Reconcilers** use a failed check or review to propose a targeted repair. A final **verifier** checks the integrated branch against the original requirements.

In the demo, three workers start within 16 milliseconds of each other. All five patches merge and all 47 tests pass. The report still says `partial` because the prompt asked for **five simultaneous workers** and the run used a limit of three.

### Omega, Tirion and SonarQube

[**Omega**](https://github.com/future-agi/omega) coordinates the team. Craft gives Omega a batch of tasks whose prerequisites are complete. Omega runs them in parallel up to the worker limit and saves a checkpoint at each workflow step. Its shared memory lets a worker see earlier design decisions and summaries of accepted changes.

[**Tirion**](https://www.tirioncode.com/reference/automate/headless/) runs each agent. Craft starts a separate Tirion process with a prompt, a working directory and a list of allowed tools. A reviewer can inspect a diff. A worker can edit files and run commands in its sandbox. Tirion streams tool activity back to the terminal and returns a structured result that Craft validates.

**Recovery** brings the two together. If the controller stops after one worker finishes, `craft resume` restores the [Omega checkpoint](https://github.com/future-agi/omega/blob/main/docs/public-docs/how-to/workflows/resume-after-a-crash.md). Craft reuses the finished worker's saved result, resumes unfinished Tirion sessions and checks the merge queue against Git.

[**SonarQube Cloud**](https://sonarcloud.io/project/overview?id=ayushshrivastv_Craft) checks Craft’s pull requests and pushes to `main`. For your own project, run `craft config sonarProject PROJECT_KEY`. Once your CI has analyzed the branch, run `craft quality SESSION_ID` to check the gate for the exact commit Craft produced. An older passing scan won’t count.

| In Craft | What you can inspect |
| --- | --- |
| `/runtime` | Omega checkpoints, Tirion tool calls and the Git merge queue |
| `/logs` | Activity across the team in time order |
| `/report` | Changes, test results and evidence for each requirement |
| `/sessions` | Previous runs in this project |
| **Ctrl+P** | Available commands |

### Unattended runs

Start a run from your project's root. The controller can keep working for up to eight hours with these settings.

```sh
craft run --detach --workers 3 --minutes 480 --check 'node --test' \
  "Fix the CLI parser so it rejects unknown flags. Add regression tests."
craft status
craft agents
craft runtime
```

Repeat `--check` for additional commands. Explicit checks replace automatic discovery. Craft blocks a patch if it cannot find a check to run. The default limit is three workers and two repair attempts per task. Set `--workers` from 1 to 12.

<details>
<summary>Project settings and scheduling</summary>

Run `craft config` to inspect the current settings. Changes apply to new sessions.

```sh
craft config concurrency 3
craft config retries 2
craft config checks '["npm run build","npm test"]'
craft config workerShell false
```

Disabling the worker shell still lets Craft run validation separately. Network access for dependency installation is off by default. Read the [execution boundaries](docs/ARCHITECTURE.md#boundaries) before adding `--network`.

Use `--file instructions.md` to load an objective from the project. Add `--at` with a future ISO 8601 timestamp to schedule one start on this host. The time budget includes time spent stopped after the run begins.

</details>

> [!TIP]
> **Ctrl+C** detaches the terminal and leaves the controller running. Reopen `craft` to watch it. Use `craft stop` to interrupt the run and `craft resume` to continue. The host must stay awake.

For SSH, install Craft and sign in on the remote host. The controller and workers all run there.

```sh
ssh -t devbox 'cd /srv/my-project && craft'
```

### Review the work

Use `craft sessions` to find the session ID. Replace `SESSION_ID` below to inspect the report and compare the delivered branch with your current branch.

```sh
craft report SESSION_ID --json
git diff HEAD...craft/SESSION_ID
```

When you're ready, run `git switch craft/SESSION_ID`. Craft never pushes or deploys your changes. Keep `.craft/` private. It contains the original specification, local worktrees, agent activity and recovery data.

### Documentation

[Architecture and recovery](docs/ARCHITECTURE.md) · [Example objectives](examples/OBJECTIVES.md) · [License](LICENSE) · [Notices](NOTICE)

To contribute, run `npm ci` and `npm run check` before opening a pull request. The checks cover linting, TypeScript and the test suite.

<details>
<summary>Development tools</summary>

Tirion generated the initial terminal renderer, Git integration, sandboxed checks, reporting and several tests. Codex assisted with planning, the controller, integration with Omega and Tirion, testing, documentation and packaging.

</details>
