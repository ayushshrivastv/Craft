import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, readdirSync, realpathSync, readFileSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'
import { atomic, clean, directory, ID, safe, type Session, type Task } from './state.js'

const integration = 'refs/heads/integration',
  start = 'refs/craft/base'
const oid = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const fail = (message: string): never => {
  throw Error(message)
}
const hash = (value: string | undefined) =>
  value && oid.test(value) ? value : fail('Missing or invalid Git object ID')
const repo = (ctx: Session) => ctx.file('git-repo')
const event = (ctx: Session, text: string, t?: Task) => ctx.event('craft', 'git', text, t?.id)

function git(
  ctx: Session,
  cwd: string,
  args: string[],
  optional = false,
  maxBuffer = 16 * 1024 * 1024,
  allowDiff = false,
) {
  const temp = directory(ctx.file('git-tmp'))
  const result = spawnSync(
    'git',
    [
      '--no-pager',
      '--literal-pathspecs',
      '-c',
      'core.hooksPath=/dev/null',
      '-c',
      'core.fsmonitor=false',
      '-c',
      'core.untrackedCache=false',
      '-c',
      'credential.helper=',
      '-c',
      'gc.auto=0',
      '-c',
      'maintenance.auto=false',
      '-c',
      'commit.gpgSign=false',
      '-c',
      'submodule.recurse=false',
      '-c',
      'protocol.file.allow=always',
      '-C',
      cwd,
      ...args,
    ],
    {
      encoding: 'utf8',
      maxBuffer,
      env: {
        PATH: '/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin',
        HOME: temp,
        XDG_CONFIG_HOME: temp,
        TMPDIR: temp,
        LC_ALL: 'C',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_TERMINAL_PROMPT: '0',
        GIT_PROTOCOL_FROM_USER: '0',
        GIT_ALLOW_PROTOCOL: 'file',
        GIT_OPTIONAL_LOCKS: '0',
        GIT_AUTHOR_NAME: 'Craft',
        GIT_AUTHOR_EMAIL: 'craft@localhost',
        GIT_COMMITTER_NAME: 'Craft',
        GIT_COMMITTER_EMAIL: 'craft@localhost',
      },
    },
  )
  if (result.error) throw result.error
  if (result.status === 0 || (allowDiff && result.status === 1)) return result.stdout
  if (args[0] === 'merge-tree' && result.status === 1) {
    const names = result.stdout.split('\n\n')[0].split('\n').slice(1).filter(Boolean)
    return fail(
      `Task conflicts with integration in ${clean(names.join(', ') || result.stderr || 'an unknown path').slice(0, 2000)}. Retry from the current integration head.`,
    )
  }
  if (optional && result.status !== null) return undefined
  return fail(
    `Git ${args[0]} failed: ${clean(result.stderr || result.stdout || 'no diagnostic')
      .trim()
      .slice(0, 2000)}`,
  )
}
const run = (ctx: Session, cwd: string, ...args: string[]) =>
  git(ctx, cwd, args) ?? fail('Missing Git result')
const probe = (ctx: Session, cwd: string, ...args: string[]) => git(ctx, cwd, args, true)?.trim()
const ref = (ctx: Session, cwd: string, name: string) =>
  probe(ctx, cwd, 'rev-parse', '--verify', '--end-of-options', name)
