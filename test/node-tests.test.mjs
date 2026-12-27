import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { validate } from '../dist/checks.js'
import { create, Session, settings } from '../dist/state.js'

async function validateProject(t, files, checks = []) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'craft-node-tests-')))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const work = join(base, 'work')
  for (const file of files) {
    const path = join(work, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, '')
  }
  const ctx = new Session(base, create(base, 'Node discovery fixture', settings.parse({ checks })))
  return validate(ctx, work, 'worker', 'abc')
}

for (const file of ['test.js', 'src/test.cjs', 'src/nested/test.mjs', 'sample.test.mjs', 'test/sample.js']) {
  test(`selects node --test for ${file}`, async (t) => {
    const results = await validateProject(t, [file])
    assert.deepEqual(results.map(({ cmd }) => cmd), ['node --test'])
  })
}

test('ignores lookalikes and tests in excluded directories', async (t) => {
  const results = await validateProject(t, [
    'src/contest.js',
    'src/test.jsx',
    'src/test.extra.mjs',
    'src/.hidden/test.js',
    'node_modules/example/test.cjs',
  ])
  assert.deepEqual(results.map(({ cmd }) => cmd), ['validation discovery'])
  assert.equal(results[0].ok, false)
  assert.match(results[0].output, /No meaningful automated validation found/)
})

test('uses explicit checks instead of Node test discovery', async (t) => {
  const results = await validateProject(t, ['test.js'], ['node --version'])
  assert.deepEqual(results.map(({ cmd }) => cmd), ['node --version'])
})
