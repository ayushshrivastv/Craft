import { readFileSync } from 'node:fs'
import { atomic, clean, type Check, type Event, type Session } from './state.js'

const text = (value: string) =>
  clean(
    value
      .replace(
        /\b(authorization|password|passwd|api[_-]?key|secret|[\w-]*token)\b(["']?\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|(?:basic|bearer)\s+[^\s,;}]+|[^\s,;}]+)/gi,
        '$1$2[redacted]',
      )
      .replace(/\b(basic|bearer)\s+[\w+/=.-]+/gi, '$1 [redacted]'),
  )
const md = (value: string) => value.replace(/[\\`*_{}[\]#|<>~&]/g, '\\$&').replace(/\n/g, ' ')
const block = (value: string) =>
  value
    .split('\n')
    .map((line) => (line ? `> ${md(line.trimStart())}` : '>'))
    .join('\n')
const ref = (value?: string) => (value && /^[a-f0-9]{7,64}$/i.test(value) ? value : undefined)
const known = (n?: number) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : undefined)

function check(c: Check) {
  return { command: text(c.cmd), ok: c.ok, date: text(c.date), stage: text(c.stage), sha: ref(c.sha) }
}

function events(ctx: Session) {
  let contents: string
  try {
    contents = readFileSync(ctx.file('events.jsonl'), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  return contents.split('\n').flatMap((raw, index) => {
    let e: Partial<Event> | null
    try {
      e = JSON.parse(raw)
    } catch {
      return []
    }
    if (
      !e ||
      typeof e.at !== 'string' ||
      typeof e.agent !== 'string' ||
      typeof e.kind !== 'string' ||
      typeof e.text !== 'string'
    )
      return []
    return [
      {
        line: index + 1,
        at: text(e.at),
        agent: text(e.agent),
        kind: text(e.kind),
        text: text(e.text),
        parent: typeof e.parent === 'string' ? text(e.parent) : undefined,
      },
    ]
  })
}

export function report(ctx: Session): string {
  const { s } = ctx
  const elapsed = Date.parse(s.ended ?? '') - Date.parse(s.started ?? '')
  const evidence = events(ctx)
  const tasks = s.tasks.map((t) => ({
    id: text(t.id),
    title: text(t.title),
    state: text(t.state),
    attempt: t.attempt,
    files: t.files?.map(text) ?? [],
    sha: ref(t.sha),
    merge: ref(t.merge),
    reason: text(t.reason ?? ''),
    history: t.history.map(text),
  }))
  const agents = s.agents.map((a) => ({
    key: text(a.key),
    parent: text(a.parent),
    label: text(a.label),
    role: text(a.role),
    status: text(a.status),
    start: text(a.start),
    end: text(a.end ?? ''),
    summary: text(a.result?.summary ?? ''),
    ok: a.result?.ok,
  }))
  const unique = new Map<string, { scope: string } & ReturnType<typeof check>>()
  for (const c of s.checks) unique.set(JSON.stringify(c), { scope: 'Session', ...check(c) })
  for (const t of s.tasks)
    for (const c of t.checks) unique.set(JSON.stringify(c), { scope: text(t.id), ...check(c) })
  const checks = [...unique.values()]
  const r = {
    id: text(s.id),
    objective: text(s.objective),
    status: text(s.status),
    phase: text(s.phase),
    mode: s.mode,
    created: text(s.created),
    scheduled: text(s.scheduled ?? ''),
    started: text(s.started ?? ''),
    ended: text(s.ended ?? ''),
    durationMs: known(elapsed),
    branch: text(s.branch),
    base: ref(s.base),
    head: ref(s.head),
    requirements: s.requirements.map(text),
    verdicts: s.verdicts.map((v) => ({
      requirement: text(v.requirement),
      status: text(v.status),
      evidence: text(v.evidence),
    })),
    decisions: s.decisions.map(text),
    tasks,
    agents,
    checks,
    events: evidence,
    sonar: text(s.sonar),
    recoveries: s.recoveries,
    checkpoint: text(s.checkpoint ?? ''),
    prior: text(s.prior ?? ''),
    usage: { tokens: known(s.usage.tokens), usd: known(s.usage.usd) },
    problem: text(s.problem ?? ''),
    answer: text(s.answer),
    counts: {
      tasks: tasks.length,
      merged: tasks.filter((t) => t.merge).length,
      agents: agents.length,
      checks: checks.length,
      passed: checks.filter((c) => c.ok).length,
      failed: checks.filter((c) => !c.ok).length,
      events: evidence.length,
    },
  }
  const lines: string[] = ['# Craft morning report']
  const section = (heading: string, ...content: string[]) => lines.push('', `## ${heading}`, '', ...content)
  const fields = (items: [string, string | number | undefined][]) =>
    items.map(
      ([key, value]) =>
        `- **${key}:** ${value === undefined || value === '' ? 'Not recorded' : md(String(value))}`,
    )
  const list = (items: string[]) => (items.length ? items.map((x) => `- ${md(x)}`) : ['None recorded.'])
  const table = (headers: string[], rows: (string | number | undefined)[][], links?: string[]) =>
    rows.length
      ? [
          `| ${headers.join(' | ')} |`,
          `| ${headers.map(() => '---').join(' | ')} |`,
          ...rows.map(
            (row, i) =>
              `| ${row
                .map((v) => (v === undefined || v === '' ? '—' : md(String(v))))
                .concat(links ? [links[i]] : [])
                .join(' | ')} |`,
          ),
        ]
      : ['None recorded.']
  section('Objective', block(r.objective))
  section(
    'Summary',
    r.answer ? block(r.answer) : 'No final summary recorded.',
    ...(r.problem ? [block(r.problem)] : []),
  )
  section(
    'Run',
    ...fields([
      ['Session', r.id],
      ['Mode', r.mode],
      ['Status', r.status],
      ['Phase', r.phase],
      ['Created', r.created],
      ['Scheduled', r.scheduled],
      ['Started', r.started],
      ['Ended', r.ended],
      ['Duration', r.durationMs === undefined ? undefined : `${r.durationMs / 1000} s`],
      ['Project branch', r.branch],
      ['Base commit', r.base],
      ['Head commit', r.head],
    ]),
  )
  section('Requirements', ...list(r.requirements))
  section(
    'Verified results',
    ...table(
      ['Requirement', 'Verdict', 'Evidence'],
      r.verdicts.map((v) => [v.requirement, v.status, v.evidence]),
    ),
  )
  section(
    'Tasks, merges and retries',
    ...table(
      ['Task', 'Title', 'State', 'Attempt', 'Commit', 'Merge commit', 'Problem / history'],
      tasks.map((t) => [
        t.id,
        t.title,
        t.state,
        t.attempt,
        t.sha,
        t.merge,
        [t.reason, ...t.history].filter(Boolean).join('; '),
      ]),
    ),
  )
  section(
    'Changed files',
    ...table(
      ['Task', 'Path', 'Worker commit', 'Integration commit'],
      tasks.flatMap((t) => t.files.map((file) => [t.id, file, t.sha, t.merge])),
    ),
  )
  section(
    'Agent activity',
    ...table(
      ['Job', 'Parent', 'Label', 'Role', 'Status', 'Started', 'Ended', 'Result'],
      agents.map((a) => [
        a.key,
        a.parent,
        a.label,
        a.role,
        a.status,
        a.start,
        a.end,
        [a.ok === undefined ? '' : a.ok ? 'OK' : 'Failed', a.summary].filter(Boolean).join(': '),
      ]),
    ),
  )
  section(
    'Tests and Sonar',
    ...fields([['Sonar status', r.sonar]]),
    '',
    ...table(
      ['Scope', 'Command', 'Result', 'Stage', 'Date', 'Commit'],
      checks.map((c) => [c.scope, c.command, c.ok ? 'Passed' : 'Failed', c.stage, c.date, c.sha]),
    ),
  )
  section(
    'Counts and usage',
    ...fields([
      ['Tasks', r.counts.tasks],
      ['Merged tasks', r.counts.merged],
      ['Agents', r.counts.agents],
      ['Checks', r.counts.checks],
      ['Passed checks', r.counts.passed],
      ['Failed checks', r.counts.failed],
      ['Events', r.counts.events],
      ['Tokens', r.usage.tokens],
      ['Cost (USD)', r.usage.usd],
    ]),
  )
  section(
    'Recovery and problems',
    ...fields([
      ['Recoveries', r.recoveries],
      ['Checkpoint', r.checkpoint],
      ['Prior session', r.prior],
      ['Problem', r.problem],
    ]),
  )
  section('Decisions', ...list(r.decisions))
  section(
    'Next steps',
    ...(r.counts.merged
      ? [md(`Review the local branch ${r.branch} against ${r.base || 'the baseline'}.`)]
      : []),
    ...list(
      tasks
        .filter((t) => t.state !== 'merged')
        .map((t) => `${t.id} ${t.title} · ${t.reason || t.state}`)
        .concat(
          r.verdicts.filter((v) => v.status !== 'verified').map((v) => `${v.requirement} · ${v.evidence}`),
        ),
    ),
  )

  section(
    'Event evidence',
    ...table(
      ['Time', 'Agent', 'Parent', 'Kind', 'Detail', 'Source'],
      evidence.map((e) => [e.at, e.agent, e.parent, e.kind, e.text]),
      evidence.map((e) => `[Line ${e.line}](events.jsonl#L${e.line})`),
    ),
  )
  const markdown = `${lines.join('\n')}\n`
  atomic(ctx.file('REPORT.md'), markdown)
  atomic(ctx.file('report.json'), r)
  return markdown
}

type Analysis = { revision?: string; key?: string }
type AnalysisPaging = { total: number; pageSize: number; pageIndex?: number }

function analysisPageFingerprint(analyses: Analysis[]) {
  return JSON.stringify(
    analyses
      .map(({ key, revision }) => (key ? `key:${key}` : `revision:${revision ?? ''}`))
      .sort((a, b) => a.localeCompare(b, 'en')),
  )
}

function validAnalysisPaging(paging: AnalysisPaging, page: number) {
  return (
    Number.isSafeInteger(paging.pageSize) &&
    paging.pageSize > 0 &&
    Number.isSafeInteger(paging.total) &&
    paging.total > 0 &&
    (paging.pageIndex === undefined || paging.pageIndex === page)
  )
}

export async function sonar(ctx: Session, sha: string): Promise<boolean> {
  const { s } = ctx
  const project = s.config.sonarProject
  if (!project) {
    s.sonar = 'unconfigured'
    return true
  }
  s.sonar = 'pending'
  if (!sha) return false
  const signal = AbortSignal.timeout(10_000)
  const token = process.env.SONAR_TOKEN
  const get = async (path: string, query: Record<string, string>): Promise<unknown> => {
    const url = new URL(path, 'https://sonarcloud.io')
    url.search = new URLSearchParams(query).toString()
    const response = await fetch(url, {
      signal,
      redirect: 'error',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!response.ok) throw Error('SonarCloud request failed')
    return response.json()
  }
  const seenPages = new Set<string>()
  try {
    for (let page = 1; ; page++) {
      const data = (await get('/api/project_analyses/search', {
        project,
        ...(s.branch ? { branch: s.branch } : {}),
        p: String(page),
        ps: '100',
      })) as {
        analyses?: Analysis[]
        paging?: AnalysisPaging
      }
      if (data.paging !== undefined && !validAnalysisPaging(data.paging, page)) return false
      if (!data.analyses?.length) return false
      const fingerprint = analysisPageFingerprint(data.analyses)
      if (seenPages.has(fingerprint)) return false
      seenPages.add(fingerprint)
      const analysis = data.analyses.find(
        (a) => a.revision === sha && typeof a.key === 'string' && a.key.length > 0,
      )
      if (analysis?.key) {
        const gate = (await get('/api/qualitygates/project_status', { analysisId: analysis.key })) as {
          projectStatus?: { status?: string }
        }
        const status = gate.projectStatus?.status
        if (status === 'OK' || status === 'ERROR' || status === 'WARN') s.sonar = status
        return status === 'OK'
      }
      if (!data.paging || page * data.paging.pageSize >= data.paging.total || signal.aborted)
        return false
    }
  } catch {
    return false
  }
}
