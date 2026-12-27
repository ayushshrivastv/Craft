import stringWidth from 'string-width'
import wrapAnsi from 'wrap-ansi'
import palette from './opencode.json' with { type: 'json' }
import { clean, type Config, type Event, type Job, type State } from './state.js'

const defs: Record<string, string> = palette.defs
export type Tone = keyof typeof palette.theme
let variant: Config['theme'] = 'dark'
export function theme(t: Config['theme']) {
  variant = t
  muted = fg('textMuted')
  blue = fg('secondary')
  white = fg('text')
}
const rgb = (tone: Tone) =>
  ((defs[palette.theme[tone][variant]] ?? palette.theme[tone][variant]).slice(1).match(/../g) ?? [])
    .map((x) => Number.parseInt(x, 16))
    .join(';')
export const fg = (t: Tone) => `\x1b[38;2;${rgb(t)}m`
export const bg = (t: Tone) => `\x1b[48;2;${rgb(t)}m`
let muted = fg('textMuted')
let blue = fg('secondary')
let white = fg('text')
export const colors = () => ({ muted, blue, white })
export const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const glyphs = (s: string) => Array.from(segmenter.segment(s), (x) => x.segment)
const plain = (s: string) => clean(s).replace(/\t/g, '    ')
export function clip(s: string, n: number) {
  if (n <= 0) return ''
  if (stringWidth(s) <= n) return s
  let out = '',
    used = 0
  for (const g of glyphs(s)) {
    const w = stringWidth(g)
    if (used + w >= n) break
    out += g
    used += w
  }
  return `${out}…`
}
export const one = (s: string) => plain(s).replace(/\s+/g, ' ').trim()
export const wrap = (s: string, n: number) =>
  plain(s)
    .split('\n')
    .flatMap((line) =>
      wrapAnsi(line, Math.max(2, n), { hard: true, trim: false })
        .split('\n')
        .map((l) => clip(l, n)),
    )
export const model = (c?: Config) =>
  [c?.model, c?.provider === 'openai_codex' ? 'ChatGPT' : c?.provider]
    .flatMap((s) => (s ? [one(s)] : []))
    .filter(Boolean)
    .join(' · ') || 'Tirion default'
export const title = (s: State) => one(s.objective) || s.id
export const time = (value: string | number) => {
  const d = new Date(value)
  return Number.isNaN(+d)
    ? '—'
    : d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false })
}

export function agentTree(jobs: Job[]) {
  const byKey = new Map(jobs.map((j) => [j.key, j])),
    children = new Map<string, Job[]>()
  for (const job of byKey.values()) {
    const siblings = children.get(job.parent) ?? []
    siblings.push(job)
    children.set(job.parent, siblings)
  }
  const seen = new Set<string>(),
    rows: { job: Job; prefix: string }[] = []
  function visit(job: Job, indent: string, last: boolean) {
    if (seen.has(job.key)) return
    seen.add(job.key)
    rows.push({ job, prefix: indent + (last ? '└─ ' : '├─ ') })
    const next = (children.get(job.key) ?? []).filter((j) => !seen.has(j.key))
    next.forEach((j, i) => {
      visit(j, indent + (last ? '   ' : '│  '), i === next.length - 1)
    })
  }
  const roots = [...byKey.values()].filter((j) => !byKey.has(j.parent))
  roots.forEach((j, i) => {
    visit(j, '', i === roots.length - 1)
  })
  for (const job of byKey.values()) visit(job, '', true)
  return rows
}

