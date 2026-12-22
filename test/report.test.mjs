import assert from 'node:assert/strict'
import { appendFileSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { report, sonar } from '../dist/report.js'
import { create, Session, settings } from '../dist/state.js'

const sha = 'a'.repeat(40)
const other = 'b'.repeat(40)
function session(t, project = '') {
  const root = mkdtempSync(join(process.cwd(), '.craft-report-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return new Session(root, create(root, 'Ship the update', settings.parse({ sonarProject: project })))
}

test('report writes private artifacts with physical event references and sanitized details', (t) => {
  const ctx = session(t)
  const { s } = ctx
  Object.assign(s, {
    pid: 987654,
    started: '2024-01-01T00:00:00Z',
    ended: '2024-01-01T00:00:02Z',
    answer: 'Run the smoke check',
    requirements: ['a | b'],
    head: sha,
    usage: { tokens: 0 },
    recoveries: 1,
  })
  s.verdicts.push({ requirement: 'a | b', status: 'passed', evidence: 'Smoke check' })
  s.checks.push({ cmd: 'npm test', output: 'raw output', ok: true, date: s.ended, stage: 'final', sha })
  appendFileSync(ctx.file('events.jsonl'), '\nnot json\n')
  ctx.event('agent', 'result', 'hello | world; password=abc')
  const markdown = report(ctx)
  assert.equal(markdown, readFileSync(ctx.file('REPORT.md'), 'utf8'))
  for (const pattern of [
    /Ship the update/,
    /Duration:\*\* 2 s/,
    /a \\\| b/,
    /\(events\.jsonl#L3\)/,
    /Run the smoke check/,
    new RegExp(sha),
  ])
    assert.match(markdown, pattern)
  const json = readFileSync(ctx.file('report.json'), 'utf8')
  for (const artifact of [markdown, json]) assert.doesNotMatch(artifact, /987654|password=abc|raw output/)
  const data = JSON.parse(json)
  assert.equal(data.counts.passed, 1)
  assert.equal(data.events[0].line, 3)
  assert.match(data.events[0].text, /\[redacted\]/)
  assert.ok(!data.events[0].text.includes('abc'))
  assert.ok(!json.includes('raw output'))
  assert.deepEqual(data.usage, { tokens: 0 })
  for (const file of ['REPORT.md', 'report.json'])
    assert.equal(statSync(ctx.file(file)).mode & 0o777, 0o600)
})

test('unconfigured gate performs no request', async (t) => {
  const ctx = session(t)
  const fetch = t.mock.method(globalThis, 'fetch', () => {
    throw Error('unexpected request')
  })
  assert.equal(await sonar(ctx, sha), true)
  assert.equal(ctx.s.sonar, 'unconfigured')
  assert.equal(fetch.mock.callCount(), 0)
})

for (const [scenario, statuses, expected] of [
  ['pass', ['OK'], 'OK'],
  ['reject', ['ERROR'], 'ERROR'],
  ['unknown', ['NONE'], 'pending'],
  ['no exact revision', [], 'pending'],
  ['access denied', null, 'pending'],
  ['network failure', undefined, 'pending'],
])
  test(`Sonar gate: ${scenario}`, async (t) => {
    const ctx = session(t, 'example:project')
    const fetch = t.mock.method(globalThis, 'fetch', async (url) => {
      if (url.pathname === '/api/project_analyses/search') {
        if (statuses === undefined) throw Error('offline')
        if (statuses === null) return new Response(null, { status: 403 })
        return Response.json({
          analyses: [
            { revision: other, key: 'unrelated' },
            ...(statuses.length
              ? [{ revision: sha, key: 'exact' }]
              : [{ revision: sha.slice(0, 7), key: 'short' }]),
          ],
        })
      }
      return Response.json({ projectStatus: { status: statuses[0] } })
    })
    assert.equal(await sonar(ctx, sha), expected === 'OK')
    assert.equal(ctx.s.sonar, expected)
    const calls = fetch.mock.calls.map((c) => c.arguments)
    assert.equal(calls.length, statuses?.length ? 2 : 1)
    const [[search, init]] = calls
    assert.equal(search.origin, 'https://sonarcloud.io')
    assert.equal(search.pathname, '/api/project_analyses/search')
    assert.equal(search.searchParams.get('project'), 'example:project')
    assert.equal(search.searchParams.get('branch'), ctx.s.branch)
    assert.ok(init.signal instanceof AbortSignal)
    if (calls.length === 2) {
      const [gate] = calls[1]
      assert.equal(gate.pathname, '/api/qualitygates/project_status')
      assert.equal(gate.searchParams.get('analysisId'), 'exact')
    }
  })
