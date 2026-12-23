import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { create, list, Session, settings } from '../dist/state.js'

test('sessions lists unreadable state without hiding valid sessions or exposing details', (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'craft-session-list-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))

  const ctx = new Session(root, create(root, 'Local smoke check\nMore details', settings.parse({})))
  Object.assign(ctx.s, { ended: ctx.s.created, status: 'planned' })
  ctx.save()

  const sessions = join(root, '.craft', 'sessions')
  mkdirSync(join(sessions, 'zz-missing'))

  const linkedId = 'zzz-linked'
  const linkedDir = join(sessions, linkedId)
  const target = join(root, 'linked-target.json')
  mkdirSync(linkedDir)
  writeFileSync(target, JSON.stringify({ ...ctx.s, id: linkedId, objective: 'PRIVATE_LINKED_OBJECTIVE' }))
  symlinkSync(target, join(linkedDir, 'state.json'))
  assert.throws(() => list(root), /Refusing symlink/)

  const brokenId = 'zz-broken'
  const brokenDir = join(root, '.craft', 'sessions', brokenId)
  mkdirSync(brokenDir)
  writeFileSync(join(brokenDir, 'state.json'), 'PRIVATE_CORRUPT_STATE')

  const nonFileId = 'zz-state-dir'
  mkdirSync(join(sessions, nonFileId, 'state.json'), { recursive: true })

  const incompleteId = 'zt-incomplete'
  const incompleteDir = join(sessions, incompleteId)
  mkdirSync(incompleteDir)
  writeFileSync(
    join(incompleteDir, 'state.json'),
    JSON.stringify({ id: incompleteId, config: {}, objective: 'PRIVATE_INCOMPLETE_OBJECTIVE', status: 'pending' }),
  )

  const damaged = [
    ['zy-damaged', { ended: true, status: 'PRIVATE_DAMAGED_STATUS' }],
    ['zx-status', { ended: ctx.s.created, status: 'PRIVATE_DAMAGED_STATUS' }],
    ['zw-ended', { ended: true, status: 'planned' }],
    ['zv-timestamp', { ended: 'not a timestamp', status: 'planned' }],
    ['zu-pid', { ended: ctx.s.created, status: 'planned', pid: '123' }],
  ]
  const privateObjective = join(root, 'PRIVATE_DAMAGED_OBJECTIVE')
  for (const [id, fields] of damaged) {
    const dir = join(root, '.craft', 'sessions', id)
    mkdirSync(dir)
    writeFileSync(join(dir, 'state.json'), JSON.stringify({ ...ctx.s, id, objective: privateObjective, ...fields }))
  }

  const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url))
  function run(...args) {
    const result = spawnSync(process.execPath, [cli, 'sessions', ...args], {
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
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stderr, '')
    assert.doesNotMatch(result.stdout, /PRIVATE_|SyntaxError|Refusing symlink|state\.json|zz-missing/)
    assert.ok(!result.stdout.includes(root))
    return result.stdout
  }

  const unreadableIds = [linkedId, nonFileId, brokenId, ...damaged.map(([id]) => id), incompleteId]
  const textRows = run().split('\n').filter((line) => /unreadable|Local smoke check/.test(line))
  assert.equal(textRows.length, unreadableIds.length + 1)
  for (const [index, id] of unreadableIds.entries()) {
    assert.match(textRows[index], new RegExp(`${id}.*unreadable.*—`))
  }
  assert.match(textRows.at(-1), /planned.*Local smoke check/)
  assert.deepEqual(JSON.parse(run('--json')), [
    ...unreadableIds.map((id) => ({ id, status: 'unreadable', objective: '—' })),
    { id: ctx.s.id, status: 'planned', objective: 'Local smoke check' },
  ])
})