export type Row = { text: string; key?: string }
export function elapsed(s: State) {
  if (!s.started) return s.scheduled ? time(s.scheduled) : ''
  const sec = Math.max(
    0,
    Math.floor(((s.ended ? Date.parse(s.ended) : Date.now()) - Date.parse(s.started)) / 1000),
  )
  return [
    sec >= 3600 ? `${Math.floor(sec / 3600)}h` : '',
    sec >= 60 ? `${Math.floor((sec % 3600) / 60)}m` : '',
    `${sec % 60}s`,
  ]
    .filter(Boolean)
    .join(' ')
}
function action(e: Event) {
  const [op, ...tail] = one(e.text).split(' ')
  const names: Record<string, string> = {
    read_slice: 'Read',
    list_dir: 'List',
    apply_patch: 'Edit',
    write_file: 'Write',
    shell: 'Shell',
    tree_view: 'Tree',
    grep: 'Grep',
    glob: 'Glob',
    json_inspect: 'Inspect',
  }
  return e.kind === 'tool' ? [names[op] || op, ...tail].join(' ') : one(e.text)
}
function useful(e: Event) {
  return e.kind !== 'checkpoint' && e.kind !== 'start' && !/ · Success$/.test(e.text)
}
/** Build a safe summary from runtime events, without dumping prompts or provider session IDs. */
export function runtimeRows(s: State, events: Event[]) {
  const rows: { text: string; tone: Tone }[] = []
  const line = (text: string, tone: Tone = 'text') =>
    rows.push({ text: plain(text).replaceAll('\n', ' '), tone })
  const checkpoints = events.filter((e) => e.agent === 'omega' && e.kind === 'checkpoint')
  const waves = new Set(checkpoints.map((e) => e.text.split(' / ')[0]))
  const started = events.filter((e) => e.kind === 'start')
  const tools = new Map<string, string[]>()
  for (const e of events) {
    if (e.kind !== 'tool' || e.text.includes(' · ')) continue
    const name = e.text.split(/\s+/)[0]
    if (!/^[a-z_]{1,36}$/.test(name)) continue
    const names = tools.get(e.agent) ?? []
    names.push(name)
    tools.set(e.agent, names)
  }
  line('Omega  ·  Workflow orchestration', 'secondary')
  line(
    `Workflow stages  ${waves.size}  ·  Concurrency  ${s.config.concurrency}  ·  Checkpoints  ${checkpoints.length}`,
  )
  line(`Checkpoint  ${s.checkpoint ?? 'pending'}`, 'textMuted')
  line('')
  line('Tirion  ·  Agent execution', 'secondary')
  line(
    `${s.config.model || 'default model'}  ·  Sessions  ${started.length}  ·  Tool calls  ${[...tools.values()].reduce((n, t) => n + t.length, 0)}`,
  )
  line('')
  line('Agent                 Started UTC    Status        Tools', 'textMuted')
  for (const job of s.agents) {
    const names = [...new Set(tools.get(job.key))]
    const status = s.status === 'interrupted' && job.status === 'running' ? 'interrupted' : job.status
    line(
      `${job.key.padEnd(22)}${job.start.slice(11, 23).padEnd(15)}${status.padEnd(14)}${names.join('  ') || '—'}`,
      status === 'running' ? 'secondary' : status === 'completed' ? 'text' : 'textMuted',
    )
  }
  line('')
  line('Craft  ·  Git integration', 'secondary')
  const merged = s.tasks.filter((t) => t.state === 'merged')
  line(
    `${merged.length}/${s.tasks.length} merged  ·  ${s.queue.length} queued  ·  ${s.recoveries} ${s.recoveries === 1 ? 'recovery' : 'recoveries'}  ·  ${s.head?.slice(0, 8) || 'no commit'}`,
  )
  line(
    `${s.phase}  ·  ${s.checks.filter((c) => c.ok).length}/${s.checks.length} checks passed`,
    'textMuted',
  )
  const { sonar, head } = s
  const verdict = sonar === 'OK' || sonar === 'ERROR' || sonar === 'WARN'
  const gate = verdict || sonar === 'pending' ? sonar : 'unavailable'
  const parts = ['SonarQube quality gate', gate]
  if (verdict && head && /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(head)) parts.push(head.slice(0, 8))
  line(parts.join('  ·  '), 'textMuted')
  return rows
}

