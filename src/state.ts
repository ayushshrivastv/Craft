import { spawnSync } from 'node:child_process'
import { randomUUID, createHash } from 'node:crypto'
import {
  existsSync,
  readFileSync,
  writeFileSync,
  appendFileSync,
  renameSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  lstatSync,
  unlinkSync,
  chmodSync,
} from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { z } from 'zod'

export const settings = z
  .object({
    concurrency: z.number().int().min(1).max(12).default(3),
    retries: z.number().int().min(0).max(5).default(2),
    maxTasks: z.number().int().min(1).max(80).default(18),
    minutes: z.number().int().min(1).max(1440).default(480),
    timeout: z.number().int().min(10).max(7200).default(900),
    requests: z.number().int().min(1).max(300).default(35),
    checks: z.array(z.string().min(1).max(640)).max(16).default([]),
    model: z.string().max(160).default(''),
    provider: z.string().max(80).default(''),
    theme: z.enum(['dark', 'light']).default('dark'),
    dependencyCopies: z
      .array(z.string().regex(/^(?:[a-zA-Z0-9_@-]+\/)*node_modules$/))
      .max(20)
      .default([]),
    network: z.boolean().default(false),
    workerShell: z.boolean().default(true),
    sonarProject: z
      .string()
      .regex(/^[\w.:-]*$/)
      .default(''),
  })
  .strict()
