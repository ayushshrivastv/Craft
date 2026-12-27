#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, realpathSync, readFileSync, openSync, closeSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  Session,
  create,
  list,
  load,
  alive,
  config,
  clean,
  init,
  read,
  safe,
  directory,
  settings,
  atomic,
  type State,
  type Config,
} from './state.js'
import { sandboxAvailable } from './checks.js'
import { runtimeRows, clip } from './tui-view.js'
import { tui } from './tui.js'

const root = realpathSync(process.cwd())
const cli = fileURLToPath(import.meta.url)
const version = read<{ version: string }>(join(cli, '../../package.json')).version
const help = `
  CRAFT  ${version}

  craft                           Interactive terminal
  craft init                      Prepare private session storage
  craft login [--codex]           ChatGPT via Tirion or another provider
  craft doctor                    Check tools, provider and isolation
  craft run "objective"           Build on an isolated branch
  craft plan "objective"          Plan without editing project code
  craft resume [id]               Reattach or restore a session
  craft stop [id]                 Interrupt a run and save state
  craft sessions                  List local sessions
  craft status|agents [id]        Inspect progress
  craft logs [id] [--tail N]      Read session logs
  craft runtime [id]              Inspect Omega checkpoints and Tirion tools
  craft report [id] [--json]      Read the morning report
  craft quality [id]              Check SonarQube Cloud for the exact revision
  craft config [key value]        Read or change project settings

  --detach         Leave the controller running after disconnect
  --at ISO_DATE    Schedule a detached run on this host
  --file PATH      Read an objective from a file inside the project
  --check COMMAND  Run in the validator sandbox (repeatable)
  --workers N      Concurrency (1–12, default 3)
  --minutes N      Total wall-clock budget (default 480)
  --timeout N      Per-agent timeout in seconds (default 900)
  --model NAME     Override the Tirion model
  --provider NAME  Select a Tirion provider profile
  --network        Allow dependency installation network access
  --tail N         Show only the last N log events (positive integer)
  --json           Machine-readable output
  --help, --version

  In a session use Tab for agents and Ctrl+P for commands.
  Use craft login --codex only with an existing ChatGPT login in Codex.
`
const { values: f, positionals: args } = parseArgs({
  allowPositionals: true,
  options: {
    help: { type: 'boolean', short: 'h' },
    version: { type: 'boolean', short: 'V' },
    detach: { type: 'boolean' },
    codex: { type: 'boolean' },
    network: { type: 'boolean' },
    at: { type: 'string' },
    file: { type: 'string' },
    workers: { type: 'string' },
    minutes: { type: 'string' },
    timeout: { type: 'string' },
    model: { type: 'string' },
    provider: { type: 'string' },
    check: { type: 'string', multiple: true },
    tail: { type: 'string' },
    json: { type: 'boolean' },
  },
})
const [command, arg, ...rest] = args
const json = (x: unknown) => console.log(JSON.stringify(x, null, 2))
const cfgPath = () => safe(root, '.craft/config.json')
const authBase = resolve(process.env.CRAFT_HOME || join(homedir(), '.config', 'craft'))
const codexHome = join(authBase, 'tirion-codex')
const profile = 'openai_codex'
const codexPath = resolve(process.env.CODEX_HOME || join(homedir(), '.codex'), 'auth.json')
const codexSettings = join(codexHome, 'config', 'user-settings.toml')
const prefsPath = join(authBase, 'account.json')
const usingCodex = () =>
  existsSync(codexSettings) &&
  existsSync(prefsPath) &&
  read<{ enabled?: boolean }>(prefsPath).enabled !== false
