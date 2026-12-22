# Research and design decisions

## Longshot and OpenCode

The [Longshot submission](https://devpost.com/software/longshot) and the supplied architecture and prompt diagrams show a planner above sub-planners, isolated implementers, a Git integration point, shared contracts and reconciliation. Craft keeps the objective fixed and separates the working notes from it. It limits work by prerequisites and actual capacity. The [YouTube reference](https://www.youtube.com/watch?v=5oxXfazBcaQ) was inaccessible through the research tool. The screenshots provided the visual reference for the agent grid and terminal sequence.

[OpenCode](https://opencode.ai/), its [terminal page](https://opencode.ai/terminal), [documentation](https://opencode.ai/docs/) and [source](https://github.com/anomalyco/opencode) informed the command palette, prompt flow and tool presentation. The [fork at 150ab07](https://github.com/ayushshrivastv/opencode/tree/150ab07a833f0b10f4af17b3dd713cfedb16a6ff/packages/opencode/src/cli/cmd/tui) supplied the MIT-licensed theme in `src/opencode.json`. See NOTICE. The inline agent tree is Craft’s addition.

[OpenTUI runtime support](https://opentui.com/docs/getting-started/runtime-support/) made native bindings a poor fit for the selected Node LTS range. Craft uses a small ANSI renderer, differential row painting, grapheme-aware input, terminal-cell widths and bracketed paste. The npm CLI has no Bun requirement. The OpenCode demonstration uses Bun because its repository requires it.

## Tirion

The [CLI reference](https://www.tirioncode.com/docs/), [headless contract](https://www.tirioncode.com/reference/automate/headless/), [credential options](https://www.tirioncode.com/reference/models/credentials/) and installed `tirion --help` informed the adapter. Live checks used Tirion 0.6.0.998. The JSONL stream drives activity and the final result file carries structured output. A process exit alone cannot establish success. Codex’s external OAuth file is consumed directly by Tirion. Renew the credential in its owning app. See also the [Tirion repository](https://github.com/tirioncode/tirion).

## Omega

The [Omega cookbook](https://github.com/future-agi/omega/tree/main/examples/cookbook) informed the implementation. Published `@future-agi/omega-core`, `@future-agi/omega-sdk` and `@future-agi/omega-memory` are pinned to 1.9.0. Craft uses the public runtime, workflow and agent interfaces and a filesystem memory store.

| Recipe | Application |
| --- | --- |
| 39 · crash-safe workflow | Synchronous checkpoints plus per-agent receipts |
| 41 · scheduled agent | One-shot scheduled controller with persisted start time |
| 45 · handoffs | Typed assignments, shared constraints and acceptance evidence |
| 46 · planner, solver and verifier | Independent read-only review and final coverage by requirement |
| 52 · supervised coding CLIs | Real Tirion processes behind an Omega provider with timeouts |

The [recovery guide](https://github.com/future-agi/omega/blob/main/docs/public-docs/how-to/workflows/resume-after-a-crash.md) motivated a separate test for interruption between sibling completions. Persisting the graph also prevents a regenerated prompt from changing a checkpoint fingerprint.

## NightShift

The [event](https://www.wemakedevs.org/hackathons/nightshift), [rules](https://www.wemakedevs.org/hackathons/nightshift/rules) and [resources](https://www.wemakedevs.org/hackathons/nightshift/resources) require independent evidence for the autonomous window and the pull-the-plug demonstration. See the [submission checklist](NIGHTSHIFT.md). A configured duration, summed parallel agent time and a resumed run cannot prove a continuous unattended interval.
