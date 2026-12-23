import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sonar } from '../dist/report.js'

const sha = 'a'.repeat(40)
const shortAnalysis = { revision: sha.slice(0, 7), key: 'short' }
const exactAnalysis = { revision: sha, key: 'exact' }
const search = '/api/project_analyses/search'
const gate = '/api/qualitygates/project_status'

function mockSonar(t, responses) {
  const ctx = { s: { config: { sonarProject: 'example:project' } } }
  let index = 0
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    if (index >= responses.length) throw Error('unexpected request')
    return Response.json(responses[index++])
  })
  const requests = () =>
    fetch.mock.calls.map(({ arguments: [url] }) => [
      url.pathname,
      url.searchParams.get(url.pathname === search ? 'p' : 'analysisId'),
    ])
  return { ctx, requests }
}

test('Sonar finds an exact revision on the second page', async (t) => {
  const { ctx, requests } = mockSonar(t, [
    { analyses: [shortAnalysis], paging: { pageIndex: 1, pageSize: 1, total: 2 } },
    { analyses: [exactAnalysis], paging: { pageIndex: 2, pageSize: 1, total: 2 } },
    { projectStatus: { status: 'OK' } },
  ])
  assert.equal(await sonar(ctx, sha), true)
  assert.equal(ctx.s.sonar, 'OK')
  assert.deepEqual(requests(), [[search, '1'], [search, '2'], [gate, 'exact']])
})

for (const field of ['pageSize', 'total']) {
  for (const value of [0, -1, 1.5, '2', null, undefined]) {
    test(`Sonar rejects ${field}=${JSON.stringify(value)} without another request`, async (t) => {
      const paging = { pageIndex: 1, pageSize: 1, total: 3, [field]: value }
      const { ctx, requests } = mockSonar(t, [{ analyses: [exactAnalysis], paging }])
      assert.equal(await sonar(ctx, sha), false)
      assert.equal(ctx.s.sonar, 'pending')
      assert.deepEqual(requests(), [[search, '1']])
    })
  }
}

test('Sonar rejects a stale page even if it claims an exact revision', async (t) => {
  const paging = { pageIndex: 1, pageSize: 1, total: 3 }
  const { ctx, requests } = mockSonar(t, [
    { analyses: [shortAnalysis], paging },
    { analyses: [exactAnalysis], paging },
  ])
  assert.equal(await sonar(ctx, sha), false)
  assert.equal(ctx.s.sonar, 'pending')
  assert.deepEqual(requests(), [[search, '1'], [search, '2']])
})

test('Sonar stops when a repeated page arrives in reverse order with changed metadata', async (t) => {
  const unkeyed = { revision: 'b'.repeat(40) }
  const { ctx, requests } = mockSonar(t, [
    { analyses: [shortAnalysis, unkeyed], paging: { pageIndex: 1, pageSize: 2, total: 6 } },
    {
      analyses: [{ ...unkeyed, date: 'changed' }, shortAnalysis],
      paging: { pageIndex: 2, pageSize: 2, total: 6 },
    },
  ])
  assert.equal(await sonar(ctx, sha), false)
  assert.equal(ctx.s.sonar, 'pending')
  assert.deepEqual(requests(), [[search, '1'], [search, '2']])
})

test('Sonar stops after a repeated page even when its index advances', async (t) => {
  const { ctx, requests } = mockSonar(t, [
    { analyses: [shortAnalysis], paging: { pageIndex: 1, pageSize: 1, total: 3 } },
    { analyses: [shortAnalysis], paging: { pageIndex: 2, pageSize: 1, total: 3 } },
  ])
  assert.equal(await sonar(ctx, sha), false)
  assert.equal(ctx.s.sonar, 'pending')
  assert.deepEqual(requests(), [[search, '1'], [search, '2']])
})