export type Config = z.output<typeof settings>
export const ID = /^[a-z0-9][a-z0-9-]{0,55}$/
export const iso = () => new Date().toISOString()
export const hash = (s: string) => createHash('sha256').update(s).digest('hex')
export function clean(s: string) {
  return stripVTControlCharacters(s)
    .replace(/(?![\n\t])[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '')
    .replace(/(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-)[a-zA-Z0-9_.-]{10,}/g, '[redacted]')
    .replace(
      /((?:bearer|password|api[_-]?key|authorization|secret|token)\s*["']?\s*[:=]?\s*["']?)[^\s"',}]{6,}/gi,
      '$1[redacted]',
    )
    .replace(/(https?:\/\/)[^/\s@]+@/g, '$1[redacted]@')
}
export function safe(base: string, name: string) {
  const path = resolve(base, name)
  if (!path.startsWith(realpathSync(base) + sep)) throw Error('Path outside workspace')
  let dir = realpathSync(base)
  for (const part of path.slice(dir.length + 1).split(sep)) {
    dir = join(dir, part)
    if (lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error(`Refusing symlink ${part}`)
  }
  return path
}
export function atomic(file: string, data: unknown) {
  const temp = `${file}.${randomUUID()}`
  writeFileSync(temp, typeof data === 'string' ? data : `${JSON.stringify(data, null, 2)}\n`, {
    mode: 0o600,
    flag: 'wx',
    flush: true,
  })
  renameSync(temp, file)
}
export function read<T>(name: string): T {
  return JSON.parse(readFileSync(name, 'utf8')) as T
}
export function directory(p: string) {
  if (lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error(`Unsafe directory ${p}`)
  mkdirSync(p, { recursive: true, mode: 0o700 })
  return realpathSync(p)
}
const trusted = new Set<string>()
function metadata(root: string) {
  if (!trusted.has(root)) {
    const x = spawnSync(
      'git',
      [
        '-c',
        'core.fsmonitor=false',
        '-c',
        'core.hooksPath=/dev/null',
        '-C',
        root,
        'ls-files',
        '--',
        '.craft',
      ],
      { encoding: 'utf8', timeout: 5000 },
    )
    if (x.error || x.stdout?.trim() || (x.status !== 0 && existsSync(join(root, '.git'))))
      throw Error(
        'Craft requires private, untracked .craft storage. Inspect this repository before continuing.',
      )
    trusted.add(root)
  }
}
export function base(root: string) {
  metadata(root)
  return safe(root, '.craft')
}
export function init(root: string) {
  const b = directory(base(root))
  directory(safe(b, 'sessions'))
  atomic(join(b, '.gitignore'), '*\n')
  return b
}
export function config(root: string) {
  metadata(root)
  const f = safe(root, '.craft/config.json')
  return settings.parse(existsSync(f) ? read(f) : {})
}
export type Event = { at: string; agent: string; kind: string; text: string; parent?: string }
const eventSchema = z.object({
  at: z.string(),
  agent: z.string(),
  kind: z.string(),
  text: z.string(),
  parent: z.string().optional(),
})
export type Result = { ok: boolean; summary: string; data?: unknown }
export type Check = { cmd: string; ok: boolean; output: string; date: string; stage: string; sha: string }
export type Job = {
  key: string
  parent: string
  label: string
  role: string
  status: string
  start: string
  end?: string
  result?: Result
}
export type Task = {
  id: string
  title: string
  scope: string
  accept: string
  deps: string[]
  parent: string
  requirements: string[]
  state: string
  attempt: number
  history: string[]
  sha?: string
  merge?: string
  files?: string[]
  base?: string
  path?: string
  reason?: string
  checks: Check[]
}
export type State = {
  id: string
  objective: string
  created: string
  started?: string
  ended?: string
  scheduled?: string
  pid?: number
  heartbeat?: string
  phase: string
  status: string
  config: Config
  mode: 'plan' | 'build'
  base?: string
  head?: string
  branch: string
  specHash: string
  spec: string
  requirements: string[]
  decisions: string[]
  tasks: Task[]
  agents: Job[]
  queue: string[]
  checks: Check[]
  answer: string
  problem?: string
  checkpoint?: string
  recoveries: number
  usage: { tokens?: number; usd?: number }
  sonar: string
  verdicts: { requirement: string; status: string; evidence: string }[]
  prior?: string
  version: number
}
export function list(root: string) {
  metadata(root)
  const p = safe(root, '.craft/sessions')
  if (!existsSync(p)) return []
  return readdirSync(p)
    .filter((id) => ID.test(id))
    .sort()
    .reverse()
    .filter((id) => existsSync(safe(p, `${id}/state.json`)))
}
export function load(root: string, id = list(root)[0]) {
  metadata(root)
  if (!id || !ID.test(id)) throw Error('No matching Craft session. Run craft to start one.')
  const s = read<State>(safe(root, `.craft/sessions/${id}/state.json`))
  if (s.id !== id) throw Error('Invalid session ID')
  s.config = settings.parse(s.config)
  return s
}
export function alive(pid?: number) {
  if (!pid || !Number.isSafeInteger(pid) || pid < 2) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
export function create(
  root: string,
  objective: string,
  cfg: Config,
  mode: State['mode'] = 'build',
  scheduled?: string,
  prior?: State,
) {
  if (!objective.trim() || objective.length > 120000)
    throw Error('Enter an objective of 1 to 120,000 characters.')
  const id = `${Date.now()}-${randomUUID().slice(0, 6)}`
  const b = init(root)
  const dir = directory(join(b, 'sessions', id))
  const s: State = {
    id,
    objective,
    created: iso(),
    mode,
    scheduled,
    status: 'pending',
    phase: 'Preparing',
    config: cfg,
    spec: `# Original objective\n\n${objective}\n`,
    specHash: '',
    requirements: [],
    tasks: [],
    agents: [],
    decisions: [],
    checks: [],
    queue: [],
    branch: `craft/${id}`,
    answer: '',
    recoveries: 0,
    usage: {},
    sonar: cfg.sonarProject ? 'pending' : 'unconfigured',
    verdicts: [],
    prior: prior?.id,
    version: (prior?.version ?? 0) + 1,
  }
  s.specHash = hash(s.spec)
  atomic(join(dir, 'SPEC.md'), s.spec)
  chmodSync(join(dir, 'SPEC.md'), 0o400)
  atomic(join(dir, 'state.json'), s)
  return s
}
export class Session {
  dir: string
  constructor(
    public root: string,
    public s: State,
  ) {
    this.dir = safe(root, `.craft/sessions/${s.id}`)
  }
  file(n: string) {
    return safe(this.dir, n)
  }
  save() {
    this.s.heartbeat = iso()
    atomic(this.file('state.json'), this.s)
  }
  lock() {
    const f = safe(this.root, '.craft/controller.lock')
    if (existsSync(f)) {
      const lock = read<{ pid: number; id: string }>(f)
      if (alive(lock.pid))
        throw Error(`Session ${lock.id} already controls this workspace. Use craft status or craft resume.`)
      unlinkSync(f)
    }
    writeFileSync(f, JSON.stringify({ id: this.s.id, pid: process.pid }), { flag: 'wx', mode: 0o600 })
    this.s.pid = process.pid
    this.save()
    return () => {
      if (existsSync(f) && read<{ pid: number }>(f).pid === process.pid) unlinkSync(f)
    }
  }
  event(agent: string, kind: string, text: string, parent?: string) {
    const line: Event = { at: iso(), agent, kind, text: clean(text).slice(0, 4000), parent }
    appendFileSync(this.file('events.jsonl'), `${JSON.stringify(line)}\n`, { mode: 0o600 })
  }
  events(): Event[] {
    const p = this.file('events.jsonl')
    if (!existsSync(p)) return []
    return readFileSync(p, 'utf8')
      .trim()
      .split('\n')
      .flatMap((l) => {
        try {
          const event: unknown = JSON.parse(l)
          return eventSchema.safeParse(event).success ? [event as Event] : []
        } catch {
          return []
        }
      })
  }
  phase(value: string) {
    this.s.phase = value
    this.event('craft', 'phase', value)
    this.save()
  }
  assertSpec() {
    const p = this.file('SPEC.md')
    const cur = safe(this.root, '.craft/current'),
      mirror = safe(this.root, '.craft/SPEC.md')
    const edited =
      existsSync(cur) &&
      readFileSync(cur, 'utf8') === this.s.id &&
      (!existsSync(mirror) || hash(readFileSync(mirror, 'utf8')) !== this.s.specHash)
    if (
      edited ||
      !existsSync(p) ||
      hash(this.s.spec) !== this.s.specHash ||
      hash(readFileSync(p, 'utf8')) !== this.s.specHash
    )
      throw Error('Specification integrity check failed. Restore the locked file before resuming.')
  }
  lockRequirements(items: string[]) {
    this.assertSpec()
    if (this.s.requirements.length || !items.length || items.some((x) => !x.trim()))
      throw Error('Requirements must be nonempty and can only be locked once.')
    this.s.requirements = items
    this.s.spec += `\n## Acceptance criteria\n\n${items.map((x, i) => `${String(i + 1)}. ${x}`).join('\n')}\n`
    this.s.specHash = hash(this.s.spec)
    atomic(this.file('SPEC.md'), this.s.spec)
    chmodSync(this.file('SPEC.md'), 0o400)
    const cur = safe(this.root, '.craft/current')
    if (existsSync(cur) && readFileSync(cur, 'utf8') === this.s.id) {
      const target = safe(this.root, '.craft/SPEC.md')
      atomic(target, this.s.spec)
      chmodSync(target, 0o400)
    }
    this.save()
  }
  syncDocs() {
    this.assertSpec()
    const s = this.s
    const docs: Record<string, string> = {
      SPEC: s.spec,
      PLAN: `# Plan\n\n${s.tasks.map((t) => `## ${t.id} · ${t.title}\n\n${t.scope}\n\nDepends on ${t.deps.join(', ') || 'nothing'}\n\nAccept when ${t.accept}`).join('\n\n')}`,
      DECISIONS: `# Decisions\n\n${s.decisions.map((d) => `- ${d}`).join('\n')}`,
      MEMORY: `# Shared context\n\n${s.tasks.map((t) => [t.id, t.state, t.merge, ...t.history].filter(Boolean).join(' · ')).join('\n\n')}`,
      PROGRESS: `# ${s.phase}\n\n${s.tasks.map((t) => `- ${t.id} ${t.state} ${t.reason || ''}`).join('\n')}`,
    }
    for (const [key, value] of Object.entries(docs)) {
      const filename = `${key}.md`
      if (key !== 'SPEC') atomic(this.file(filename), `${value}\n`)
      const dst = safe(this.root, `.craft/${filename}`)
      atomic(dst, value)
      if (key === 'SPEC') chmodSync(dst, 0o400)
    }
    atomic(safe(this.root, '.craft/current'), s.id)
  }
}
