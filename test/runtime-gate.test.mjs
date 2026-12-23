import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { accept, candidate, commitTask, prepare, workerTree } from '../dist/git.js'
import { create, load, Session, settings } from '../dist/state.js'
import { runtimeRows, transcript } from '../dist/tui-view.js'

const head = '0123456789abcdef'.repeat(2) + '01234567'
const label = 'SonarQube quality gate  ·  '
const privateData = /private:project|private-argument|private-token/

function fixture(t, config = { sonarProject: 'private:project' }) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'craft-runtime-gate-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const ctx = new Session(root, create(root, 'Inspect runtime', settings.parse(config)))
  ctx.event('root', 'tool', 'read_slice private-argument')
  return ctx
}

test('runtime appends only safe gate verdicts and the short checked head', (t) => {
  const ctx = fixture(t)
  const { s } = ctx
  s.head = head
  const events = ctx.events()
  for (const [status, expected] of [
    ['OK', 'OK  ·  01234567'],
    ['ERROR', 'ERROR  ·  01234567'],
    ['WARN', 'WARN  ·  01234567'],
    ['pending', 'pending'],
    ['unconfigured', 'unavailable'],
    [undefined, 'unavailable'],
    ['private-token', 'unavailable'],
  ]) {
    s.sonar = status
    const rows = runtimeRows(s, events).map((row) => row.text)
    assert.match(rows.at(-2), /checks passed$/)
    assert.equal(rows.at(-1), label + expected)
    assert.doesNotMatch(rows.join('\n'), privateData)
  }

  s.sonar = 'OK'
  const terminal = transcript(s, events, 120, undefined, undefined, 'runtime')
  assert.ok(terminal.at(-1).text.endsWith(label + 'OK  ·  01234567'))
  assert.doesNotMatch(terminal.map((row) => row.text).join('\n'), privateData)

  delete s.head
  assert.equal(runtimeRows(s, events).at(-1).text, label + 'OK')
})

for (const [config, status, fallback] of [
  [{ sonarProject: 'private:project' }, 'pending', 'pending'],
  [{}, 'unconfigured', 'unavailable'],
]) {
  test(`accept resets a verdict for the previous head to ${status}`, (t) => {
    const ctx = fixture(t, config)
    prepare(ctx)
    const checked = ctx.s.head
    ctx.s.sonar = 'OK'
    ctx.save()
    const gate = () => runtimeRows(load(ctx.root, ctx.s.id), ctx.events()).at(-1).text
    assert.equal(gate(), label + 'OK  ·  ' + checked.slice(0, 8))

    const task = {
      id: 'advance',
      title: 'Advance head',
      scope: '',
      accept: '',
      deps: [],
      parent: '',
      requirements: [],
      state: 'ready',
      attempt: 1,
      history: [],
      checks: [],
    }
    writeFileSync(join(workerTree(ctx, task), 'app.txt'), 'new content\n')
    commitTask(ctx, task)
    const { sha } = candidate(ctx, task)
    accept(ctx, task, sha)

    assert.notEqual(sha, checked)
    assert.equal(ctx.s.head, sha)
    assert.equal(load(ctx.root, ctx.s.id).sonar, status)
    assert.equal(gate(), label + fallback)
  })
}

test('CLI runtime shows the same safe gate row in text and JSON', (t) => {
  const ctx = fixture(t)
  ctx.s.head = head
  ctx.s.sonar = 'ERROR'
  ctx.save()
  const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url))
  const env = {
    HOME: ctx.root,
    CRAFT_HOME: join(ctx.root, 'account'),
    CODEX_HOME: join(ctx.root, 'codex'),
    NODE_V8_COVERAGE: process.env.NODE_V8_COVERAGE,
    SONAR_TOKEN: 'private-token',
  }
  for (const flags of [[], ['--json']]) {
    const result = spawnSync(process.execPath, [cli, 'runtime', ctx.s.id, ...flags], {
      cwd: ctx.root,
      env,
      encoding: 'utf8',
      timeout: 12000,
    })
    if (result.error) throw result.error
    assert.equal(result.status, 0, result.stderr)
    assert.doesNotMatch(result.stdout + result.stderr, privateData)
    const rows = flags.length ? JSON.parse(result.stdout) : result.stdout.trimEnd().split('\n')
    assert.match(rows.at(-2), /checks passed$/)
    assert.equal(rows.at(-1), label + 'ERROR  ·  01234567')
  }
})