const zero = (sha: string) => '0'.repeat(sha.length)
const lines = (out: string) => out.split('\0').filter(Boolean)
function source(ctx: Session) {
  const top = probe(ctx, ctx.root, 'rev-parse', '--show-toplevel')
  if (top && realpathSync(top) !== realpathSync(ctx.root))
    fail('Start Craft at the Git repository root, not a nested directory')
  if (!top && (existsSync(join(ctx.root, '.git')) || probe(ctx, ctx.root, 'rev-parse', '--git-dir')))
    fail('Cannot use this Git repository as a project checkout')
  return top
}
function fetch(ctx: Session, to: string, from: string, sha: string) {
  if (!isAbsolute(from)) fail('Expected an absolute local Git repository path')
  run(
    ctx,
    to,
    'fetch',
    ...(to === repo(ctx) ? ['--update-shallow'] : []),
    '--no-tags',
    '--no-prune',
    '--no-prune-tags',
    '--refmap=',
    '--no-write-fetch-head',
    '--no-auto-maintenance',
    '--no-recurse-submodules',
    '--',
    from,
    hash(sha),
  )
}
function checkout(ctx: Session, path: string, sha: string) {
  if (existsSync(path)) {
    const common = probe(ctx, path, 'rev-parse', '--path-format=absolute', '--git-common-dir')
    if (common !== repo(ctx) || probe(ctx, path, 'rev-parse', '--show-toplevel') !== path)
      fail(`Unexpected checkout at ${path}`)
  } else {
    run(ctx, repo(ctx), 'worktree', 'prune', '--expire', 'now')
    run(ctx, repo(ctx), 'worktree', 'add', '--detach', '--', path, hash(sha))
  }
  return path
}
function pristine(ctx: Session, path: string) {
  return !run(ctx, path, 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignored=matching')
}
function cleanTree(ctx: Session, name: string, sha: string) {
  const path = checkout(ctx, ctx.file(name), sha)
  if (ref(ctx, path, 'HEAD') !== sha || !pristine(ctx, path)) {
    run(ctx, repo(ctx), 'worktree', 'remove', '--force', '--', path)
    checkout(ctx, path, sha)
  }
  return path
}

export function prepare(ctx: Session): string {
  const top = source(ctx),
    store = repo(ctx)
  if (!top && readdirSync(ctx.root).some((name) => name !== '.craft'))
    fail('Initialize and commit existing project files before running Craft')
  let priorPath: string | undefined, priorHead: string | undefined
  if (ctx.s.prior) {
    if (!ID.test(ctx.s.prior)) fail('Invalid prior session ID')
    priorPath = safe(ctx.root, `.craft/sessions/${ctx.s.prior}/git-repo`)
    if (existsSync(priorPath)) priorHead = ref(ctx, priorPath, integration)
  }
  if (!existsSync(join(store, 'HEAD'))) {
    const format = priorHead
      ? priorHead.length === 64
        ? 'sha256'
        : 'sha1'
      : top
        ? run(ctx, top, 'rev-parse', '--show-object-format').trim()
        : 'sha1'
    if (format !== 'sha256' && format !== 'sha1') fail('Unsupported Git object format')
    run(ctx, ctx.dir, 'init', '--bare', '--template=', `--object-format=${format}`, '--', store)
  }
  let base = ref(ctx, store, start)
  if (!base) {
    const from = priorHead ? priorPath : top
    base = priorHead || (top ? ref(ctx, top, 'HEAD') : undefined)
    if (from && base) fetch(ctx, store, from, base)
    else {
      if (
        top &&
        run(ctx, top, 'ls-files', '-z', '--cached', '--others', '--exclude-standard')
          .split('\0')
          .some((p) => p && p !== '.craft' && !p.startsWith('.craft/'))
      )
        fail('Commit existing project files before running Craft')
      const tree = run(ctx, store, 'hash-object', '-w', '-t', 'tree', '--stdin').trim()
      base = run(ctx, store, 'commit-tree', hash(tree), '-m', 'Craft empty baseline').trim()
    }
    run(ctx, store, 'update-ref', start, hash(base), zero(base))
  }
  // Restore a missing shallow boundary when recovering an older private store.
  if (
    ctx.s.base &&
    top &&
    probe(ctx, top, 'rev-parse', '--is-shallow-repository') === 'true' &&
    probe(ctx, store, 'rev-parse', '--is-shallow-repository') === 'false' &&
    !ctx.s.prior
  ) {
    const boundaries = run(ctx, top, 'rev-parse', '--path-format=absolute', '--git-path', 'shallow').trim()
    const lines = readFileSync(boundaries, 'utf8')
      .trim()
      .split('\n')
      .map((h) => hash(h))
    const present = lines.filter((h) => probe(ctx, store, 'cat-file', '-t', h) === 'commit')
    if (present.length) atomic(ctx.file('git-repo/shallow'), `${present.join('\n')}\n`)
  }
  if (ctx.s.base && ctx.s.base !== base) fail('Session base does not match its Git repository')
  if (!ref(ctx, store, integration)) run(ctx, store, 'update-ref', integration, hash(base), zero(base))
  if (!ctx.s.base || !ctx.s.head) {
    ctx.s.base = base
    ctx.s.head = hash(ref(ctx, store, integration))
    ctx.save()
    event(ctx, `Prepared isolated Git baseline ${base}`)
  }
  return cleanTree(ctx, 'planner', base)
}

function taskName(t: Task) {
  if (!ID.test(t.id) || !Number.isSafeInteger(t.attempt) || t.attempt < 0)
    fail('Invalid task or attempt ID')
  return `${t.id}-${t.attempt}`
}
const workerPath = (ctx: Session, t: Task) => ctx.file(`worker-${taskName(t)}`)
const marker = (t: Task) => `Craft ${taskName(t)} · ${clean(t.title).replace(/\s+/g, ' ').slice(0, 95)}`
function taskCommit(ctx: Session, path: string, t: Task, sha: string) {
  if (run(ctx, path, 'show', '-s', '--format=%P%n%s', hash(sha)).trim() !== `${hash(t.base)}\n${marker(t)}`)
    fail('Unexpected worker Git commit; workers must not use Git')
}

export function workerTree(ctx: Session, t: Task): string {
  const path = workerPath(ctx, t),
    store = repo(ctx),
    workerBase = `refs/craft/workers/${taskName(t)}`
  if (t.path !== path) {
    if (t.attempt > 0) {
      const previous = { ...t, attempt: t.attempt - 1 },
        old = workerPath(ctx, previous)
      if (existsSync(old)) {
        const previousBase = hash(ref(ctx, store, `refs/craft/workers/${taskName(previous)}`) || t.base)
        checkout(ctx, old, previousBase)
        const usable = (name: string) => {
          if (excluded(name)) return false
          try {
            validatePath(old, name)
            return true
          } catch {
            return false
          }
        }
        const changed = lines(
          run(ctx, old, 'diff', '--no-renames', '--name-only', '-z', previousBase, '--'),
        ).filter(usable)
        let saved = changed.length ? patch(ctx, old, [previousBase], false, changed) : ''
        for (const name of lines(run(ctx, old, 'ls-files', '--others', '--exclude-standard', '-z'))) {
          if (saved.length >= 64000) break
          if (!usable(name)) continue
          if (!lstatSync(safe(old, name), { throwIfNoEntry: false })?.isFile()) continue
          saved += `\n${patch(ctx, old, ['--no-index', '--', '/dev/null', name], true)}`
        }
        atomic(ctx.file(`repair-${taskName(t)}.patch`), saved.slice(0, 64000))
      }
    }
    const pinned = ref(ctx, store, workerBase),
      base = hash(pinned || ctx.s.head)
    if (!pinned) run(ctx, store, 'update-ref', workerBase, base, zero(base))
    t.path = path
    t.base = base
    delete t.sha
    delete t.files
    ctx.save()
    event(ctx, `Allocated worker checkout ${relative(ctx.root, path)}`, t)
  }
  checkout(ctx, path, hash(t.base))
  const head = hash(ref(ctx, path, 'HEAD'))
  if (head !== t.base) taskCommit(ctx, path, t, head)
  return path
}

function excluded(path: string) {
  return path
    .split('/')
    .some((part) =>
      /^(?:\.craft|\.git|\.tirion|node_modules|\.ssh|\.aws|\.gnupg|\.env(?:\..*)?|\.netrc|\.npmrc|\.pypirc|.*credentials.*|id_(?:rsa|dsa|ecdsa|ed25519).*|.*\.(?:pem|key|p12|pfx))$/i.test(
        part,
      ),
    )
}
function validatePath(root: string, name: string) {
  if (
    isAbsolute(name) ||
    name.includes('\\') ||
    name.includes('\uFFFD') ||
    /\p{Cc}/u.test(name) ||
    name.split('/').some((p) => !p || p === '.' || p === '..')
  )
    fail('Unsafe worker file path')
  const path = safe(root, name),
    stat = lstatSync(path, { throwIfNoEntry: false })
  if (stat && !stat.isFile() && !stat.isDirectory()) fail(`Unsupported worker file: ${name}`)
}

export function commitTask(ctx: Session, t: Task): string {
  const path = workerPath(ctx, t),
    base = hash(t.base)
  if (t.path !== path || !existsSync(path)) fail('Missing task checkout')
  checkout(ctx, path, base)
  let head = hash(ref(ctx, path, 'HEAD'))
  if (head === base) {
    if (t.sha) fail('Recorded task commit is missing from worker checkout')
    if (run(ctx, path, 'diff', '--cached', '--name-only', '-z', base, '--'))
      run(ctx, path, 'reset', '--mixed', base)
    const changed = lines(run(ctx, path, 'diff', '--no-renames', '--name-only', '-z', base, '--')).concat(
      lines(run(ctx, path, 'ls-files', '--others', '--exclude-standard', '-z')),
    )
    for (const name of changed) validatePath(path, name)
    const files = [...new Set(changed.filter((name) => !excluded(name)))].filter(
      (name) => !lstatSync(safe(path, name), { throwIfNoEntry: false })?.isDirectory(),
    )
    if (!files.length) fail('Task has no eligible changes to commit')
    for (const name of files) run(ctx, path, 'add', '-A', '--', name)
    const staged = lines(
      run(ctx, path, 'diff', '--cached', '--no-renames', '--name-only', '-z', base, '--'),
    )
    if (!staged.length || staged.some((name) => excluded(name) || !files.includes(name)))
      fail('Unexpected or empty staged task changes')
    const entries = lines(run(ctx, path, 'ls-files', '--stage', '-z', '--', ...staged))
    if (entries.some((entry) => !/^100(?:644|755) /.test(entry)))
      fail('Task may not stage symlinks or nested Git repositories')
    run(
      ctx,
      path,
      'commit',
      '-m',
      marker(t),
      '-m',
      `Craft-Agent: worker\nCraft-Task: ${t.id}\nCraft-Attempt: ${t.attempt}`,
    )
    head = hash(ref(ctx, path, 'HEAD'))
  }
  taskCommit(ctx, path, t, head)
  if (t.sha && head !== t.sha) fail('Worker commit changed after recording')
  const files = lines(run(ctx, path, 'diff', '--no-renames', '--name-only', '-z', base, head, '--'))
  if (!files.length || files.some(excluded)) fail('Unsafe or empty task commit')
  for (const name of files) validatePath(path, name)
  const branch = `refs/heads/task-${taskName(t)}`
  const taskHead = ref(ctx, repo(ctx), branch)
  if (!taskHead) run(ctx, repo(ctx), 'update-ref', branch, head, zero(head))
  else if (taskHead !== head) fail('Task branch already points to a different commit')
  if (!t.sha || !t.files) {
    t.sha = head
    t.files = files
    ctx.save()
    event(ctx, `Committed worker changes ${head}`, t)
  }
  return head
}

function patch(ctx: Session, path: string, revisions: string[], noIndex = false, paths: string[] = []) {
  try {
    return clean(
      git(
        ctx,
        path,
        [
          'diff',
          '--no-ext-diff',
          '--no-textconv',
          '--no-renames',
          '--no-color',
          ...revisions,
          ...(noIndex ? [] : ['--', ...paths]),
        ],
        false,
        512 * 1024,
        noIndex,
      ) ?? '',
    ).slice(0, 64000)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOBUFS')
      return '[Patch omitted: exceeds reviewer size limit]'
    throw error
  }
}

export function diff(ctx: Session, t: Task): string {
  return patch(ctx, repo(ctx), [hash(t.base), hash(t.sha)])
}

function mergeMatches(ctx: Session, path: string, sha: string, base: string, worker: string) {
  return run(ctx, path, 'show', '-s', '--format=%P', sha).trim() === `${base} ${worker}`
}

export function candidate(ctx: Session, t: Task): { path: string; sha: string } {
  const base = hash(ctx.s.head),
    worker = hash(t.sha),
    store = repo(ctx)
  const current = ref(ctx, store, integration),
    name = ctx.file(`candidate-${taskName(t)}`)
  if (current !== base) {
    if (
      current &&
      existsSync(name) &&
      ref(ctx, name, 'HEAD') === current &&
      mergeMatches(ctx, store, current, base, worker)
    )
      return { path: name, sha: current }
    fail('Integration state is out of sync with this candidate')
  }
  taskCommit(ctx, store, t, worker)
  // Calculate the tree without touching a checkout, its index, or the stash.
  // Only a clean merge can materialize a two-parent candidate for validation.
  if (existsSync(name)) {
    const previous = checkout(ctx, name, base)
    const prior = hash(ref(ctx, previous, 'HEAD'))
    if (mergeMatches(ctx, previous, prior, base, worker)) {
      const path = cleanTree(ctx, `candidate-${taskName(t)}`, prior)
      return { path, sha: prior }
    }
    run(ctx, store, 'worktree', 'remove', '--force', '--', previous)
  }
  const tree = hash(run(ctx, store, 'merge-tree', '--write-tree', '--name-only', base, worker).trim())
  const sha = hash(
    run(
      ctx,
      store,
      'commit-tree',
      tree,
      '-p',
      base,
      '-p',
      worker,
      '-m',
      `Craft integrate ${taskName(t)}`,
    ).trim(),
  )
  const path = checkout(ctx, name, sha)
  if (!mergeMatches(ctx, path, sha, base, worker))
    fail('Git did not produce the expected integration merge')
  event(ctx, `Created integration candidate ${sha}`, t)
  return { path, sha }
}

export function accept(ctx: Session, t: Task, sha: string): void {
  hash(sha)
  const base = hash(ctx.s.head),
    store = repo(ctx),
    current = ref(ctx, store, integration)
  if (t.state === 'merged' && t.merge === sha) return
  const path = ctx.file(`candidate-${taskName(t)}`)
  if (
    !existsSync(path) ||
    ref(ctx, path, 'HEAD') !== sha ||
    !mergeMatches(ctx, store, sha, base, hash(t.sha))
  )
    fail('Candidate does not match this task and integration head')
  if (current !== sha) {
    checkout(ctx, path, sha)
    if (run(ctx, path, 'status', '--porcelain=v1', '-z', '--untracked-files=no'))
      fail('Candidate tracked files changed during validation')
    if (current !== base) fail('Integration head moved before acceptance')
    run(ctx, store, 'update-ref', integration, sha, base)
  }
  ctx.s.head = sha
  ctx.s.sonar = ctx.s.config.sonarProject ? 'pending' : 'unconfigured'
  t.merge = sha
  t.state = 'merged'
  ctx.s.queue = ctx.s.queue.filter((id) => id !== t.id)
  ctx.save()
  event(ctx, `Accepted integration candidate ${sha}`, t)
}

export function project(ctx: Session): string {
  return cleanTree(ctx, 'project', hash(ctx.s.head))
}

export function deliver(ctx: Session): string {
  const sha = hash(ctx.s.head),
    branch = ctx.s.branch,
    name = `refs/heads/${branch}`
  if (branch !== `craft/${ctx.s.id}`) fail('Invalid Craft delivery branch')
  run(ctx, repo(ctx), 'check-ref-format', name)
  if (ref(ctx, repo(ctx), integration) !== sha) fail('Recover pending integration before delivery')
  const path = project(ctx)
  if (!source(ctx)) {
    if (readdirSync(ctx.root).some((name) => name !== '.craft'))
      fail('Project directory is no longer empty; cannot initialize delivery repository')
    run(ctx, ctx.root, 'init', '--template=', `--object-format=${sha.length === 64 ? 'sha256' : 'sha1'}`)
  }
  if (probe(ctx, ctx.root, 'symbolic-ref', '-q', name)) fail('Delivery branch must not be a symbolic ref')
  const existing = ref(ctx, ctx.root, name)
  if (existing !== undefined && existing !== sha)
    fail(`Delivery branch already exists at a different commit: ${branch}`)
  if (existing === undefined) {
    if (probe(ctx, ctx.root, 'symbolic-ref', '-q', 'HEAD') === name)
      fail('Delivery branch would change the current checkout')
    fetch(ctx, ctx.root, repo(ctx), sha)
    run(ctx, ctx.root, 'update-ref', '--no-deref', name, sha, zero(sha))
    event(ctx, `Delivered local branch ${branch} at ${sha}`)
  }
  return `Craft changes are on local branch ${branch}. Your checkout was not changed. Run git switch ${branch} when ready, or inspect the clean checkout at ${relative(ctx.root, path)}.`
}
