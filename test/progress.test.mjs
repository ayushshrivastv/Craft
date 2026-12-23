import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { create, Session, settings } from '../dist/state.js'

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url))

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'craft-progress-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const s = create(root, 'Inspect session progress', settings.parse({}))
  const ctx = new Session(root, s)
  s.started = s.ended = s.created
  s.status = 'partial'
  return {
    s,
    status(...args) {
      ctx.save()
      const result = spawnSync(process.execPath, [cli, 'status', s.id, ...args], {
        cwd: root,
        env: {
          HOME: root,
          CRAFT_HOME: join(root, 'craft-home'),
          CODEX_HOME: join(root, 'codex-home'),
          NODE_V8_COVERAGE: process.env.NODE_V8_COVERAGE,
        },
        encoding: 'utf8',
        timeout: 12000,
      })
      assert.ifError(result.error)
      assert.equal(result.status, 0, result.stderr)
      return result.stdout
    },
  }
}

test('status adds progress for mixed states while retaining existing JSON fields and text', (t) => {
  const { s, status } = fixture(t)
  const tasks = [
    ['t1', 'merged', 'Complete work'],
    ['t2', 'blocked', 'Needs approval'],
    ['t3', 'queued', 'Waiting for a worker'],
    ['t4', 'blocked', 'Needs a decision'],
  ]
  s.tasks = tasks.map(([id, state, title]) => ({ id, state, title }))
  s.queue = ['t3']
  s.checks = [true, false, true].map((ok) => ({ ok }))
  s.recoveries = 3
  s.checkpoint = 'integration'
  s.problem = 'Needs approval'
  const expected = {
    id: s.id,
    status: 'partial',
    phase: s.phase,
    branch: s.branch,
    started: s.created,
    ended: s.created,
    checkpoint: 'integration',
    queue: ['t3'],
    checks: 3,
    sonar: s.sonar,
    tasks,
    problem: 'Needs approval',
    progress: { total: 4, merged: 1, blocked: 2, passedChecks: 2, failedChecks: 1, recoveries: 3 },
  }
  assert.deepEqual(JSON.parse(status('--json')), expected)
  const lines = Object.entries(expected).map(([key, value]) => key.padEnd(14) + JSON.stringify(value))
  assert.equal(status(), `${lines.join('\n')}\n`)
})

test('status reports zero progress for an empty session', (t) => {
  const { status } = fixture(t)
  const result = JSON.parse(status('--json'))
  assert.deepEqual(result.tasks, [])
  assert.equal(result.checks, 0)
  assert.deepEqual(result.progress, {
    total: 0,
    merged: 0,
    blocked: 0,
    passedChecks: 0,
    failedChecks: 0,
    recoveries: 0,
  })
})
