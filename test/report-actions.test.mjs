import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { report, sonar } from '../dist/report.js'
import { directory, Session, settings } from '../dist/state.js'

const head = 'a'.repeat(40)
const prior = 'b'.repeat(40)

function session(t, sonarProject = '') {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'craft-report-actions-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const id = '1704067200000-abcdef'
  directory(join(root, '.craft', 'sessions', id))
  return new Session(root, {
    id,
    objective: 'Ship the update',
    created: '2024-01-01T00:00:00Z',
    mode: 'build',
    status: 'failed',
    phase: 'failed',
    config: settings.parse({ sonarProject }),
    head,
    branch: `craft/${id}`,
    requirements: [],
    decisions: [],
    tasks: [],
    agents: [],
    checks: [],
    answer: '',
    recoveries: 0,
    usage: {},
    sonar: sonarProject ? 'pending' : 'unconfigured',
    verdicts: [],
  })
}

function record(ctx, cmd, ok, sha = head, stage = 'final') {
  const output = 'raw check output'
  ctx.s.checks.push({ cmd, ok, sha, stage, output, date: ctx.s.created })
  ctx.event('verifier', 'check', `${ok ? 'PASS' : 'FAIL'} ${cmd}\n${output}`)
}

function nextSteps(markdown) {
  return markdown.split('## Next steps\n\n')[1].split('\n\n## Event evidence')[0]
}

function task(state) {
  return {
    id: 'T1',
    title: 'Update docs',
    state,
    attempt: 1,
    history: [],
    checks: [],
  }
}

test('next steps show current failures and an unresolved gate alongside existing follow-ups', (t) => {
  const ctx = session(t, 'example:project')
  record(ctx, 'npm test', false)
  record(ctx, 'npm run lint', false)
  record(ctx, 'npm run old-check', false, prior)
  record(ctx, 'npm run worker-check', false, head, 'worker')
  ctx.s.tasks.push({ ...task('blocked'), reason: 'Worker checks failed\nraw task check output' })
  ctx.s.verdicts.push({ requirement: 'Verify docs', status: 'unknown', evidence: 'Missing evidence' })

  const markdown = report(ctx)
  const next = nextSteps(markdown)
  assert.match(next, /rerun the failing final check: npm test/)
  assert.match(next, /rerun the failing final check: npm run lint/)
  assert.ok(next.includes(`craft quality ${ctx.s.id}`))
  assert.match(next, /T1 Update docs · blocked/)
  assert.match(next, /Verify docs · Missing evidence/)
  assert.doesNotMatch(next, /old-check|worker-check|None recorded|raw task check output/)
  assert.match(markdown, /raw task check output/)
  assert.match(markdown, /\| check \| FAIL npm test \|/)
  assert.doesNotMatch(markdown, /raw check output/)
  const json = readFileSync(ctx.file('report.json'), 'utf8')
  assert.equal(JSON.parse(json).events[0].text, 'FAIL npm test')
  assert.doesNotMatch(json, /raw check output/)
  assert.match(readFileSync(ctx.file('events.jsonl'), 'utf8'), /raw check output/)
})

test('next steps do not recommend a gate check for a plan without a head', (t) => {
  const ctx = session(t, 'example:project')
  ctx.s.mode = 'plan'
  delete ctx.s.head

  assert.equal(nextSteps(report(ctx)), 'None recorded.')
})

test('next steps ignore final failures at prior commits and an unconfigured gate', (t) => {
  const ctx = session(t)
  record(ctx, 'npm test', false, prior)
  assert.equal(nextSteps(report(ctx)), 'None recorded.')
})

test('next steps recommend rechecking a prior gate pass after the head advances', (t) => {
  const ctx = session(t, 'example:project')
  ctx.s.head = prior
  record(ctx, 'npm test', true, prior)
  ctx.s.sonar = 'OK'
  ctx.s.sonarHead = prior
  ctx.s.head = head
  record(ctx, 'npm test', true)

  assert.equal(
    nextSteps(report(ctx)),
    `- Run craft quality ${ctx.s.id} to check the SonarQube gate for the session head.`,
  )
})

test('next steps show only branch review when current checks and the configured gate pass', async (t) => {
  const ctx = session(t, 'example:project')
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    requests.push(url)
    return Response.json(
      url.pathname === '/api/project_analyses/search'
        ? { analyses: [{ revision: prior, key: 'old' }, { revision: head, key: 'current' }] }
        : { projectStatus: { status: 'OK' } },
    )
  })
  assert.equal(await sonar(ctx, head), true)
  assert.equal(ctx.s.sonarHead, head)
  assert.equal(requests[1].searchParams.get('analysisId'), 'current')
  record(ctx, 'npm test', false)
  record(ctx, 'npm test', true)
  ctx.s.tasks.push({ ...task('merged'), merge: head })

  assert.equal(nextSteps(report(ctx)), `Review the local branch ${ctx.s.branch} against the baseline.`)
})
