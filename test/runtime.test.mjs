import assert from 'node:assert/strict'
import { spawnSync, execFileSync } from 'node:child_process'
import { readFileSync, realpathSync, mkdtempSync, rmSync, writeFileSync, chmodSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { create, Session, load, settings } from '../dist/state.js'
import { sandboxAvailable } from '../dist/checks.js'
import { assertGraph } from '../dist/plan.js'
import { editor, transcript, theme, model } from '../dist/tui-view.js'
import { stripVTControlCharacters } from 'node:util'
import stringWidth from 'string-width'

const configured = { skip: !sandboxAvailable() }
function fixture(t) {
  const root = realpathSync(mkdtempSync('/tmp/craft-e2e-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const s = create(root, 'Make two modules', settings.parse({ concurrency: 2, checks: ['node --test'] }))
  const run = (mode) => {
    const proc = spawnSync(
      process.execPath,
      [fileURLToPath(new URL('exercise.mjs', import.meta.url)), root, s.id, mode],
      { encoding: 'utf8', timeout: 90000 },
    )
    if (mode === 'crash' || mode === 'mid-wave') assert.equal(proc.signal, 'SIGKILL', proc.stderr)
    else assert.equal(proc.status, 0, proc.stderr)
    return new Session(root, load(root, s.id))
  }
  return { run, ctx: new Session(root, s) }
}
test(
  'kill the controller after integration, then recover once without replaying completed workers',
  configured,
  (t) => {
    const { run } = fixture(t)
    const before = run('crash')
    assert.equal(before.s.tasks[0].state, 'merged')
    assert.deepEqual(before.s.queue, ['t2'])
    const after = run('resume')
    assert.equal(after.s.status, 'completed', after.s.problem)
    assert.equal(after.s.recoveries, 1)
    assert.equal(after.s.tasks[0].merge, before.s.tasks[0].merge)
    const calls = readFileSync(after.file('invocations'), 'utf8').trim().split('\n')
    assert.equal(new Set(calls).size, calls.length)
    assert.equal(calls.filter((k) => k.startsWith('worker-')).length, 2)
    const report = JSON.parse(readFileSync(after.file('report.json'), 'utf8'))
    assert.equal(report.counts.merged, 2)
    assert.equal(report.counts.checks, 5)
    assert.equal(report.counts.agents, calls.length)
    assert.equal(report.counts.events, after.events().length)
    assert.equal(
      report.head,
      execFileSync('git', ['-C', after.root, 'rev-parse', report.branch], { encoding: 'utf8' }).trim(),
    )
  },
)
test('a real failing check leads to a targeted clean retry and a new candidate', configured, (t) => {
  const { run } = fixture(t),
    { s } = run('repair')
  assert.equal(s.status, 'completed', s.problem)
  assert.ok(s.agents.some((a) => a.role === 'Reconciler' && a.status === 'completed'))
  assert.equal(s.tasks[0].attempt, 1)
  assert.equal(s.checks.filter((c) => !c.ok).length, 1)
  assert.notEqual(s.checks.find((c) => !c.ok).sha, s.tasks[0].sha)
})
test('hold only the decision that needs approval', configured, (t) => {
  const { s } = fixture(t).run('block')
  assert.equal(s.status, 'partial')
  assert.deepEqual(
    s.tasks.map((t) => t.state),
    ['blocked', 'merged'],
  )
  assert.match(s.problem, /deployment authorization/)
})
test('specification and mirror are locked, revisions keep the prior version', (t) => {
  const { ctx } = fixture(t)
  ctx.syncDocs()
  ctx.lockRequirements(['Ship tested software'])
  assert.throws(() => ctx.lockRequirements(['Drift']), /only be locked once/)
  for (const path of [ctx.file('SPEC.md'), join(ctx.root, '.craft/SPEC.md')]) {
    chmodSync(path, 0o600)
    writeFileSync(path, 'tampered')
    assert.throws(() => ctx.assertSpec(), /integrity/)
    writeFileSync(path, ctx.s.spec)
  }
  const next = create(ctx.root, 'Authorized change', ctx.s.config, 'build', undefined, ctx.s)
  assert.equal(next.version, 2)
  assert.equal(next.prior, ctx.s.id)
  assert.equal(load(ctx.root, ctx.s.id).objective, 'Make two modules')
  assert.throws(() => assertGraph([{ id: 'cycle', deps: ['cycle'] }]), /dependencies/)
})
test('visible nested agents, safe output, grapheme widths, narrow and light themes', (t) => {
  const { ctx } = fixture(t)
  ctx.s.agents = [
    {
      key: 'root',
      role: 'Planner',
      label: 'Inspect',
      status: 'running',
      start: ctx.s.created,
      parent: 'craft',
    },
    {
      key: 'planner-1',
      role: 'Sub-planner',
      label: 'Audit',
      parent: 'root',
      status: 'completed',
      start: ctx.s.created,
    },
  ]
  ctx.event('planner-1', 'tool', 'read_slice alpha.ts\x1b[2J')
  assert.equal(model({ provider: 'openai_codex', model: 'Test' }), 'Test · ChatGPT')
  assert.equal(editor('a🏔️', 4, 8).x, 3)
  for (const size of [12, 34, 80, 109]) {
    theme(size % 2 ? 'light' : 'dark')
    const rows = transcript(ctx.s, ctx.events(), size, 'planner-1', 'planner-1', 'transcript')
    assert.equal(rows.filter((r) => r.key).length, 2)
    for (const row of rows) assert.ok(stringWidth(row.text) <= size, stripVTControlCharacters(row.text))
    const body = rows.map((r) => stripVTControlCharacters(r.text)).join('\n')
    if (size > 33) assert.match(body, /Read alpha.ts/)
    assert.doesNotMatch(JSON.stringify(ctx.events()), /\\u001b/)
  }
})

test('Omega restores an interrupted sibling while retaining a completed receipt', configured, (t) => {
  const { run } = fixture(t)
  const before = run('mid-wave')
  assert.equal(before.s.agents.find((a) => a.key === 'worker-t1-0').status, 'completed')
  const after = run('resume')
  assert.equal(after.s.status, 'completed', after.s.problem)
  const calls = readFileSync(after.file('invocations'), 'utf8').trim().split('\n')
  assert.equal(calls.filter((k) => k === 'worker-t1-0').length, 1)
  assert.equal(calls.filter((k) => k === 'worker-t2-0').length, 2)
})

test('a verifier can send an unmet requirement through one bounded repair pass', configured, (t) => {
  const { s } = fixture(t).run('gap')
  assert.equal(s.status, 'completed', s.problem)
  assert.equal(s.tasks.length, 3)
  assert.equal(s.tasks[2].parent, 'final-repair')
  assert.ok(s.tasks[2].files.includes('extra.test.mjs'))
  assert.equal(s.agents.filter((j) => j.role === 'Verifier').length, 2)
  assert.equal(s.checks.filter((c) => c.stage === 'final').length, 2)
})

test('a stopped controller reports unfinished agents as interrupted and can resume', configured, (t) => {
  const { run } = fixture(t)
  const stopped = run('stop')
  assert.equal(stopped.s.status, 'interrupted')
  const pending = stopped.s.agents.filter((job) => !job.result)
  assert.ok(pending.length)
  assert.ok(pending.every((job) => job.status === 'interrupted' && job.end))
  const recovered = run('resume')
  assert.equal(recovered.s.status, 'completed', recovered.s.problem)
  assert.ok(recovered.s.agents.every((job) => job.status === 'completed' && job.end))
})
