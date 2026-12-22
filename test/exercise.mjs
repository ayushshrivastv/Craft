// Deterministic provider. The Omega graph, Git, process, checks and recovery are real.
import { writeFileSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { Session, load } from '../dist/state.js'
import { run } from '../dist/runtime.js'

const [root, id, scenario] = process.argv.slice(2)
const ctx = new Session(root, load(root, id))
const event = ctx.event.bind(ctx)
ctx.event = (agent, kind, text, parent) => {
  event(agent, kind, text, parent)
  if (scenario === 'crash' && text.startsWith('Accepted integration candidate'))
    process.kill(process.pid, 'SIGKILL')
}
const response = (data) => ({ ok: true, data, summary: data.summary })
async function agent(c, a) {
  appendFileSync(c.file('invocations'), `${a.key}\n`)
  if (a.role === 'Planner')
    return response({
      summary: 'Two disjoint components',
      contracts: ['No dependencies'],
      requirements: ['Two modules pass their assertions.'],
      areas: ['One', 'Two'].map((title) => ({
        title,
        scope: `Make module ${title}`,
        dependsOn: [],
        requirements: [1],
      })),
    })
  if (a.role === 'Sub-planner')
    return response({
      summary: `Build and test ${a.label}`,
      tasks:
        a.key === 'planner-1'
          ? []
          : [{ title: a.label, scope: 'Write a test', accept: 'Tests pass', dependsOn: [] }],
    })
  if (a.role === 'Worker') {
    if (scenario === 'stop') {
      process.emit('SIGTERM')
      throw Error('Interrupted test worker')
    }
    if (scenario === 'mid-wave' && a.key.includes('t2')) {
      while (!ctx.s.agents.find((j) => j.key === 'worker-t1-0')?.result)
        await new Promise((resolve) => setTimeout(resolve, 10))
      process.kill(process.pid, 'SIGKILL')
    }
    const first = a.key.includes('t1')
    const blocked = first && scenario === 'block'
    const fail = first && scenario === 'repair' && a.key.endsWith('-0')
    if (!blocked)
      writeFileSync(
        join(a.cwd, first ? 'one.test.mjs' : a.key.includes('t3') ? 'extra.test.mjs' : 'two.test.mjs'),
        `import assert from 'node:assert/strict'; assert.equal(${fail ? 1 : 2},2)\n`,
      )
    return response({
      summary: `Module ${a.key}`,
      blocked,
      decision: blocked ? 'Needs deployment authorization' : 'No changes to contracts',
      validation: 'node --test',
    })
  }
  if (a.role === 'Reconciler') {
    if (a.key === 'final-repair' && a.prompt.includes('Missing boundary test'))
      return response({ summary: 'Test missing', action: 'Add extra.test.mjs', needsApproval: false })
    if (!a.prompt.includes('AssertionError')) throw Error('Failure evidence was lost')
    return response({ summary: 'Assertion failed', action: 'Correct the value', needsApproval: false })
  }
  if (a.role === 'Reviewer')
    return response({ summary: 'Reviewed the changes', accepted: true, feedback: '' })
  if (a.role === 'Verifier')
    return response({
      summary: 'Evaluated both modules',
      instructions: 'node --test',
      results: [
        {
          number: 1,
          status:
            scenario === 'block' || (scenario === 'gap' && c.s.tasks.length === 2) ? 'partial' : 'verified',
          evidence:
            scenario === 'gap' && c.s.tasks.length === 2 ? 'Missing boundary test' : 'Checked module tests',
        },
      ],
    })
  throw Error('Unexpected role')
}
await run(ctx, agent)
if (ctx.s.status === 'failed') throw Error(ctx.s.problem)
