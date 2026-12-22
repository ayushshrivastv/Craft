import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { existsSync, rmSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  AgentWorkflowRunner,
  OmegaRuntime,
  ProviderRegistry,
  type AgentWorkflowCheckpoint,
  type AgentWorkflow,
} from '@future-agi/omega-core'
import { agent } from '@future-agi/omega-sdk'
import { FileMemoryStore } from '@future-agi/omega-memory'
import { z } from 'zod'
import { type Session, type Result, type Job, clean, read, iso, atomic, hash } from './state.js'

export type Assignment = {
  key: string
  role: string
  label: string
  parent: string
  cwd: string
  prompt: string
  schema: z.ZodObject
  write?: boolean
}
const children = new Set<number>()
let cancelled = false
function kill(pid: number, signal: NodeJS.Signals = 'SIGTERM') {
  try {
    process.kill(process.platform === 'win32' ? pid : -pid, signal)
  } catch {}
}
export function cancel() {
  cancelled = true
  for (const pid of children) kill(pid)
}
export function remaining(c: Session) {
  return c.s.config.minutes * 60000 - (Date.now() - Date.parse(c.s.started || iso()))
}
export function guard(c: Session) {
  if (cancelled) throw Error('Run interrupted. Resume from the last checkpoint.')
  if (remaining(c) <= 0) throw Error('Runtime budget exhausted.')
  c.assertSpec()
}
export function tirionEnv() {
  const env: Record<string, string> = {}
  for (const key of [
    'PATH',
    'HOME',
    'USER',
    'TMPDIR',
    'LANG',
    'LC_ALL',
    'SystemRoot',
    'TIRION_HOME',
    'TIRION_OPENAI_CODEX_AUTH_FILE',
    'TIRION_OAUTH_BROWSER',
    'XDG_CONFIG_HOME',
    'XDG_DATA_HOME',
  ]) {
    const value = process.env[key]
    if (value) env[key] = value
  }
  return env
}
function args(c: Session, a: Assignment, path: string) {
  const cfg = c.s.config
  const schema = z.toJSONSchema(a.schema, { target: 'draft-7' }) as Record<string, unknown>
  delete schema.$schema
  const id = `craft-${hash(c.s.id + a.key).slice(0, 24)}`
  const tools = [
    'list_dir',
    'tree_view',
    'read_slice',
    'grep',
    'glob',
    'json_inspect',
    'repo_diff',
    'diff_context',
    'load_tool_schema',
  ]
  if (a.write) tools.push('write_file', 'apply_patch', 'resolve_edit_failure')
  if (a.write && cfg.workerShell) tools.push('shell', 'read_tool_output')
  return [
    '--prompt',
    '-',
    '--format',
    'jsonl',
    '--result-file',
    path,
    '--mode',
    a.write ? 'build' : 'ask',
    '--access',
    'workspace',
    '--shell-sandbox',
    'required',
    '--prompt-permission-mode',
    'fail-on-ask',
    '--no-subagents',
    '--no-memory-auto-save',
    '--session-id',
    id,
    '--resume-existing',
    '--max-model-requests',
    String(cfg.requests),
    '--timeout',
    String(cfg.timeout),
    '--output-schema',
    JSON.stringify(schema),
    ...tools.flatMap((t) => ['--allow-tool', t]),
    ...(cfg.network && a.write && cfg.workerShell
      ? [
          '--allow-network=registry.npmjs.org,registry.yarnpkg.com,pypi.org,files.pythonhosted.org,crates.io,index.crates.io,proxy.golang.org',
        ]
      : []),
    ...(cfg.provider ? ['--build-provider-profile', cfg.provider] : []),
    ...(cfg.model ? ['--build-base-model', cfg.model] : []),
  ]
}
const response = z.object({
  outcome: z.object({ status: z.string() }),
  structured_output: z.unknown(),
  final_text: z.string().optional(),
  sandbox_degraded: z.boolean().optional(),
  usage: z
    .object({ turn: z.object({ input_tokens: z.number(), output_tokens: z.number() }).partial() })
    .optional(),
})
async function turn(ctx: Session, a: Assignment): Promise<Result> {
  guard(ctx)
  const path = ctx.file(`wire-${hash(a.key).slice(0, 20)}.json`)
  rmSync(path, { force: true })
  const p = spawn('tirion', args(ctx, a, path), {
    cwd: a.cwd,
    env: tirionEnv(),
    stdio: 'pipe',
    detached: process.platform !== 'win32',
  })
  const pid = p.pid
  if (pid) children.add(pid)
  let err = '',
    outcome = '',
    advertised = false,
    header = false,
    timedOut = false,
    fragment = '',
    structured = false
  const stop = setTimeout(
    () => {
      timedOut = true
      if (pid) kill(pid, 'SIGKILL')
    },
    Math.min(remaining(ctx), (ctx.s.config.timeout + 8) * 1000),
  )
  const activity = (kind: string, s: string) => ctx.event(a.key, kind, s, a.parent)
  const lines = createInterface({ input: p.stdout, crlfDelay: Infinity })
  p.stderr.on('data', (b) => {
    err = (err + b.toString()).slice(-3000)
  })
  p.stdin.on('error', () => {})
  lines.on('line', (line) => {
    try {
      const { type, data } = JSON.parse(line)
      if (type === 'stream_header') {
        header = data.schema_version === 1
        advertised = data.capabilities?.includes('run_outcome') === true
        activity('start', [data.provider, data.model, data.session_id].filter(Boolean).join(' · '))
      } else if (type === 'tool_call_started') {
        const arg = data.arguments || {}
        activity(
          'tool',
          [data.name, arg.path || arg.pattern || arg.command || arg.file_path || '']
            .join(' ')
            .trim()
            .slice(0, 260),
        )
      } else if (type === 'tool_call_completed') {
        activity('tool', `${data.tool_name} · ${String(data.status)}`)
      } else if (type === 'text_delta' && typeof data === 'string') {
        if (structured) return
        fragment = (fragment + data).slice(-3000)
        if (fragment.trimStart().startsWith('{')) {
          structured = true
          return
        }
        if (fragment.includes('\n') && !fragment.trimStart().startsWith('{')) {
          activity('message', fragment.split('\n')[0].slice(0, 360))
          fragment = fragment.slice(fragment.indexOf('\n') + 1)
        }
      } else if (type === 'run_outcome') outcome = data.outcome?.status || ''
      else if (type === 'provider_retry') activity('retry', 'Provider retry')
    } catch {
      /* SDK diagnostics are never used as results. */
    }
  })
  const status = new Promise<number | null>((yes, no) => {
    p.once('error', no)
    p.once('close', yes)
  })
  p.stdin.end(a.prompt)
  try {
    const code = await status
    if (timedOut) throw Error('Tirion process timeout')
    if (!existsSync(path)) throw Error(clean(err) || 'Missing Tirion result. Run craft doctor.')
    const r = response.parse(read<unknown>(path))
    const u = r.usage?.turn
    if (u?.input_tokens != null && u.output_tokens != null)
      ctx.s.usage.tokens = (ctx.s.usage.tokens || 0) + u.input_tokens + u.output_tokens
    if (
      code !== 0 ||
      !header ||
      (advertised && outcome !== 'completed') ||
      r.outcome.status !== 'completed' ||
      r.sandbox_degraded
    )
      throw Error(
        clean(
          `Tirion ${r.outcome.status} (${code}) ${err || r.final_text || 'Check authentication, permissions and sandbox.'}`,
        ).slice(-800),
      )
    const data = a.schema.parse(r.structured_output) as Record<string, unknown>
    const sanitized = JSON.parse(JSON.stringify(data, (_k, v) => (typeof v === 'string' ? clean(v) : v)))
    return {
      ok: true,
      summary: clean(String(data.summary || data.title || a.label)).slice(0, 900),
      data: sanitized,
    }
  } finally {
    clearTimeout(stop)
    if (pid) children.delete(pid)
    lines.close()
    rmSync(path, { force: true })
  }
}
export function memory(ctx: Session) {
  return new FileMemoryStore(ctx.file('shared-memory.json'))
}
export async function remember(ctx: Session, text: string, tags: string[]) {
  await memory(ctx).put({
    scope: 'workspace',
    workspaceId: ctx.s.id,
    importance: 0.85,
    content: clean(text).slice(0, 1700),
    tags,
  })
}
export async function recall(ctx: Session) {
  const saved = await memory(ctx).list('workspace')
  return saved
    .slice(-15)
    .map((m) => m.content)
    .join('\n')
    .slice(-6600)
}
export type Invoke = (ctx: Session, a: Assignment) => Promise<Result>
export async function wave(ctx: Session, requests: Assignment[], invoke: Invoke = turn) {
  guard(ctx)
  if (!requests.length) return []
  const id = `wave-${hash(requests.map((r) => r.key).join('|')).slice(0, 20)}`
  const jobs: Job[] = requests.map((a) => {
    let job = ctx.s.agents.find((j) => j.key === a.key)
    if (!job) {
      job = { key: a.key, role: a.role, label: a.label, parent: a.parent, status: 'queued', start: iso() }
      ctx.s.agents.push(job)
    }
    return job
  })
  const receipt = (j: Job) => {
    if (!j.result) throw Error(`Missing receipt ${j.key}`)
    return j.result
  }
  if (jobs.every((j) => j.result)) return jobs.map(receipt)
  const providers = new ProviderRegistry().register({
    id: 'tirion',
    supports: ['text'],
    async generate(req) {
      const i = requests.findIndex((a) => a.key === req.agent.id)
      const job = jobs[i],
        a = requests[i]
      if (!job) throw Error('Unexpected Omega agent')
      if (job.result) return { content: job.result.summary }
      guard(ctx)
      job.status = 'running'
      job.start = iso()
      delete job.end
      ctx.save()
      ctx.event(a.key, 'message', a.label, a.parent)
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          job.result = await invoke(ctx, a)
          break
        } catch (e) {
          guard(ctx)
          const reason = clean(String(e)).slice(-900)
          if (
            attempt < 2 &&
            /rate.?limit|429|temporarily unavailable|connection lost/.test(reason.toLowerCase())
          ) {
            ctx.event(a.key, 'retry', reason)
            await sleep(3000 * 2 ** attempt)
            continue
          }
          job.result = { ok: false, summary: reason }
          break
        }
      }
      const result = receipt(job)
      job.end = iso()
      job.status = result.ok ? 'completed' : 'failed'
      ctx.event(a.key, result.ok ? 'message' : 'error', result.summary, a.parent)
      ctx.save()
      return { content: result.summary || job.status }
    },
  })
  const agents = requests.map(
    (a) =>
      agent({
        id: a.key,
        name: a.label.slice(0, 94),
        instructions: `Craft ${a.role}. Respond using the assigned task contract.`,
        model: 'tirion',
      }).spec,
  )
  const graph = ctx.file(`${id}-graph.json`)
  const wf: AgentWorkflow = existsSync(graph)
    ? read<AgentWorkflow>(graph)
    : {
        id,
        name: 'Craft orchestration',
        nodes: [
          { id: 'start', kind: 'input' },
          ...agents.map((a, i) => ({
            id: a.id,
            kind: 'agent' as const,
            config: { agentId: a.id, input: requests[i].prompt },
          })),
          { id: 'finish', kind: 'output' },
        ],
        edges: agents.flatMap((a) => [
          { id: `in-${a.id}`, source: 'start', target: a.id },
          { id: `out-${a.id}`, source: a.id, target: 'finish' },
        ]),
      }
  if (!existsSync(graph)) atomic(graph, wf)
  for (const a of requests) {
    const node = wf.nodes.find((n) => n.id === a.key)
    if (node?.kind !== 'agent' || typeof node.config?.input !== 'string')
      throw Error('Invalid Omega assignment in saved graph.')
    a.prompt = node.config.input
  }
  const f = ctx.file(`${id}.json`)
  const runner = new AgentWorkflowRunner({
    runtime: new OmegaRuntime({ providers }),
    agents,
    maxConcurrency: ctx.s.config.concurrency,
    durability: 'sync',
    onCheckpoint(checkpoint) {
      atomic(f, checkpoint)
      ctx.s.checkpoint = `${id} / ${checkpoint.superstep}`
      ctx.event('omega', 'checkpoint', ctx.s.checkpoint)
      ctx.save()
    },
  })
  const input = { input: 'Execute assigned tasks', sessionId: `${ctx.s.id}-${id}` }
  const completed = existsSync(f)
    ? await runner.resume(wf, input, { checkpoint: read<AgentWorkflowCheckpoint>(f) })
    : await runner.run(wf, input)
  guard(ctx)
  if (completed.status !== 'succeeded' || jobs.some((j) => !j.result))
    throw Error(
      `Omega workflow ${completed.status}: ${clean(JSON.stringify(completed.steps.filter((s) => s.status === 'failed').map((s) => s.error))).slice(-500)}`,
    )
  return jobs.map(receipt)
}
