import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Session } from '../dist/state.js'

test('Session.events keeps valid events in file order and skips broken lines', (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'craft-events-test-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const ctx = new Session(root, { id: 'events-test' })
  mkdirSync(ctx.dir, { recursive: true })
  const file = ctx.file('events.jsonl')
  assert.deepEqual(ctx.events(), [])

  ctx.event('craft', 'phase', 'Starting')
  const first = JSON.parse(readFileSync(file, 'utf8'))
  const second = { at: '2024-01-01T00:00:00Z', agent: 'worker', kind: 'result', text: '', parent: 'task' }
  const invalid = [
    null,
    [],
    'event',
    {},
    { ...second, at: 0 },
    { ...second, agent: false },
    { ...second, kind: [] },
    { ...second, text: {} },
    { ...second, parent: null },
    { ...second, parent: 1 },
  ]
  appendFileSync(file, `${invalid.map((value) => JSON.stringify(value)).join('\n')}\n\nnot json\n`)
  appendFileSync(file, `${JSON.stringify(second)}\n{"at":`)

  assert.deepEqual(ctx.events(), [first, second])
})