const originalHome = process.env.TIRION_HOME
const originalAuth = process.env.TIRION_OPENAI_CODEX_AUTH_FILE
function resetProfile() {
  if (originalHome === undefined) delete process.env.TIRION_HOME
  else process.env.TIRION_HOME = originalHome
  if (originalAuth === undefined) delete process.env.TIRION_OPENAI_CODEX_AUTH_FILE
  else process.env.TIRION_OPENAI_CODEX_AUTH_FILE = originalAuth
}
function activate(provider = options().provider) {
  if (!usingCodex() || provider !== profile) return
  process.env.TIRION_HOME = codexHome
  process.env.TIRION_OPENAI_CODEX_AUTH_FILE = codexPath
}
function options() {
  const o = config(root)
  if (f.provider) o.provider = f.provider
  if (usingCodex() && (!o.provider || o.provider === profile)) {
    const prefs = read<{ model: string }>(join(authBase, 'account.json'))
    o.provider = profile
    o.model ||= prefs.model
  }
  if (f.workers) o.concurrency = Number(f.workers)
  if (f.minutes) o.minutes = Number(f.minutes)
  if (f.timeout) o.timeout = Number(f.timeout)
  if (f.model) o.model = f.model
  if (f.check) o.checks = f.check
  if (f.network) o.network = true
  return settings.parse(o)
}
function bin(cmd: string, args: string[]) {
  const x = spawnSync(cmd, args, { encoding: 'utf8', timeout: 25000, maxBuffer: 8 * 1024 * 1024 })
  if (x.status !== 0)
    throw Error(
      `${cmd} ${args[0]} failed. ${clean(x.error?.message || x.stderr || 'Check installation and provider access.').slice(0, 320)}`,
    )
  return x.stdout.trim()
}
function auth(c: Config) {
  const items = JSON.parse(bin('tirion', ['auth', 'status', ...(c.provider ? [c.provider] : []), '--json']))
    .data.statuses
  return items.some(
    (a: { status: string; provider: string }) =>
      a.status === 'ok' && (!c.provider || a.provider === c.provider),
  )
}
function login(useCodex = false) {
  if (useCodex) {
    if (!existsSync(codexPath))
      throw Error('Run codex login with ChatGPT, or run craft login for a separate Tirion sign-in.')
    directory(authBase)
    directory(codexHome)
    directory(join(codexHome, 'config'))
    process.env.TIRION_HOME = codexHome
    process.env.TIRION_OPENAI_CODEX_AUTH_FILE = codexPath
    atomic(
      codexSettings,
      `[provider_profiles.openai_codex]\nauthentication = { primary = { source = "oauth_file", path = ${JSON.stringify(codexPath)} } }\n`,
    )
    if (!auth({ ...config(root), provider: profile }))
      throw Error('ChatGPT sign-in unavailable. Refresh it with codex login.')
    bin('tirion', ['providers', 'refresh', '--provider', profile])
    const models = JSON.parse(bin('tirion', ['providers', 'models', profile, '--json'])).data.models
    const ids: string[] = models
      .filter((x: { available_for_route: boolean }) => x.available_for_route)
      .map((x: { id: string }) => x.id)
    const model = f.model || (ids.includes('gpt-6.2-sol') ? 'gpt-6.2-sol' : ids[0])
    if (!model || !ids.includes(model))
      throw Error('No matching ChatGPT model available. Check tirion providers models openai_codex.')
    atomic(join(authBase, 'account.json'), { model })
    console.log(`ChatGPT connected via Tirion · ${model} · subscription limits apply`)
  } else {
    console.log(
      'Choose OpenAI → ChatGPT sign-in in Tirion for subscription access. API keys use separate billing.',
    )
    resetProfile()
    const x = spawnSync('tirion', ['auth', 'login', '--setup'], { stdio: 'inherit' })
    if (x.status !== 0) throw Error('Tirion setup did not finish. Install Tirion and retry craft login.')
    if (existsSync(prefsPath)) atomic(prefsPath, { enabled: false })
  }
}
function doctor() {
  const cfg = options()
  const check = (fn: () => string) => {
    try {
      return fn()
    } catch (e) {
      return clean(String(e))
    }
  }
  const projects = [
    ['bun.lock', 'bun'],
    ['bun.lockb', 'bun'],
    ['go.mod', 'go'],
    ['Cargo.toml', 'cargo'],
    ['pyproject.toml', 'python3'],
    ['package-lock.json', 'npm'],
  ]
  const projectTools = [
    ...new Set(projects.filter(([file]) => existsSync(join(root, file))).map(([, bin]) => bin)),
  ]
  const tools = {
    node: process.version,
    git: check(() => {
      const version = bin('git', ['--version'])
      const [major, minor] = version.match(/\d+/g)?.map(Number) ?? []
      if (!major || major < 2 || (major === 2 && minor < 38))
        throw Error('Git 2.38 or later required for merge-tree')
      return version
    }),
    tirion: check(() => bin('tirion', ['--version'])),
    provider: cfg.provider || 'Tirion default',
    model: cfg.model || 'Tirion default',
    ...Object.fromEntries(
      projectTools.map((tool) => [tool, check(() => bin(tool, [tool === 'go' ? 'version' : '--version']))]),
    ),
    account: check(() => (auth(cfg) ? 'configured' : 'missing · run craft login')),
    sandbox: sandboxAvailable() ? 'available' : 'unavailable · use sandbox-exec or install bubblewrap',
    omega: check(
      () =>
        read<{ version: string }>(
          fileURLToPath(new URL('../package.json', import.meta.resolve('@future-agi/omega-core'))),
        ).version,
    ),
  }
  if (f.json) json(tools)
  else for (const [k, v] of Object.entries(tools)) console.log(k.padEnd(12) + v)
  if (
    tools.account !== 'configured' ||
    tools.sandbox !== 'available' ||
    [tools.git, tools.tirion, tools.omega, ...projectTools.map((tool) => Reflect.get(tools, tool))].some(
      (s) => s.startsWith('Error'),
    )
  )
    process.exitCode = 1
}
function current() {
  const p = safe(root, '.craft/controller.lock')
  if (!existsSync(p)) return
  const lock = read<{ id: string; pid: number }>(p)
  if (alive(lock.pid)) return lock
}
async function dispatch(s: State, background: boolean) {
  const active = current()
  if (active && active.id !== s.id) throw Error(`Run ${active.id} is already active in this workspace.`)
  if (!active) {
    const ctx = new Session(root, s)
    const fd = openSync(ctx.file('controller.log'), 'a', 0o600)
    const child = spawn(process.execPath, [...process.execArgv, cli, '__controller', s.id], {
      cwd: root,
      detached: true,
      stdio: ['ignore', fd, fd],
    })
    closeSync(fd)
    child.unref()
    for (let i = 0; i < 150 && !current() && child.exitCode === null; i++) await sleep(80)
    if (!current() && !load(root, s.id).ended)
      throw Error(`Controller did not launch. See ${ctx.file('controller.log')}`)
  }
  if (current() && current()?.id !== s.id) throw Error('Another controller started concurrently.')
  if (background) return
  let offset = 0
  const signal = () => {
    console.log(`\nDetached · craft resume ${s.id}`)
    process.exit(0)
  }
  process.once('SIGINT', signal)
  try {
    for (;;) {
      const latest = load(root, s.id),
        ctx = new Session(root, latest)
      if (!f.json) {
        const events = ctx.events()
        for (const e of events.slice(offset))
          if (e.kind !== 'checkpoint') console.log(`${e.at.slice(11, 19)}  ${e.agent.padEnd(17)} ${e.text}`)
        offset = events.length
      }
      if (!current()) {
        if (f.json) json({ ...latest, status: latest.ended ? latest.status : 'interrupted' })
        else console.log(`\n${latest.problem || latest.answer || 'Interrupted'}\ncraft report ${s.id}`)
        if (!['completed', 'planned'].includes(latest.status)) process.exitCode = 1
        break
      }
      await sleep(450)
    }
  } finally {
    process.off('SIGINT', signal)
  }
}
async function submit(objective: string, mode: State['mode'], prior?: string, background = true) {
  const o = options()
  if (current()) throw Error('A run is active. Use craft resume or craft stop.')
  if (!auth(o)) throw Error('No active provider. Run craft login or craft login --codex.')
  const scheduled = f.at ? new Date(f.at).toISOString() : undefined
  const prev = prior ? load(root, prior) : undefined
  if (prev) objective = `${prev.objective}\n\nRevision ${prev.version + 1}\n${objective}`
  const s = create(root, objective, o, mode, scheduled, prev)
  await dispatch(s, background)
  return s.id
}
function stop(id: string) {
  const lock = current(),
    s = load(root, id)
  if (!lock || lock.id !== s.id || s.pid !== lock.pid) throw Error('No matching active session.')
  const cmd = bin('ps', ['-p', String(lock.pid), '-o', 'command='])
  if (!cmd.endsWith(`${cli} __controller ${s.id}`)) throw Error('Refusing to signal a different process.')
  process.kill(lock.pid, 'SIGTERM')
}
async function resume(id: string, background = true) {
  const s = load(root, id)
  if (['completed', 'planned', 'partial'].includes(s.status)) {
    if (!background) console.log(s.answer)
    return
  }
  if (f.minutes && !current()) {
    s.config.minutes = Number(f.minutes)
    settings.parse(s.config)
    new Session(root, s).save()
  }
  await dispatch(s, background)
}
function attachment(file: string) {
  const path = safe(root, file)
  if (statSync(path).size > 120000 || /(^|\/)(\.env|\.git|\.craft|\.ssh|\.npmrc)(\.|\/|$)/.test(file))
    throw Error('Use a non-sensitive project file up to 120KB.')
  if (
    !statSync(path).isFile() ||
    /(^|\/)(?:\.aws|\.netrc|\.pypirc|id_rsa|id_ed25519|.*\.(?:pem|key|pfx|p12))$/i.test(file)
  )
    throw Error('Expected a non-sensitive project file.')
  return readFileSync(path, 'utf8')
}
function validSessionRow({ objective, status, ended, pid, created, mode, phase, tasks, agents, checks }: State) {
  return (
    typeof created === 'string' &&
    (mode === 'plan' || mode === 'build') &&
    typeof phase === 'string' &&
    Array.isArray(tasks) &&
    Array.isArray(agents) &&
    Array.isArray(checks) &&
    typeof objective === 'string' &&
    ['pending', 'running', 'planned', 'completed', 'partial', 'interrupted', 'failed'].includes(status) &&
    (ended === undefined || (typeof ended === 'string' && Number.isFinite(Date.parse(ended)))) &&
    (pid === undefined || (Number.isSafeInteger(pid) && pid >= 2))
  )
}

