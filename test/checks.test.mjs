import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { sandboxAvailable, validate } from '../dist/checks.js'
import { create, Session, settings } from '../dist/state.js'

function fixture(t) {
  const base = realpathSync(mkdtempSync('/tmp/craft-check-test-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const work = join(base, 'work')
  mkdirSync(work)
  return { base, work, ctx: new Session(base, create(base, 'Validate fixture', settings.parse({}))) }
}

const available = sandboxAvailable()
test('discovers and records a real Node test, or fails closed without a sandbox', async (t) => {
  const { work, ctx } = fixture(t)
  const file = join(work, 'sample.test.mjs')
  writeFileSync(file, "import {test} from 'node:test'; test('fixture',()=>console.log('fixture-ran'))\n")
  const task = { id: 'fixture', checks: [] }
  const results = await validate(ctx, work, 'worker', 'abc', task)
  assert.equal(results.length, 1)
  assert.equal(results[0].cmd, 'node --test')
  assert.equal(results[0].ok, available, results[0].output)
  assert.deepEqual(task.checks, results)
  assert.deepEqual(ctx.s.checks, results)
  assert.equal(ctx.events()[0].agent, task.id)
  assert.equal(JSON.parse(readFileSync(ctx.file('state.json'), 'utf8')).checks[0].sha, 'abc')
  if (available) {
    assert.match(results[0].output, /fixture-ran/)
    writeFileSync(file, "throw Error('fixture failure')\n")
    const [failure] = await validate(ctx, work, 'worker', 'def')
    assert.equal(failure.ok, false)
    assert.match(failure.output, /Exit 1[\s\S]*fixture failure/)
  } else {
    t.diagnostic(results[0].output)
    assert.doesNotMatch(results[0].output, /fixture-ran/)
  }
})

test('no discovered checks is a recorded failure', async (t) => {
  const { work, ctx } = fixture(t)
  const [check] = await validate(ctx, work, 'worker', 'abc')
  assert.equal(check.ok, false)
  assert.match(check.output, /No meaningful/)
})

test(
  'protects linked Git metadata, dotenv, outside files and inherited env',
  { skip: !available },
  async (t) => {
    const { base, work, ctx } = fixture(t)
    const outside = join(base, 'outside')
    writeFileSync(outside, 'outside')
    writeFileSync(join(work, '.git'), 'gitdir: ../outside\n')
    writeFileSync(join(work, '.env'), 'fixture-secret')
    process.env.CRAFT_FIXTURE_SECRET = 'not inherited'
    t.after(() => delete process.env.CRAFT_FIXTURE_SECRET)
    ctx.s.config.network = true
    ctx.s.config.checks = [
      `node -e 'const fs=require("node:fs"),a=require("node:assert/strict"); a.equal(process.env.CRAFT_FIXTURE_SECRET,undefined); for(const p of [".git",".env"]) {try{a.equal(fs.readFileSync(p,"utf8"),"")}catch(e){if(!["EACCES","EPERM"].includes(e.code))throw e} a.throws(()=>fs.writeFileSync(p,"changed"))} a.throws(()=>fs.readFileSync("../outside")); a.throws(()=>fs.writeFileSync("../outside","changed")); fs.writeFileSync("inside","ok"); const s=require("node:net").connect(9,"127.0.0.1"); s.on("connect",()=>process.exit(1)); s.on("error",e=>a.ok(["EPERM","EACCES","ECONNREFUSED","ENETUNREACH"].includes(e.code)))'`,
    ]
    const [check] = await validate(ctx, work, 'worker', 'abc')
    assert.equal(check.ok, true, check.output)
    assert.equal(readFileSync(join(work, '.git'), 'utf8'), 'gitdir: ../outside\n')
    assert.equal(readFileSync(outside, 'utf8'), 'outside')
    assert.equal(readFileSync(join(work, 'inside'), 'utf8'), 'ok')
  },
)
