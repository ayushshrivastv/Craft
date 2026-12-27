import { cpSync, symlinkSync } from 'node:fs'
import { safe } from './state.js'
import { spawn, spawnSync } from 'node:child_process'
import {
  constants,
  accessSync,
  closeSync,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { clean, iso, type Check, type Config, type Session, type Task } from './state.js'

type Command = { text: string; dir?: string; install?: boolean }
type Sandbox = { file: string; args: string[]; env: NodeJS.ProcessEnv; cwd: string }
const mac = process.platform === 'darwin'
const system = mac
  ? [
      '/bin',
      '/sbin',
      '/usr/bin',
      '/usr/sbin',
      '/usr/lib',
      '/usr/libexec',
      '/usr/share/icu',
      '/usr/share/zoneinfo',
      '/usr/share/locale',
      '/private/var/db/timezone',
      '/System/Library',
      '/Library/Developer/CommandLineTools',
      '/Applications/Xcode.app/Contents/Developer/usr',
      '/Applications/Xcode.app/Contents/Developer/Library',
      '/private/var/select',
      '/opt/homebrew/bin',
      '/opt/homebrew/Cellar',
      '/opt/homebrew/opt',
    ]
  : [
      '/bin',
      '/sbin',
      '/usr/bin',
      '/usr/sbin',
      '/usr/lib',
      '/usr/lib64',
      '/usr/share',
      '/lib',
      '/lib64',
      '/usr/local/go',
    ]
const path = [...system.filter((p) => /\/s?bin$/.test(p)), ...(!mac ? ['/usr/local/go/bin'] : [])]
const executable = (p: string) => {
  try {
    accessSync(p, constants.X_OK)
    return true
  } catch {
    return false
  }
}
const backend = mac ? '/usr/bin/sandbox-exec' : ['/usr/bin/bwrap', '/bin/bwrap'].find(executable)
const inside = (base: string, p: string) => {
  const r = relative(base, p)
  return r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r)
}
const sensitive = /^(?:\.git|\.craft|\.env(?:[.-].*)?|\.npmrc|\.netrc|\.pypirc|\.ssh|\.aws|\.gnupg)$/i
const q = JSON.stringify
const active = new Set<() => void>()
let cancellation = 0
export function cancelChecks(): void {
  cancellation++
  for (const stop of active) stop()
}

