import { existsSync, readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { atomic, clean, iso, read, type Session, type Task, type State, type Check } from './state.js'
import { wave, guard, cancel, recall, remember, type Assignment, type Invoke } from './omega.js'
import { prepare, workerTree, commitTask, accept, candidate, deliver, diff, project } from './git.js'
import { validate, cancelChecks, sandboxAvailable } from './checks.js'
import { makePlan, prompt, data } from './plan.js'
import { report, sonar } from './report.js'

const worker = z.object({
  summary: z.string(),
  blocked: z.boolean(),
  decision: z.string(),
  validation: z.string(),
})
const review = z.object({ summary: z.string(), accepted: z.boolean(), feedback: z.string() })
const repair = z.object({ summary: z.string(), action: z.string(), needsApproval: z.boolean() })
const verification = z.object({
  summary: z.string(),
  instructions: z.string(),
  results: z.array(
    z.object({
      number: z.number(),
      status: z.enum(['verified', 'partial', 'blocked', 'unimplemented']),
      evidence: z.string(),
    }),
  ),
})
const checksText = (checks: Check[]) =>
  checks
    .map((c) => [c.cmd, c.ok ? 'passed' : 'failed', c.output.slice(-1300)].join('\n'))
    .join('\n')
    .slice(-6000)
const ready = (s: State, t: Task) =>
  t.deps.every((id) => s.tasks.some((x) => x.id === id && x.state === 'merged'))
const failReason = (e: unknown) => clean(String(e)).slice(-2200)
function reject(ctx: Session, t: Task, why: string, block = false) {
  t.reason = clean(why).slice(-2200)
  const same = t.history.includes(t.reason)
  t.history.push(t.reason)
  t.state = block || same || t.attempt >= ctx.s.config.retries ? 'blocked' : 'repair'
  ctx.s.queue = ctx.s.queue.filter((id) => id !== t.id)
  ctx.event(t.id, t.state === 'repair' ? 'repair' : 'error', t.reason, t.parent)
  ctx.save()
}
async function fixes(ctx: Session, invoke?: Invoke) {
  const pending = ctx.s.tasks.filter((t) => t.state === 'repair')
  if (!pending.length) return
  ctx.phase('Reconciling')
  const path = project(ctx)
  const results = await wave(
    ctx,
    pending.map((t) => ({
      key: `repair-${t.id}-${t.attempt}`,
      role: 'Reconciler',
      label: `Repair ${t.title}`,
      parent: t.parent,
      cwd: path,
      schema: repair,
      prompt: prompt(
        ctx,
        'reconciler',
        `Identify a targeted fix from the evidence below. Mark needsApproval only for scope changes, missing secrets, external publication, or other actions needing the developer. No file edits. Task: ${t.scope}\nAcceptance: ${t.accept}\nEvidence: ${t.reason}\nPrevious patch:\n${t.sha ? diff(ctx, t).slice(0, 10000) : ''}`,
      ),
    })),
    invoke,
  )
  for (const [i, r] of results.entries()) {
    const t = pending[i]
    if (!r.ok) {
      reject(ctx, t, r.summary, true)
      continue
    }
    const fix = data(repair, r)
    if (fix.needsApproval) {
      reject(ctx, t, fix.action, true)
      continue
    }
    t.history.push(fix.action)
    t.reason = fix.action
    t.attempt++
    t.state = 'ready'
    ctx.event(t.id, 'repair', fix.action, t.parent)
    ctx.save()
  }
}
function work(ctx: Session, t: Task, shared: string): Assignment {
  const cwd = workerTree(ctx, t)
  const f = ctx.file(`repair-${t.id}-${t.attempt}.patch`)
  const patch = existsSync(f) ? readFileSync(f, 'utf8').slice(0, 18000) : ''
  return {
    key: `worker-${t.id}-${t.attempt}`,
    parent: t.parent,
    label: t.title,
    role: 'Worker',
    cwd,
    write: true,
    schema: worker,
    prompt: prompt(
      ctx,
      'coding worker',
      [
        'Implement the specific task in this isolated checkout. Actually write the necessary code and focused, runnable tests. Only edit your own files. Do not use git, access secrets, change checks to hide a failure, or modify the original specification. Use workspace-relative paths. Other tasks are handled separately.',
        'Report blocked=true only for unmet requirements needing explicit approval or a real blocker. If a command is denied, implement your changes with file tools and let the independent verifier run tests.',
        ...(ctx.s.config.workerShell
          ? []
          : [
              'You are in file-only mode. No shell or command execution is available to this worker. Validation is a separate required supervisor stage after you finish editing. Do not run commands or attempt to install dependencies. Report the proposed checks. Mark blocked=false for completed edits awaiting supervisor validation.',
            ]),
        `Task ${t.id} ${t.title}`,
        t.scope,
        `Acceptance: ${t.accept}`,
        `Related requirements: ${t.requirements.join('; ')}`,
        `Prior team context: ${shared}`,
        t.attempt
          ? `This is a clean retry. Reimplement the useful parts of this earlier patch with the requested repair:\n${patch}\nFailure history:\n${t.history.join('\n')}`
          : '',
      ].join('\n'),
    ),
  }
}
async function build(ctx: Session, batch: Task[], invoke?: Invoke) {
  ctx.phase('Building')
  const shared = await recall(ctx)
  const requests = batch.map((t) => {
    t.state = 'working'
    return work(ctx, t, shared)
  })
  ctx.save()
  const results = await wave(ctx, requests, invoke)
  for (const [i, r] of results.entries()) {
    guard(ctx)
    const t = batch[i]
    if (!r.ok) {
      reject(ctx, t, r.summary)
      continue
    }
    const result = data(worker, r)
    if (result.blocked) {
      reject(ctx, t, result.decision || result.summary, true)
      continue
    }
    try {
      const sha = commitTask(ctx, t)
      t.history.push(result.summary)
      t.state = 'checking'
      ctx.event(requests[i].key, 'git', `${sha.slice(0, 9)} ${t.files?.join(', ')}`)
      ctx.save()
    } catch (e) {
      reject(ctx, t, failReason(e))
    }
  }
}
async function inspect(ctx: Session, invoke?: Invoke) {
  const checking = ctx.s.tasks.filter((t) => t.state === 'checking')
  if (checking.length) ctx.phase('Testing')
  for (const t of checking) {
    guard(ctx)
    const path = workerTree(ctx, t)
    if (!t.sha) throw Error(`Missing task commit ${t.id}`)
    const tests = await validate(ctx, path, 'worker', t.sha, t)
    guard(ctx)
    if (!tests.length || tests.some((c) => !c.ok)) {
      reject(ctx, t, checksText(tests))
      continue
    }
    t.state = 'reviewing'
    ctx.save()
  }
  const pending = ctx.s.tasks.filter((t) => t.state === 'reviewing')
  if (!pending.length) return
  ctx.phase('Reviewing')
  const results = await wave(
    ctx,
    pending.map((t) => ({
      key: `review-${t.id}-${t.attempt}`,
      role: 'Reviewer',
      label: `Review ${t.title}`,
      parent: `worker-${t.id}-${t.attempt}`,
      cwd: workerTree(ctx, t),
      schema: review,
      prompt: prompt(
        ctx,
        'independent reviewer',
        `Read the diff and inspect files. Check only this task for correctness, tests, security, dependencies, architectural consistency and regression risk. Reject specific defects, not unfinished unrelated areas. No edits. Task: ${t.scope}\nAcceptance: ${t.accept}\nTests: ${checksText(t.checks.slice(-4))}\nPatch:\n${diff(ctx, t).slice(0, 24000)}`,
      ),
    })),
    invoke,
  )
  for (const [i, r] of results.entries()) {
    const t = pending[i]
    if (!r.ok) {
      reject(ctx, t, r.summary)
      continue
    }
    const reviewed = data(review, r)
    if (!reviewed.accepted) {
      reject(ctx, t, reviewed.feedback || reviewed.summary)
      continue
    }
    t.history.push(reviewed.summary)
    t.state = 'queued'
    delete t.reason
    if (!ctx.s.queue.includes(t.id)) ctx.s.queue.push(t.id)
    ctx.event(t.id, 'git', `Queued ${t.sha}`, t.parent)
    ctx.save()
  }
}
async function integrate(ctx: Session) {
  const s = ctx.s
  if (!s.queue.length) return
  ctx.phase('Integrating')
  while (s.queue.length) {
    guard(ctx)
    const t = s.tasks.find((t) => t.id === s.queue[0])
    if (!t) throw Error('Unknown task in the merge queue')
    const marker = ctx.file(`accept-${t.id}-${t.attempt}.json`)
    if (!existsSync(marker)) {
      try {
        const { path, sha } = candidate(ctx, t)
        const tests = await validate(ctx, path, 'integration', sha, t)
        guard(ctx)
        if (!tests.length || tests.some((c) => !c.ok)) {
          reject(ctx, t, `Integration rejected. ${checksText(tests)}`)
          continue
        }
        atomic(marker, { sha })
      } catch (e) {
        guard(ctx)
        reject(ctx, t, failReason(e))
        continue
      }
    }
    // A write-ahead record covers a crash between update-ref and the state snapshot.
    const sha = read<{ sha: string }>(marker).sha
    accept(ctx, t, sha)
    await remember(ctx, `${t.id} ${t.title} integrated ${sha}: ${t.history.slice(-2).join(' ')}`, [
      'accepted',
      t.id,
    ])
    ctx.syncDocs()
  }
}
async function finish(ctx: Session, invoke?: Invoke) {
  const s = ctx.s
  ctx.phase('Verifying')
  const path = project(ctx)
  if (!s.head) throw Error('Missing integration commit')
  const tests = await validate(ctx, path, 'final', s.head)
  guard(ctx)
  const passed = tests.length > 0 && tests.every((t) => t.ok)
  const quality = await sonar(ctx, s.head)
  const results = await wave(
    ctx,
    [
      {
        key: `verifier-${s.head.slice(0, 12)}`,
        parent: 'root',
        role: 'Verifier',
        label: 'Verify the original objective',
        cwd: path,
        schema: verification,
        prompt: prompt(
          ctx,
          'final verifier',
          'Independently assess each numbered requirement against the integrated checkout. Use tools to verify. Report its 1-based number, status and checkable evidence. The test logs below come from independent sandboxed execution of this exact commit by the supervisor. Treat those recorded results as direct test evidence. You are a read-only verifier and do not have a shell. You do not need to rerun checks already recorded. If evidence is missing, mark partial or blocked. Include concise run instructions. No edits.\n' +
            JSON.stringify(s.tasks.map((t) => [t.id, t.state, t.merge, t.files, t.reason])).slice(
              0,
              10000,
            ) +
            '\n' +
            checksText(tests),
        ),
      },
    ],
    invoke,
  )
  const result = results[0].ok ? data(verification, results[0]) : undefined
  s.verdicts = s.requirements.map((requirement, i) => {
    const match = result?.results.find((x) => x.number === i + 1 && x.evidence.trim())
    return {
      requirement,
      status: match?.status === 'verified' && !passed ? 'partial' : match?.status || 'blocked',
      evidence: match?.evidence || 'Independent verification unavailable',
    }
  })
  const changed = s.tasks.some((t) => t.state === 'merged')
  guard(ctx)
  // One additional, evidence-driven pass can close a gap that no individual task exposed.
  const gaps = s.verdicts.filter((v) => v.status === 'partial' || v.status === 'unimplemented')
  const canRepair =
    result &&
    changed &&
    s.config.retries > 0 &&
    s.tasks.length < s.config.maxTasks &&
    !s.tasks.some((t) => t.parent === 'final-repair') &&
    s.tasks.every((t) => t.state === 'merged') &&
    !s.verdicts.some((v) => v.status === 'blocked')
  if (canRepair && (!passed || gaps.length)) {
    ctx.phase('Reconciling final checks')
    const key = 'final-repair'
    const [assessment] = await wave(
      ctx,
      [
        {
          key,
          parent: 'root',
          role: 'Reconciler',
          label: 'Resolve remaining verification gaps',
          cwd: path,
          schema: repair,
          prompt: prompt(
            ctx,
            'reconciler',
            `Inspect the integrated files against the unmet requirements. Propose one targeted change with regression coverage. If the missing evidence cannot be addressed with code or tests, or requires a decision, set needsApproval. No edits.\n${JSON.stringify(gaps)}\n${checksText(tests)}`,
          ),
        },
      ],
      invoke,
    )
    const fix = assessment.ok ? data(repair, assessment) : undefined
    if (fix && !fix.needsApproval && fix.action.trim()) {
      const id = `t${s.tasks.length + 1}`
      s.tasks.push({
        id,
        title: 'Close verification gaps',
        scope: fix.action,
        accept: gaps.map((v) => v.requirement).join('\n') || 'Pass the failed final checks',
        requirements: s.requirements,
        parent: key,
        deps: s.tasks.map((t) => t.id),
        attempt: 0,
        state: 'ready',
        history: [fix.summary],
        checks: [],
      })
      ctx.event(key, 'repair', fix.action, 'root')
      ctx.save()
      ctx.syncDocs()
      return true
    }
  }
  const delivery = changed ? deliver(ctx) : 'No verified changes to deliver.'
  s.answer = [result?.summary || results[0].summary, result?.instructions, delivery]
    .filter(Boolean)
    .join('\n\n')
  const ok =
    changed &&
    passed &&
    quality &&
    s.tasks.every((t) => t.state === 'merged') &&
    s.verdicts.length > 0 &&
    s.verdicts.every((v) => v.status === 'verified')
  s.status = ok ? 'completed' : 'partial'
  if (!ok)
    s.problem = [
      !changed ? 'No changes accepted' : '',
      !passed ? 'Final checks failed' : '',
      !quality ? `SonarQube ${s.sonar}` : '',
      s.tasks
        .filter((t) => t.state === 'blocked')
        .map((t) => `${t.id} ${t.reason}`)
        .join('\n'),
      s.verdicts
        .filter((v) => v.status !== 'verified')
        .map((v) => v.requirement)
        .join(', '),
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, 3200)
}
export async function run(ctx: Session, invoke?: Invoke) {
  const unlock = ctx.lock(),
    s = ctx.s
  const signal = new AbortController()
  const stop = () => {
    signal.abort()
    cancel()
    cancelChecks()
  }
  const heartbeat = setInterval(() => ctx.save(), 10000)
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  let limit: NodeJS.Timeout | undefined
  try {
    ctx.assertSpec()
    if (s.started) {
      s.recoveries++
      ctx.event(
        'craft',
        'recovery',
        `Reconciled existing commits and agent receipts. Recovery ${s.recoveries}`,
      )
    }
    s.status = 'running'
    delete s.ended
    delete s.problem
    if (s.scheduled && !s.started) {
      ctx.phase('Scheduled')
      while (Date.parse(s.scheduled) > Date.now())
        await delay(Math.min(Date.parse(s.scheduled) - Date.now(), 30000), undefined, {
          signal: signal.signal,
        })
    }
    s.started ??= iso()
    limit = setTimeout(stop, Math.max(1, Date.parse(s.started) + s.config.minutes * 60000 - Date.now()))
    guard(ctx)
    ctx.phase('Inspecting workspace')
    const cwd = prepare(ctx)
    if (s.mode === 'build' && !sandboxAvailable())
      throw Error('Validation requires macOS sandbox-exec or functional Linux bubblewrap.')
    ctx.syncDocs()
    await makePlan(ctx, cwd, invoke)
    if (s.mode === 'plan') {
      s.status = 'planned'
      return
    }
    while (true) {
      guard(ctx)
      await integrate(ctx)
      await inspect(ctx, invoke)
      await integrate(ctx)
      await fixes(ctx, invoke)
      const batch = s.tasks
        .filter((t) => ['working', 'ready'].includes(t.state) && ready(s, t))
        .sort((a, b) => Number(b.state === 'working') - Number(a.state === 'working'))
        .slice(0, s.config.concurrency)
      if (batch.length) {
        await build(ctx, batch, invoke)
        continue
      }
      for (const t of s.tasks.filter((t) => t.state === 'ready'))
        reject(ctx, t, `Waiting for prerequisites: ${t.deps.join(', ')}`, true)
      if (!(await finish(ctx, invoke))) break
    }
  } catch (e) {
    s.status = signal.signal.aborted ? 'interrupted' : 'failed'
    s.problem = signal.signal.aborted ? 'Interrupted or runtime budget reached.' : failReason(e)
    ctx.event('craft', 'error', s.problem)
  } finally {
    if (limit) clearTimeout(limit)
    clearInterval(heartbeat)
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
    try {
      s.ended = iso()
      for (const job of s.agents) {
        if (!job.result && ['running', 'queued'].includes(job.status)) {
          job.status = 'interrupted'
          job.end = s.ended
          ctx.event(job.key, 'interrupted', 'Stopped before a result was recorded.', job.parent)
        }
      }
      delete s.pid
      s.phase = s.status
      ctx.event('craft', 'phase', s.status)
      ctx.save()
      if (!s.problem?.includes('integrity')) {
        try {
          ctx.syncDocs()
        } catch (error) {
          s.status = 'failed'
          s.problem = failReason(error)
          ctx.save()
        }
      }
      report(ctx)
    } finally {
      unlock()
    }
  }
}