export function transcript(
  s: State,
  events: Event[],
  width: number,
  selected: string | undefined,
  expanded: string | undefined,
  view: 'transcript' | 'logs' | 'report' | 'runtime',
  patch = '',
) {
  const rows: Row[] = []
  function line(text: string, tone: Tone = 'text') {
    rows.push({ text: fg(tone) + clip(one(text), width) })
  }
  function para(text: string, tone: Tone = 'text', indent = '') {
    for (const l of wrap(text, Math.max(1, width - indent.length)))
      rows.push({ text: fg(tone) + clip(indent + l, width) })
  }
  if (view === 'runtime') {
    for (const row of runtimeRows(s, events)) rows.push({ text: fg(row.tone) + clip(row.text, width) })
    return rows
  }
  if (view === 'logs') {
    for (const e of events) {
      line([time(e.at), e.agent, e.kind].join('  ·  '), e.kind === 'error' ? 'error' : 'textMuted')
      para(e.text, 'text', '  ')
    }
    return rows
  }
  const merged = s.tasks.filter((t) => t.state === 'merged').length
  const blocked = s.tasks.filter((t) => t.state === 'blocked').length
  const passed = s.checks.filter((c) => c.ok).length
  const stats = [
    s.tasks.length ? `${merged}/${s.tasks.length} merged` : '',
    blocked ? `${blocked} blocked` : '',
    s.queue.length ? `${s.queue.length} queued` : '',
    s.checks.length ? `${passed}/${s.checks.length} checks passed` : '',
    s.recoveries ? `${s.recoveries} resumed` : '',
  ]
    .filter(Boolean)
    .join('  ·  ')
  if (view === 'report') {
    line(`Morning report  ·  ${s.id}`, 'secondary')
    line([s.phase, elapsed(s), stats].filter(Boolean).join('  ·  '))
    line(`SonarQube ${s.sonar}   ${s.checkpoint || ''}`, 'textMuted')
    para(s.objective)
    line('')
    for (const t of s.tasks) {
      line(`${t.id}  ${t.state}  ${t.title}`, t.reason ? 'warning' : 'text')
      para(
        [t.merge?.slice(0, 10), ...(t.files || []), t.reason].filter(Boolean).join('  '),
        'textMuted',
        '  ',
      )
    }
    for (const v of s.verdicts) {
      para(`${v.status}  ${v.requirement}`, 'secondary')
      para(v.evidence, 'textMuted', '  ')
    }
    for (const c of s.checks)
      line(`${(c.ok ? '✓ ' : '× ') + c.stage}  ${c.cmd}`, c.ok ? 'success' : 'error')
  } else {
    const objective = wrap(s.objective, Math.max(1, width - 4))
    const preview =
      objective.length <= 4 ? objective : [...objective.slice(0, 3), '…  /report for full objective']
    for (const l of preview) {
      rows.push({
        text:
          bg('backgroundPanel') +
          blue +
          clip('▏  ', width) +
          white +
          clip(l, width - 3) +
          ' '.repeat(Math.max(0, width - 3 - stringWidth(l))),
      })
    }
    line('')
    const root = s.agents.find((j) => j.key === 'root')
    if (root?.result?.ok) para(clip(one(root.result.summary), width * 2))
    else line(`${s.phase}…`, 'textMuted')
    if (s.agents.length) {
      line('')
      const latest = new Map<string, Event>()
      for (const e of events) if (useful(e)) latest.set(e.agent, e)
      for (const { job, prefix } of agentTree(s.agents)) {
        const task = s.tasks.find((t) => job.key === `worker-${t.id}-${t.attempt}`)
        const done = job.status === 'completed',
          failed = job.status === 'failed' || task?.state === 'blocked'
        const lead = clip(prefix.slice(3), Math.floor(width / 4))
        const mark = failed ? '×' : done ? '✓' : job.status === 'running' ? '●' : '○'
        const tone = failed ? fg('error') : done ? fg('success') : blue
        const active = latest.get(job.key)
        const label = job.role + (task ? ` ${task.id}` : '')
        const activity =
          task?.state === 'merged'
            ? `${task.merge?.slice(0, 8)}  ${one(job.label)}`
            : !done && active && active.text !== job.label
              ? `${clip(one(job.label), Math.max(10, Math.floor(width / 3)))}  ·  ${action(active)}`
              : one(job.label)
        const left = `${lead + mark} ${label}  `
        const selectedRow = job.key === selected
        const content =
          stringWidth(left) >= width
            ? white + clip(left, width)
            : `${muted + lead + tone + mark} ${selectedRow ? blue : white}${label}  ${muted}${clip(activity, width - stringWidth(left))}`
        rows.push({ key: job.key, text: (selectedRow ? bg('backgroundElement') : '') + content })
        if (expanded !== job.key) continue
        para(
          `${job.key}  ·  ${job.status}  ·  ${time(job.start)}${job.end ? ` – ${time(job.end)}` : ''}`,
          'secondary',
          '  ',
        )
        if (task)
          para(
            `${task.scope}\nDepends on ${task.deps.join(', ') || 'nothing'}\n${task.accept}`,
            'text',
            '  ',
          )
        for (const e of events.filter((e) => e.agent === job.key && useful(e) && e.kind !== 'message'))
          para(`${time(e.at)}  ${action(e)}`, e.kind === 'error' ? 'error' : 'textMuted', '  ')
        if (job.result) para(job.result.summary, failed ? 'error' : 'text', '  ')
        if (task) {
          para(
            [task.state, task.sha, task.merge, task.reason].filter(Boolean).join('  '),
            'secondary',
            '  ',
          )
          for (const f of task.files ?? []) para(f, 'textMuted', '  ')
          for (const l of patch.split('\n').filter(Boolean))
            para(l, l.startsWith('+') ? 'success' : l.startsWith('-') ? 'error' : 'textMuted', '  ')
          for (const c of task.checks) {
            para((c.ok ? 'PASS  ' : 'FAIL  ') + c.cmd, c.ok ? 'success' : 'error', '  ')
            para(c.output, 'textMuted', '    ')
          }
        }
        line('')
      }
      line('')
      const recent = events
        .filter(
          (e) =>
            useful(e) &&
            (['tool', 'repair', 'check', 'error', 'recovery', 'git'].includes(e.kind) ||
              (e.kind === 'message' &&
                s.agents.some((a) => a.key === e.agent && a.status === 'running' && a.label !== e.text))),
        )
        .slice(-3)
      for (const e of recent)
        line(
          (e.kind === 'tool' ? '→ ' : e.kind === 'check' ? '◇ ' : '· ') + action(e),
          e.kind === 'error' ? 'error' : 'textMuted',
        )
    }
  }
  if (view === 'report' || s.ended) {
    line('')
    if (s.answer) para(s.answer)
    if (s.problem) para(s.problem, 'error')
  }
  line('')
  line(`▣  ${[s.phase, stats].filter(Boolean).join('  ·  ')}`, 'secondary')
  line('')
  return rows
}

