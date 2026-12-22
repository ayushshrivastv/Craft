# Objectives

## New library

Build two dependency-free ESM utilities. Parse positive integer millisecond and second durations, and format milliseconds without losing precision. Use separate modules and separate Node test files. Reject invalid values. Verify with node --test.

## Existing repository

In packages/opencode, audit terminal transcript formatting when timestamps are zero, provider metadata is missing, or a message lacks parts. Preserve chronological ordering and visibility settings. Cover the edge cases in the existing transcript suite. Keep unrelated files unchanged.

Run from the repository root with `--check 'cd packages/opencode && bun test test/cli/tui/transcript.test.ts'`. Provision this workspace’s dependencies first.

## Other toolchains

Keep the current Go API unchanged. Improve the JSON decoder to distinguish missing input from explicit null values, then extend the table-driven tests. Check with `--check 'go test ./...'` on a host with Go and all required modules available.

## File-only workers with preinstalled dependencies

```sh
craft config workerShell false
craft config dependencyCopies '["node_modules","packages/opencode/node_modules","packages/sdk/js/node_modules","packages/plugin/node_modules","packages/shared/node_modules","packages/script/node_modules"]'
```

Only list directories that exist. The supervisor copies each into checkouts during validation. This option is intended for pre-provisioned workspaces with the same dependencies. Use a fresh install when evaluating dependency changes.