function sandbox(root: string, scratch: string, cmd: Command, network: boolean): Sandbox {
  if (!backend || !executable(backend) || (!mac && process.platform !== 'linux'))
    throw Error('No supported sandbox executable')
  const cwd = cmd.dir ? realpathSync(join(root, cmd.dir)) : root
  if (!inside(root, cwd)) throw Error('Check directory escapes worktree')
  const node = realpathSync(process.execPath)
  const npm =
    realpathIfPresent(join(dirname(node), 'npm')) ??
    process.env.PATH?.split(':')
      .map((p) => realpathIfPresent(join(p, 'npm')))
      .find((p) => p && executable(p))
  const npmRoot = npm && basename(npm) === 'npm-cli.js' ? dirname(dirname(npm)) : undefined
  const bun = process.env.PATH?.split(':')
    .map((p) => realpathIfPresent(join(p, 'bun')))
    .find((p) => p && executable(p))
  const dirs = system.filter(existsSync)
  const files = [node, ...(bun ? [bun] : [])]
  const empty = join(scratch, 'empty')
  const networkFiles = network
    ? [
        '/etc/resolv.conf',
        '/etc/hosts',
        '/etc/nsswitch.conf',
        '/etc/ssl/certs',
        '/etc/ssl/cert.pem',
        '/private/etc/resolv.conf',
        '/private/etc/hosts',
        '/private/etc/ssl',
      ]
    : []
  const masked: string[] = []
  // Do not expose host sockets, device nodes or writable aliases of outside files.
  function inspect(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name)
      if (sensitive.test(entry.name)) {
        masked.push(p)
        continue
      }
      if (entry.isDirectory()) inspect(p)
      else if (!entry.isSymbolicLink()) {
        const st = lstatSync(p)
        if (!st.isFile() || st.nlink !== 1) throw Error(`Unsafe worktree entry: ${relative(root, p)}`)
      }
    }
  }
  inspect(root)
  const home = mac ? join(scratch, 'home') : '/tmp/home'
  const temp = mac ? join(scratch, 'tmp') : '/tmp/tmp'
  if (mac && bun) symlinkSync(bun, join(scratch, 'bun'))
  if (mac && npmRoot && npm) symlinkSync(npm, join(scratch, 'npm'))
  const bins = mac
    ? [
        scratch,
        '/Applications/Xcode.app/Contents/Developer/usr/bin',
        dirname(node),
        ...(bun ? [dirname(bun)] : []),
        ...path,
      ]
    : ['/tool', ...path]
  const env = {
    PATH: bins.join(':'),
    HOME: home,
    TMPDIR: temp,
    TMP: temp,
    TEMP: temp,
    LANG: 'C',
    CI: 'true',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    NPM_CONFIG_USERCONFIG: '/dev/null',
    NPM_CONFIG_GLOBALCONFIG: '/dev/null',
    PIP_CONFIG_FILE: '/dev/null',
    PYTEST_DISABLE_PLUGIN_AUTOLOAD: '1',
  }
  const shell = ['/bin/sh', '-c', cmd.text]
  if (mac) {
    const sub = (items: string[]) => items.map((p) => `(subpath ${q(p)})`).join(' ')
    const literal = (items: string[]) => items.map((p) => `(literal ${q(p)})`).join(' ')
    const devices = ['/dev/null', '/dev/zero', '/dev/random', '/dev/urandom']
    const readable = [root, scratch, ...dirs, ...(npmRoot ? [npmRoot] : []), ...networkFiles].flatMap(
      (p) => [p, realpathIfPresent(p) ?? p],
    )
    const parents = new Set<string>()
    for (const item of [...readable, ...files, '/private/var/select/sh']) {
      for (let dir = dirname(item); dir !== '/'; dir = dirname(dir)) parents.add(dir)
    }
    const profile = `(version 1)(deny default)(allow process-fork process-exec sysctl-read)(allow signal (target same-sandbox))
   (allow file-read* (literal "/" "/private/var/select/sh"))(allow file-read* ${literal([...parents])})(allow file-read-metadata (literal "/" "/private" "/private/var" "/private/var/db" "/dev" "/usr" "/System"))
   (allow file-read* ${sub(readable)} ${literal([...files, ...devices, '/private/var/db/dyld'])} (subpath "/private/var/db/dyld"))
   (allow file-write* ${sub([root, scratch])} (literal "/dev/null"))
   (deny file-read* file-write* (require-all (subpath ${q(root)}) (regex #"^${root.replace(/[^a-zA-Z0-9_/-]/g, '[[:print:]]')}/(.*/)?([.]git|[.]craft|[.]env([.-][^/]*)?|[.]npmrc|[.]netrc|[.]pypirc|[.]ssh|[.]aws|[.]gnupg)(/|$)")))
   ${masked.length ? `(deny file-read* file-write* ${sub(masked)})` : ''}
   ${network ? '(allow network-outbound)(allow mach-lookup (global-name "com.apple.mDNSResponder"))' : '(deny network*)'}`
    return { file: backend, args: ['-p', profile, ...shell], env, cwd }
  }
  const args = [
    '--unshare-all',
    '--die-with-parent',
    '--cap-drop',
    'ALL',
    ...(network ? ['--share-net'] : []),
    '--dev',
    '/dev',
    '--proc',
    '/proc',
  ]
  for (const p of [...dirs, ...networkFiles].filter(existsSync)) args.push('--ro-bind', p, p)
  args.push('--bind', root, '/work', '--bind', scratch, '/tmp', '--ro-bind', node, '/tool/node')
  if (bun) args.push('--ro-bind', bun, '/tool/bun')
  if (npmRoot) args.push('--ro-bind', npmRoot, '/npm', '--symlink', '/npm/bin/npm-cli.js', '/tool/npm')
  for (const p of masked) {
    const st = lstatSync(p)
    if (st.isSymbolicLink()) throw Error(`Sensitive path is a symbolic link: ${relative(root, p)}`)
    args.push(
      '--ro-bind',
      st.isDirectory() ? join(scratch, 'empty-dir') : empty,
      join('/work', relative(root, p)),
    )
  }
  return {
    file: backend,
    args: [
      ...args,
      '--remount-ro',
      '/proc',
      '--remount-ro',
      '/',
      '--chdir',
      join('/work', relative(root, cwd)),
      '--',
      ...shell,
    ],
    env,
    cwd: root,
  }
}

function realpathIfPresent(p: string) {
  try {
    return realpathSync(p)
  } catch {
    return undefined
  }
}
function scratchDir() {
  const p = realpathSync(mkdtempSync('/tmp/craft-check-'))
  for (const name of ['home', 'tmp', 'empty-dir']) mkdirSync(join(p, name), { mode: 0o700 })
  writeFileSync(join(p, 'empty'), '', { mode: 0o400 })
  return p
}

