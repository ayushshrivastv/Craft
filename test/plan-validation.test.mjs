import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { makePlan } from '../dist/plan.js'
import { create, load, Session, settings } from '../dist/state.js'

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'craft-plan-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const ctx = new Session(root, create(root, 'Validate the root plan', settings.parse({})))
  ctx.syncDocs()
  return ctx
}

const area = { title: 'Implementation', scope: 'Add a focused test', dependsOn: [], requirements: [] }
const plan = { summary: 'A plan', requirements: ['Verify the change'], contracts: ['Keep the API'], areas: [area] }
const locked = ({ spec, requirements, decisions }) => ({ spec, requirements, decisions })

for (const [name, output, error] of [
  ['blank requirement', { requirements: ['Verify the change', ' \t'] }, /Must not be blank/],
  ['blank area title', { areas: [{ ...area, title: ' ' }] }, /Must not be blank/],
  ['blank area scope', { areas: [{ ...area, scope: '\n' }] }, /Must not be blank/],
  ['self dependency', { areas: [area, { ...area, dependsOn: [2] }] }, /invalid prerequisite or requirement/],
  ['out-of-range requirement', { areas: [{ ...area, requirements: [2] }] }, /invalid prerequisite or requirement/],
  ['fractional requirement', { areas: [{ ...area, requirements: [0.5] }] }, /invalid prerequisite or requirement/],
]) {
  test(`makePlan rejects ${name} before locking root output`, async (t) => {
    const ctx = fixture(t)
    const before = structuredClone(locked(ctx.s))
    const docs = [ctx.file('SPEC.md'), ctx.file('DECISIONS.md'), join(ctx.root, '.craft/SPEC.md')]
    const contents = () => docs.map((path) => readFileSync(path, 'utf8'))
    const originalDocs = contents()
    const calls = []

    await assert.rejects(
      makePlan(ctx, ctx.root, async (_ctx, job) => {
        calls.push(job.key)
        return { ok: true, summary: plan.summary, data: { ...plan, ...output } }
      }),
      error,
    )

    assert.deepEqual(calls, ['root'])
    assert.deepEqual(locked(ctx.s), before)
    assert.deepEqual(locked(load(ctx.root, ctx.s.id)), before)
    assert.deepEqual(contents(), originalDocs)
  })
}

test('makePlan accepts empty contracts and area reference arrays', async (t) => {
  const ctx = fixture(t)
  const calls = []
  await makePlan(ctx, ctx.root, async (_ctx, job) => {
    calls.push(job.key)
    return {
      ok: true,
      summary: plan.summary,
      data: job.key === 'root' ? { ...plan, contracts: [] } : { summary: 'An area audit', tasks: [] },
    }
  })
  assert.deepEqual(calls, ['root', 'planner-1'])
  assert.deepEqual(ctx.s.requirements, plan.requirements)
  assert.deepEqual(ctx.s.decisions, [])
  assert.deepEqual(ctx.s.tasks.map(({ deps, requirements }) => ({ deps, requirements })), [
    { deps: [], requirements: plan.requirements },
  ])
})