async function main() {
  if (f.help) return console.log(help)
  if (f.version) return console.log(version)
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 22 || (major === 22 && minor < 18))
    throw Error('Craft needs Node.js 22.18 or later. Use Node.js 24 LTS.')
  if (command !== 'login' && command !== '__controller') activate()
  if (!command) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) return console.log(help)
    return tui(
      root,
      submit,
      resume,
      stop,
      async (codex) => login(codex),
      options,
      () => (auth(options()) ? '●  Tirion connected' : 'Sign in with /login'),
      attachment,
    )
  }
  if (command === 'login') return login(!!f.codex)
  if (command === 'doctor') return doctor()
  if (command === 'init') {
    console.log(init(root))
    return
  }
  if (command === 'config') {
    let cfg = config(root)
    if (arg) {
      if (!rest.length) throw Error('Supply a value. Example: craft config concurrency 3')
      const raw = rest.join(' ')
      let v: unknown = raw
      try {
        v = JSON.parse(raw)
      } catch {}
      cfg = settings.parse({ ...cfg, [arg]: v })
      init(root)
      atomic(cfgPath(), cfg)
    }
    return json(options())
  }
  if (command === '__controller') {
    process.umask(0o077)
    const { run } = await import('./runtime.js')
    const ctx = new Session(root, load(root, arg))
    activate(ctx.s.config.provider)
    await run(ctx)
    return
  }
  if (command === 'plan' || command === 'run') {
    let input = args.slice(1).join(' ')
    if (f.file) {
      input += (input ? '\n\n' : '') + attachment(f.file)
    }
    if (!input && !process.stdin.isTTY) input = readFileSync(0, 'utf8')
    const detached = !!(f.detach || f.at)
    const id = await submit(input, command === 'plan' ? 'plan' : 'build', undefined, detached)
    if (detached) f.json ? json({ id }) : console.log(`Session ${id} · craft resume ${id}`)
    return
  }
  if (command === 'sessions') {
    const rows = list(root, { includeUnreadable: true }).map((id) => {
      const unreadable = { id, status: 'unreadable', objective: '—' }
      try {
        if (!statSync(safe(root, `.craft/sessions/${id}/state.json`)).isFile()) return unreadable
        const s = load(root, id)
        if (validSessionRow(s)) {
          return {
            id,
            status: s.ended || alive(s.pid) ? s.status : 'interrupted',
            objective: clean(s.objective.split('\n')[0]).slice(0, 100),
          }
        }
      } catch {
        // An unreadable session should not hide the other rows.
      }
      return unreadable
    })
    return f.json ? json(rows) : console.table(rows)
  }
  if (!['resume', 'stop', 'status', 'agents', 'runtime', 'logs', 'report', 'quality'].includes(command))
    throw Error('Unknown command. Try craft --help.')
  if (command === 'logs') {
    const tail = Number(f.tail)
    if (f.tail !== undefined && (/\D/.test(f.tail) || !Number.isSafeInteger(tail) || tail < 1))
      throw Error('--tail must be a positive decimal integer within the safe integer range.')
    const events = new Session(root, load(root, arg)).events()
    const rows = f.tail === undefined ? events : events.slice(-tail)
    return f.json
      ? json(rows)
      : console.log(rows.map((e) => [e.at, e.agent, e.kind, e.text].join(' ')).join('\n'))
  }
  const s = load(root, arg),
    ctx = new Session(root, s)
  if (command === 'resume') return resume(s.id, !!f.detach)
  if (command === 'stop') return stop(s.id)
  if (command === 'runtime') {
    if (s.status === 'running' && !s.ended && !alive(s.pid)) {
      s.status = 'interrupted'
      s.phase = `Interrupted during ${s.phase}`
    }
    const rows = runtimeRows(s, ctx.events())
    if (f.json) return json(rows.map((r) => r.text))
    for (const r of rows) {
      const text = clip(r.text, process.stdout.columns ?? 120)
      console.log(process.stdout.isTTY && r.tone === 'secondary' ? `\x1b[1m${text}\x1b[0m` : text)
    }
    return
  }
  if (command === 'agents')
    return f.json
      ? json(s.agents)
      : console.table(s.agents.map(({ key, parent, status, label }) => ({ key, parent, status, label })))
  if (command === 'quality') {
    if (!s.head) throw Error('No integration commit yet.')
    const { sonar } = await import('./report.js')
    s.config.sonarProject = options().sonarProject || s.config.sonarProject
    await sonar(ctx, s.head)
    const gate = { project: s.config.sonarProject, branch: s.branch, revision: s.head, status: s.sonar }
    if (s.sonar !== 'OK') process.exitCode = 1
    return f.json
      ? json(gate)
      : console.log([gate.status, gate.project, gate.branch, gate.revision].join('  '))
  }
  if (command === 'report') {
    const p = ctx.file(f.json ? 'report.json' : 'REPORT.md')
    if (!existsSync(p)) throw Error('Report pending. Use craft status to inspect the active run.')
    return console.log(readFileSync(p, 'utf8'))
  }
  const status = {
    id: s.id,
    status: s.ended || alive(s.pid) ? s.status : 'interrupted',
    phase: s.phase,
    branch: s.branch,
    started: s.started,
    ended: s.ended,
    checkpoint: s.checkpoint,
    queue: s.queue,
    checks: s.checks.length,
    sonar: s.sonar,
    tasks: s.tasks.map((t) => [t.id, t.state, t.title]),
    problem: s.problem,
  }
  return f.json
    ? json(status)
    : console.log(
        Object.entries(status)
          .filter(([, v]) => v != null)
          .map(([key, v]) => key.padEnd(14) + JSON.stringify(v))
          .join('\n'),
      )
}
main().catch((e) => {
  console.error(`craft · ${clean(e instanceof Error ? e.message : String(e))}`)
  process.exitCode = 1
})
