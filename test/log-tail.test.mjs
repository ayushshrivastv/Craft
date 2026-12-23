import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { create, Session, settings } from '../dist/state.js'

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url))

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'craft-log-tail-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  function run(...args) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: root,
      env: {
        HOME: root,
        CRAFT_HOME: join(root, 'account'),
        CODEX_HOME: join(root, 'codex'),
        NODE_V8_COVERAGE: process.env.NODE_V8_COVERAGE,
      },
      encoding: 'utf8',
      timeout: 12000,
    })
    if (result.error) throw result.error
    return result
  }
  return { root, run }
}

test('logs tails parsed events in order without changing the default or output formats', (t) => {
  const { root, run } = fixture(t)
  const ctx = new Session(root, create(root, 'Inspect log output', settings.parse({})))
  const events = ['first', 'second', 'third'].map((text, i) => ({
    at: `2026-01-01T00:00:0${i}.000Z`,
    agent: 'root',
    kind: 'tool',
    text,
  }))
  writeFileSync(
    ctx.file('events.jsonl'),
    `${events.map((event) => JSON.stringify(event)).join('\n')}\n{partial\n`,
  )

  const all = run('logs', '--json')
  assert.equal(all.status, 0, all.stderr)
  assert.deepEqual(JSON.parse(all.stdout), events)

  const tail = run('logs', ctx.s.id, '--tail', '2', '--json')
  assert.equal(tail.status, 0, tail.stderr)
  assert.deepEqual(JSON.parse(tail.stdout), events.slice(-2))

  const text = run('logs', '--tail=1')
  assert.equal(text.status, 0, text.stderr)
  assert.equal(text.stdout, '2026-01-01T00:00:02.000Z root tool third\n')

  const oversized = run('logs', '--tail', '9007199254740991', '--json')
  assert.equal(oversized.status, 0, oversized.stderr)
  assert.deepEqual(JSON.parse(oversized.stdout), events)
})

test('logs rejects invalid tail counts before looking up a session', (t) => {
  const { run } = fixture(t)
  for (const value of ['', '0', '-1', '+1', '1.5', '1e2', '0x10', ' 2', 'abc', '9007199254740992']) {
    const result = run('logs', `--tail=${value}`)
    assert.equal(result.status, 1, `--tail=${value}`)
    assert.match(result.stderr, /--tail must be a positive decimal integer/)
    assert.equal(result.stdout, '')
  }
  const missing = run('logs', '--tail')
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /--tail.*argument/)
})