export function sandboxAvailable(): boolean {
  let scratch: string | undefined
  try {
    scratch = scratchDir()
    const root = join(scratch, 'probe')
    mkdirSync(root)
    const { file, args, env } = sandbox(root, scratch, { text: ':' }, false)
    return (
      spawnSync(file, args, { env, cwd: root, stdio: 'ignore', timeout: 3000, killSignal: 'SIGKILL' })
        .status === 0
    )
  } catch {
    return false
  } finally {
    if (scratch) rmSync(scratch, { recursive: true, force: true })
  }
}

function manifest(dir: string) {
  const p = join(dir, 'package.json')
  if (!existsSync(p)) return undefined
  const fd = openSync(p, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const st = fstatSync(fd)
    if (!st.isFile() || st.size > 1024 * 1024) throw Error('Unsafe package.json')
    const buf = Buffer.alloc(st.size)
    const size = readSync(fd, buf, 0, buf.length, null)
    return JSON.parse(buf.toString('utf8', 0, size)) as {
      scripts?: Record<string, string>
      dependencies?: object
      devDependencies?: object
      optionalDependencies?: object
      workspaces?: unknown
      packageManager?: string
    }
  } finally {
    closeSync(fd)
  }
}

function discover(root: string, config: Config): Command[] {
  const has = (p: string) => existsSync(join(root, p))
  if (config.checks.length) return config.checks.map((text) => ({ text }))
  const pkg = manifest(root)
  const bun = has('bun.lock') || has('bun.lockb') || pkg?.packageManager?.startsWith('bun@')
  const manager = bun ? 'bun' : 'npm'
  const opencode = !!(bun && pkg?.workspaces && has('packages/opencode/package.json'))
  const commands: Command[] = []
  if (opencode)
    commands.push(
      { text: 'bun typecheck', dir: 'packages/opencode' },
      { text: 'bun run test', dir: 'packages/opencode' },
    )
  else if (pkg)
    for (const name of ['build', 'typecheck', 'test']) {
      const script = pkg.scripts?.[name]
      if (typeof script === 'string' && script.trim() && !/no test specified/i.test(script))
        commands.push({ text: `${manager} run ${name}` })
    }
  const scripted = commands.length > 0
  if (!commands.some((c) => /\btest$/.test(c.text))) {
    const tests = (dir: string): boolean =>
      readdirSync(dir, { withFileTypes: true }).some((e) => {
        if (e.name.startsWith('.') || e.name === 'node_modules') return false
        const p = join(dir, e.name)
        return e.isDirectory()
          ? tests(p)
          : e.isFile() &&
              (/^test\.[cm]?js$/.test(e.name) ||
                /(?:^test[-_]|[._-]test\.)(?:.*\.)?[cm]?js$/.test(e.name) ||
                (basename(dir) === 'test' && /\.[cm]?js$/.test(e.name)))
      })
    if (tests(root)) commands.push({ text: 'node --test' })
  }
  if (has('Cargo.toml')) commands.push({ text: 'cargo test --offline' })
  if (has('go.mod')) commands.push({ text: 'go test ./...' })
  if (['pytest.ini', 'pyproject.toml', 'setup.cfg', 'test', 'tests'].some(has)) {
    const pythonTests = (dir: string): boolean =>
      readdirSync(dir, { withFileTypes: true }).some((e) =>
        e.isDirectory()
          ? !e.name.startsWith('.') && e.name !== 'node_modules' && pythonTests(join(dir, e.name))
          : e.isFile() && /^(?:test_.*|.*_test)\.py$/.test(e.name),
      )
    if (pythonTests(root)) commands.push({ text: 'python3 -m pytest -q' })
  }
  if (
    scripted &&
    (opencode ||
      [pkg?.dependencies, pkg?.devDependencies, pkg?.optionalDependencies].some(
        (d) => d && Object.keys(d).length,
      )) &&
    !lstatSync(join(root, 'node_modules'), { throwIfNoEntry: false })?.isDirectory()
  ) {
    const text = bun
      ? `bun install --ignore-scripts${has('bun.lock') || has('bun.lockb') ? ' --frozen-lockfile' : ''}${config.network ? '' : ' --prefer-offline'}`
      : `npm ${has('package-lock.json') || has('npm-shrinkwrap.json') ? 'ci' : 'install --no-package-lock'} --ignore-scripts --no-audit --no-fund${config.network ? '' : ' --offline'}`
    commands.unshift({ text, install: true })
  }
  return commands
}

