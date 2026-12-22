// Run from a finished project root. Creates a separate, reviewable local export.
// Project content may be sensitive. Inspect the result before sharing it.
import { existsSync, readFileSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { homedir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { Session, load, clean } from '../dist/state.js'
import { report } from '../dist/report.js'
import assert from 'node:assert/strict'

const [id, destination] = process.argv.slice(2)
if (!id || !destination) throw Error('Use node /path/to/scripts/evidence.mjs SESSION_ID OUTPUT_DIRECTORY')
const root = realpathSync(process.cwd())
const s = load(root, id)
if (!s.ended) throw Error('Run is still active')
const ctx = new Session(root, s)
ctx.assertSpec()
const output = resolve(destination)
if (existsSync(output)) throw Error('Choose a new output directory')
mkdirSync(output, { recursive: true, mode: 0o700 })
const sanitize = (value) => value.replaceAll(root, '[project]').replaceAll(homedir(), '[home]')
const put = (file, body) => writeFileSync(join(output, file), sanitize(body), { mode: 0o600, flag: 'wx' })
const git = (...args) =>
  execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-C', ctx.file('git-repo'), ...args], {
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  })
for (const t of s.tasks.filter((t) => t.merge)) {
  assert.equal(git('rev-parse', `${t.merge}^2`).trim(), t.sha)
  assert.ok(s.checks.some((c) => c.ok && c.stage === 'integration' && c.sha === t.merge))
}
if (s.head && s.base && s.head !== s.base) {
  assert.equal(git('rev-parse', 'integration').trim(), s.head)
  put('changes.patch', git('diff', '--no-ext-diff', '--no-textconv', s.base, s.head))
  put('history.txt', git('log', '--format=%H  %aI  %s', `${s.base}..${s.head}`))
}
const copy = new Session(root, s)
copy.file = (name) => (name === 'events.jsonl' ? ctx.file(name) : join(output, name))
report(copy)
for (const name of ['REPORT.md', 'report.json']) {
  const path = join(output, name)
  writeFileSync(path, sanitize(readFileSync(path, 'utf8')))
}
put('events.jsonl', readFileSync(ctx.file('events.jsonl'), 'utf8'))
put(
  'checks.txt',
  s.checks
    .map((c) => [c.date, c.sha, c.stage, c.ok ? 'PASS' : 'FAIL', c.cmd, clean(c.output)].join('\n'))
    .join('\n\n'),
)
const verified = JSON.parse(readFileSync(join(output, 'report.json'), 'utf8'))
assert.equal(verified.counts.events, ctx.events().length)
assert.equal(verified.counts.checks, s.checks.length)
assert.equal(verified.counts.agents, s.agents.length)
console.log(id, s.status, verified.counts)
