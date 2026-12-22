import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { create, Session, settings } from '../dist/state.js'
import { accept, candidate, commitTask, deliver, diff, prepare, project, workerTree } from '../dist/git.js'

function fixture(t) {
  const root = mkdtempSync(resolve('.git-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}
const git = (root, ...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim()
const put = (root, name, content) => writeFileSync(join(root, name), content)
const session = (root, prior) =>
  new Session(root, create(root, 'Test Git isolation', settings.parse({}), 'build', undefined, prior))
const task = (id) => ({
  id,
  title: id,
  scope: '',
  accept: '',
  deps: [],
  parent: '',
  requirements: [],
  state: 'ready',
  attempt: 1,
  history: [],
  checks: [],
})

test('isolates source, repairs and conflicts, and publishes only a local branch', (t) => {
  const root = fixture(t)
  git(root, 'init', '-q', '--template=')
  put(root, 'app.txt', 'old\n')
  git(root, 'add', 'app.txt')
  git(root, '-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '-qm', 'base')
  const original = git(root, 'rev-parse', 'HEAD')
  put(root, 'app.txt', 'local edits\n')
  put(root, 'untracked', 'untouched')
  const ctx = session(root),
    planner = prepare(ctx)
  assert.equal(readFileSync(join(planner, 'app.txt'), 'utf8'), 'old\n')
  assert.equal(prepare(ctx), planner)
  const a = task('first'),
    b = task('second')
  ctx.s.queue = [a.id, b.id]
  const wa = workerTree(ctx, a),
    wb = workerTree(ctx, b)
  put(wa, 'app.txt', 'first\n')
  put(wa, '.env', 'token=do-not-stage')
  put(wb, 'app.txt', 'second\n')
  put(wb, 'new.txt', 'previous attempt\n')
  assert.equal(workerTree(ctx, a), wa)
  const sha = commitTask(ctx, a)
  delete a.sha
  assert.equal(commitTask(ctx, a), sha)
  assert.deepEqual(a.files, ['app.txt'])
  assert.match(diff(ctx, a), /\+first/)
  const c = candidate(ctx, a)
  assert.deepEqual(candidate(ctx, a), c)
  put(c.path, 'stale-output', 'temporary check output')
  assert.deepEqual(candidate(ctx, a), c)
  assert.equal(existsSync(join(c.path, 'stale-output')), false)
  assert.equal(git(ctx.file('git-repo'), 'show', '-s', '--format=%P', c.sha), [ctx.s.head, a.sha].join(' '))
  assert.equal(git(ctx.file('git-repo'), 'for-each-ref', '--format=%(refname)', 'refs/stash'), '')
  // Simulate a crash after the integration compare-and-swap but before saving state.
  git(c.path, 'update-ref', 'refs/heads/integration', c.sha, ctx.s.head)
  assert.deepEqual(candidate(ctx, a), c)
  accept(ctx, a, c.sha)
  accept(ctx, a, c.sha)
  assert.deepEqual(ctx.s.queue, [b.id])
  commitTask(ctx, b)
  assert.throws(() => candidate(ctx, b), /conflicts.*app\.txt/)
  b.attempt++
  const repair = workerTree(ctx, b)
  assert.notEqual(repair, wb)
  assert.match(readFileSync(ctx.file('repair-second-2.patch'), 'utf8'), /previous attempt/)
  assert.equal(readFileSync(join(repair, 'app.txt'), 'utf8'), 'first\n')
  const validation = project(ctx)
  put(validation, 'junk', 'discard me')
  assert.equal(project(ctx), validation)
  assert.equal(existsSync(join(validation, 'junk')), false)
  assert.match(deliver(ctx), new RegExp(ctx.s.branch))
  deliver(ctx)
  assert.equal(git(root, 'rev-parse', ctx.s.branch), c.sha)
  assert.equal(git(root, 'rev-parse', 'HEAD'), original)
  assert.equal(readFileSync(join(root, 'app.txt'), 'utf8'), 'local edits\n')
  assert.equal(readFileSync(join(root, 'untracked'), 'utf8'), 'untouched')
  const next = session(root, ctx.s)
  prepare(next)
  assert.equal(next.s.base, c.sha)
  const nested = join(root, 'nested')
  mkdirSync(nested)
  assert.throws(() => prepare(session(nested)), /nested directory/)
})

test('an unborn user branch stays unborn after local delivery', (t) => {
  const root = fixture(t)
  git(root, 'init', '-q', '--template=')
  const ctx = session(root),
    original = git(root, 'symbolic-ref', 'HEAD')
  put(root, 'already-here', 'do not ignore')
  assert.throws(() => prepare(ctx), /existing project files/)
  rmSync(join(root, 'already-here'))
  prepare(ctx)
  assert.equal(git(root, 'symbolic-ref', 'HEAD'), original)
  const a = task('new-file'),
    path = workerTree(ctx, a)
  assert.throws(() => commitTask(ctx, a), /no eligible changes/)
  symlinkSync('missing-target', join(path, 'link'))
  assert.throws(() => commitTask(ctx, a), /symlink/)
  rmSync(join(path, 'link'))
  put(path, 'new.txt', 'new project\n')
  commitTask(ctx, a)
  accept(ctx, a, candidate(ctx, a).sha)
  deliver(ctx)
  assert.equal(git(root, 'show', `${ctx.s.branch}:new.txt`), 'new project')
  assert.equal(existsSync(join(root, 'new.txt')), false)
  assert.equal(git(root, 'symbolic-ref', 'HEAD'), original)
  assert.equal(git(root, 'for-each-ref', '--format=%(refname)', 'refs/heads'), `refs/heads/${ctx.s.branch}`)
})

test('shallow sources keep the Git boundary in the private store and on delivery', (t) => {
  const original = fixture(t),
    root = fixture(t)
  git(original, 'init', '-q', '--template=')
  for (const v of ['old', 'new']) {
    put(original, 'source', v)
    git(original, 'add', 'source')
    git(original, '-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '-qm', v)
  }
  git(root, 'clone', '--depth', '1', `file://${original}`, '.')
  const ctx = session(root)
  prepare(ctx)
  assert.equal(git(ctx.file('git-repo'), 'rev-parse', '--is-shallow-repository'), 'true')
  const a = task('shallow')
  put(workerTree(ctx, a), 'file.txt', 'modified')
  commitTask(ctx, a)
  accept(ctx, a, candidate(ctx, a).sha)
  deliver(ctx)
  assert.equal(git(root, 'show', `${ctx.s.branch}:file.txt`), 'modified')
  assert.equal(git(root, 'rev-list', '--count', 'HEAD'), '1')
})