const outputLimit = 16 * 1024
async function execute(
  root: string,
  command: Command,
  config: Config,
): Promise<{ ok: boolean; output: string }> {
  const scratch = scratchDir()
  try {
    const { file, args, env, cwd } = sandbox(root, scratch, command, !!command.install && config.network)
    return await new Promise((resolve) => {
      const child = spawn(file, args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
      let bytes = 0,
        truncated = false,
        done = false
      const chunks: Buffer[] = []
      let tail = Buffer.alloc(0)
      const capture = (data: Buffer) => {
        tail = Buffer.concat([tail, data]).subarray(-4096)
        if (bytes + data.length > outputLimit) truncated = true
        const portion = data.subarray(0, outputLimit - bytes)
        if (portion.length) {
          chunks.push(portion)
          bytes += portion.length
        }
      }
      const kill = () => {
        if (child.pid)
          try {
            process.kill(-child.pid, 'SIGKILL')
          } catch {
            /* already gone */
          }
      }
      const finish = (ok: boolean, status: string) => {
        if (done) return
        done = true
        clearTimeout(timer)
        active.delete(stop)
        kill()
        child.stdout.destroy()
        child.stderr.destroy()
        let text = Buffer.concat(chunks).toString('utf8')
        if (truncated)
          text = `${text.slice(0, outputLimit - 4096)}\n[output truncated]\n${tail.toString('utf8')}`
        resolve({ ok, output: status + (text ? `\n${text}` : '') })
      }
      const stop = () => finish(false, 'Cancelled (process group killed)')
      const timer = setTimeout(
        () => finish(false, `Timed out after ${config.timeout}s (process group killed)`),
        config.timeout * 1000,
      )
      active.add(stop)
      child.stdout.on('data', capture)
      child.stderr.on('data', capture)
      child.once('error', (err) => finish(false, `Launch failed: ${err.message}`))
      child.once('exit', kill)
      child.once('close', (code, signal) =>
        finish(code === 0, code === null ? `Signal ${signal}` : `Exit ${code}`),
      )
    })
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

export async function validate(
  ctx: Session,
  cwd: string,
  stage: string,
  sha: string,
  t?: Task,
): Promise<Check[]> {
  const s = ctx.s,
    generation = cancellation,
    results: Check[] = []
  const record = (cmd: string, ok: boolean, output: string) => {
    const check: Check = { cmd: clean(cmd), ok, output: clean(output), date: iso(), stage, sha }
    results.push(check)
    s.checks.push(check)
    t?.checks.push(check)
    ctx.event(t?.id ?? 'verifier', 'check', `${ok ? 'PASS' : 'FAIL'} ${check.cmd}\n${check.output}`)
    ctx.save()
  }
  let root: string, commands: Command[]
  try {
    root = realpathSync(cwd)
    if (
      inside(root, realpathSync(homedir())) ||
      inside(root, process.execPath) ||
      system.some((p) => inside(p, root))
    )
      throw Error('Expected an isolated worktree')
    for (const folder of s.config.dependencyCopies) {
      const from = safe(ctx.root, folder)
      const to = safe(root, folder)
      if (!lstatSync(from).isDirectory()) throw Error(`Missing dependency folder ${folder}`)
      if (!existsSync(to)) {
        // A separate copy, never a writable link to the developer's checkout.
        if (mac) {
          const cp = spawnSync('/bin/cp', ['-cR', from, to], { encoding: 'utf8', timeout: 180000 })
          if (cp.status !== 0) throw Error(`Could not clone dependencies: ${cp.stderr}`)
        } else
          cpSync(from, to, { recursive: true, verbatimSymlinks: true, errorOnExist: true, force: false })
      }
    }
    commands = discover(root, s.config)
  } catch (err) {
    record('validation discovery', false, String(err))
    return results
  }
  if (!commands.length) {
    record('validation discovery', false, 'No meaningful automated validation found')
    return results
  }
  for (const command of commands) {
    const label = command.dir ? `${command.dir}: ${command.text}` : command.text
    if (generation !== cancellation) {
      record(label, false, 'Cancelled before launch')
      break
    }
    let result: { ok: boolean; output: string }
    try {
      result = await execute(root, command, s.config)
    } catch (err) {
      result = { ok: false, output: `Sandbox setup failed: ${String(err)}` }
    }
    record(label, result.ok, result.output)
  }
  return results
}