export const craft = [
  ' ██████╗██████╗  █████╗ ███████╗████████╗',
  '██╔════╝██╔══██╗██╔══██╗██╔════╝╚══██╔══╝',
  '██║     ██████╔╝███████║█████╗     ██║',
  '██║     ██╔══██╗██╔══██║██╔══╝     ██║',
  '╚██████╗██║  ██║██║  ██║██║        ██║',
  ' ╚═════╝╚═╝  ╚═╝╚═╝  ╚═╝╚═╝        ╚═╝',
]

// Keep unstyled display rows and a terminal-cell cursor; do not send editor text as ANSI.
export function editor(value: string, cursor: number, width: number) {
  const lines = ['']
  let col = 0,
    row = 0,
    x = 0,
    y = 0,
    i = 0
  const next = () => {
    lines.push('')
    row++
    col = 0
  }
  for (const g of glyphs(value)) {
    const w = stringWidth(g)
    if (g !== '\n' && col + w > width && col) next()
    if (i === cursor) {
      x = col
      y = row
    }
    if (g === '\n') next()
    else {
      lines[row] += g
      col += w
    }
    i += g.length
  }
  if (col >= width) next()
  if (i === cursor) {
    x = col
    y = row
  }
  return { lines, x, y }
}
export function splitBar(left: string, right: string, w: number) {
  const rw = stringWidth(right)
  if (rw >= w - 5) return white + clip(left, w)
  const l = clip(left, w - rw - 2)
  return white + l + ' '.repeat(w - rw - stringWidth(l)) + muted + right
}
export function frameDiff(before: string[], after: string[]) {
  return after
    .map((row, i) =>
      row === before[i] ? '' : `\x1b[${i + 1};1H${bg('background')}${white}${row}${bg('background')}\x1b[K`,
    )
    .join('')
}
