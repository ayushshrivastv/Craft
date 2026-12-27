import { stdin, stdout } from 'node:process'
import { StringDecoder } from 'node:string_decoder'
import { basename } from 'node:path'
import { diff } from './git.js'
import stringWidth from 'string-width'
import { alive, config, list, load, Session, type Config, type Event, type State } from './state.js'
import {
  elapsed,
  theme,
  agentTree,
  bg,
  clip,
  colors,
  craft,
  editor,
  frameDiff,
  model,
  one,
  segmenter,
  splitBar,
  time,
  title,
  transcript,
  type Row,
} from './tui-view.js'

const commands = [
  ['/sessions', 'Browse sessions'],
  ['/new', 'Start a fresh session'],
  ['/resume', 'Resume the current session or an ID'],
  ['/stop', 'Stop the current session or an ID'],
  ['/plan', 'Toggle Build / Plan'],
  ['/report', 'Read the session report'],
  ['/agents', 'Focus the live agent tree'],
  ['/runtime', 'Inspect Omega checkpoints and Tirion tools'],
  ['/logs', 'Read detailed event logs'],
  ['/login --codex', 'Use ChatGPT through your Codex sign-in'],
  ['/login', 'Configure a Tirion provider'],
  ['/file', 'Attach a project file to the prompt'],
  ['/quit', 'Disconnect from Craft'],
] as const
const keys: Record<string, string> = {
  A: 'up',
  B: 'down',
  C: 'right',
  D: 'left',
  H: 'home',
  F: 'end',
  '1~': 'home',
  '4~': 'end',
  '7~': 'home',
  '8~': 'end',
  '3~': 'delete',
  '5~': 'pgup',
  '6~': 'pgdn',
  Z: 'tab',
  '13;2u': 'newline',
  '27;2;13~': 'newline',
}
const live = (s: State) => !s.ended && (s.status === 'pending' || alive(s.pid))

export async function tui(
  root: string,
  submit: (objective: string, mode: 'build' | 'plan', prior?: string) => Promise<string>,
  resume: (id: string) => Promise<void>,
  stop: (id: string) => void,
  login: (codex: boolean) => Promise<void>,
  getConfig = () => config(root),
  connection = () => 'Tirion',
  attachment = (path: string) => path,
): Promise<void> {
  if (!stdin.isTTY || !stdout.isTTY) throw Error('Craft’s terminal UI requires an interactive terminal.')
  let id: string | undefined,
    state: State | undefined,
    events: Event[] = [],
    recent: State[] = [],
    cfg: Config | undefined
  let view: 'transcript' | 'logs' | 'report' | 'runtime' = 'transcript',
    menu: 'sessions' | 'commands' | undefined,
    choice = 0
  let focus: 'composer' | 'tree' = 'composer',
    selected: string | undefined,
    expanded: string | undefined,
    reveal = false
  let value = '',
    cursor = 0,
    draft = '',
    history: string[] = [],
    historyIndex = 0,
    mode: State['mode'] = 'build'
  let offset = 0,
    bodySize = 1,
    maxOffset = 0,
    previous: string[] = [],
    notice = '',
    busy = false,
    attached = false,
    closed = false,
    discover = true
  let input = '',
    pasting = false,
    pasted = '',
    escapeTimer: ReturnType<typeof setTimeout> | undefined
  let lastCaret = '',
    patch = '',
    patchKey = '',
    connected = 'Checking Tirion…'
  let editorCache: ReturnType<typeof editor> | undefined,
    editorKey = ''
  const checkAccount = () => {
    try {
      connected = connection()
    } catch {
      connected = 'Setup required · /login'
    }
  }
  setImmediate(checkAccount)
  const decoder = new StringDecoder('utf8'),
    raw = stdin.isRaw,
    flowing = stdin.readableFlowing
  let finish!: () => void
  const done = new Promise<void>((resolve) => {
    finish = resolve
  })
  const error = (e: unknown) => {
    notice = one(e instanceof Error ? e.message : String(e))
  }
  function open(next?: string) {
    id = next
    state = undefined
    events = []
    discover = false
    menu = undefined
    view = 'transcript'
    offset = 0
    focus = 'composer'
    selected = expanded = undefined
    reveal = false
  }
  function poll() {
    try {
      const ids = list(root)
      recent = []
      let active: State | undefined, current: State | undefined
      for (const key of ids) {
        if (recent.length >= 30 && (!discover || active) && (!id || current)) break
        try {
          const s = load(root, key)
          if (!s.ended && s.status === 'running' && !alive(s.pid)) {
            s.status = 'interrupted'
            s.phase = 'Interrupted · /resume'
          }
          if (recent.length < 30) recent.push(s)
          if (key === id) current = s
          if (discover && !active && live(s)) active = s
        } catch {
          /* A session may disappear between directory listing and load. */
        }
      }
      if (!id && discover && active) {
        open(active.id)
        current = active
        mode = active.mode
      }
      if (id) {
        state = current ?? load(root, id)
        events = new Session(root, state).events()
        const expandedTask = state.tasks.find((t) => expanded === `worker-${t.id}-${t.attempt}`)
        const key = expandedTask?.sha ?? ''
        if (key !== patchKey) {
          patchKey = key
          patch = ''
          if (expandedTask?.sha) patch = diff(new Session(root, state), expandedTask).slice(0, 14000)
        }
      } else cfg = getConfig()
      theme(state?.config.theme ?? cfg?.theme ?? 'dark')
    } catch (e) {
      error(e)
    }
  }
  const selectedJobs = () => agentTree(state?.agents ?? []).map((r) => r.job.key)
  const options = () =>
    menu === 'sessions' ? recent.map((s) => [s.id, `${one(s.status)} · ${title(s)}`]) : commands
  function draw() {
    if (!attached || closed) return
    const { muted, blue, white } = colors()
    const H = Math.max(1, stdout.rows || 24),
      W = Math.max(1, (stdout.columns || 80) - 1)
    const w = Math.min(W >= 18 ? W - 4 : W, 100),
      margin = ' '.repeat(Math.floor((W - w) / 2))
    const screen: string[] = [],
      pad = (text: string) => margin + text
    const row = (text: string, tone = white) => ({ text: tone + clip(text, w) })
    const heading = state ? `# ${title(state)}` : id ? `# ${id}` : `Craft  /  ${one(basename(root))}`
    const usage = state?.usage
    const clock = [
      w < 55 || usage?.tokens === undefined ? '' : `${usage.tokens.toLocaleString()} tokens`,
      w < 55 || usage?.usd === undefined
        ? ''
        : `$${usage.usd.toLocaleString(undefined, { maximumFractionDigits: 6 })}`,
      state ? elapsed(state) : connected,
    ]
      .filter(Boolean)
      .join('  ·  ')
    if (H >= 5) {
      const inset = w >= 18 ? '  ' : ''
      const bar = bg('backgroundPanel') + inset
      if (state && H >= 28) screen.push(pad(bar + ' '.repeat(w - inset.length)))
      screen.push(pad(`${bar}\x1b[1m${splitBar(heading, clock, w - 2 * inset.length)}\x1b[22m${inset}`))
      if (state && H >= 28) screen.push(pad(bar + ' '.repeat(w - inset.length)))
    }
    const editWidth = Math.max(1, w - 4),
      nextKey = `${editWidth}-${cursor}-${value}`
    if (!editorCache || nextKey !== editorKey) {
      editorCache = editor(value, cursor, editWidth)
      editorKey = nextKey
    }
    const ed = editorCache
    const editCount = Math.min(ed.lines.length, Math.max(1, Math.min(6, Math.floor(H / 4))))
    const editStart = Math.max(0, ed.y - editCount + 1)
    const composer: string[] = []
    function stripe(left: string, right = '') {
      const inner = Math.max(0, w - 2),
        rw = stringWidth(right),
        text = clip(left, rw + 3 < inner ? inner - rw - 2 : inner)
      const gap = Math.max(0, inner - stringWidth(text))
      return (
        bg('backgroundElement') +
        blue +
        (w > 1 ? '▏ ' : '▏') +
        (value || !text ? white : muted) +
        text +
        (right && rw + 2 <= gap ? ' '.repeat(gap - rw) + muted + right : ' '.repeat(gap))
      )
    }
    if (H >= 12) composer.push(stripe(''))
    const editorRow = composer.length
    for (const l of ed.lines.slice(editStart, editStart + editCount)) {
      const placeholder = !value ? (state ? 'Add a follow-up…' : 'Describe what Craft should build…') : l
      composer.push(stripe(placeholder))
    }
    if (H >= 12) composer.push(stripe(''))
    if (H >= 4) {
      const label = mode === 'build' ? 'Build' : 'Plan'
      const detail = model(state?.config ?? cfg)
      composer.push(
        bg('backgroundElement') +
          blue +
          clip(`▏ ${label}  `, w) +
          muted +
          clip(detail, w - label.length - 4) +
          ' '.repeat(Math.max(0, w - 4 - label.length - stringWidth(detail))),
      )
    }
    const footer = H >= 3 ? 1 : 0
    const status =
      (busy ? 'Working…' : notice) ||
      (offset
        ? `${offset} lines below`
        : state
          ? state.id
          : one(root.length > w - 50 ? `…/${basename(root)}` : root))
    const shortcut = menu
      ? '↑↓ select   ↵ open   esc back'
      : focus === 'tree'
        ? '↑↓ agent   ↵ details   esc back'
        : w >= 62
          ? state
            ? 'pgup scroll   tab agents   ctrl+p commands   ^c detach'
            : 'ctrl+j newline   tab sessions   ctrl+p commands'
          : '^P commands  tab menu'
    bodySize = Math.max(0, H - screen.length - composer.length - footer)
    let body: Row[] = [],
      first = 0
    if (menu) {
      const opts = options()
      choice = Math.max(0, Math.min(choice, opts.length - 1))
      const label = menu === 'sessions' ? 'SESSION DIRECTORY' : 'COMMAND PALETTE'
      body = [
        row(label, blue),
        row(''),
        ...opts.map(([key, label], i) =>
          row(
            `${i === choice ? '›' : ' '} ${key}  ${label}`,
            i === choice ? bg('backgroundElement') + blue : w < 40 ? white : muted,
          ),
        ),
      ]
      if (!opts.length) body.push(row('No matches', muted))
      first = Math.max(0, choice + 3 - bodySize)
    } else if (state) {
      body = [
        row(''),
        ...transcript(state, events, w, focus === 'tree' ? selected : undefined, expanded, view, patch),
      ]
      maxOffset = Math.max(0, body.length - bodySize)
      if (reveal) {
        const ix = body.findIndex((r) => r.key === selected),
          top = maxOffset - offset
        if (ix >= 0 && (ix < top || ix >= top + bodySize || expanded === selected)) offset = maxOffset - ix
        reveal = false
      }
      offset = Math.max(0, Math.min(maxOffset, offset))
      first = maxOffset - offset
    } else {
      const logo = w >= 42 && bodySize >= 12 ? craft : ['C R A F T']
      const center = (s: string, tone = white) =>
        row(' '.repeat(Math.max(0, Math.floor((w - stringWidth(s)) / 2))) + s, tone)
      const space = Math.max(0, Math.floor((bodySize - logo.length - 4 - Math.min(4, recent.length)) / 2))
      body = [
        ...Array.from({ length: space }, () => row('')),
        ...logo.map((l, i) => center(l.padEnd(logo[0].length), i < 3 ? white : muted)),
        row(''),
      ]
      if (recent.length) {
        body.push(row('Recent sessions', blue))
        for (const s of recent.slice(0, 4))
          body.push({
            text: splitBar(
              `  ${live(s) ? '●' : '○'}  ${title(s)}`,
              `${one(s.status)}  ${time(s.created)}`,
              w,
            ),
          })
      } else
        body.push(
          center(
            connected.includes('connected')
              ? 'Use /file to attach a specification'
              : 'Type /login to connect   ·   /file to attach a spec',
            muted,
          ),
        )
    }
    for (let i = 0; i < bodySize; i++) screen.push(pad(body[first + i]?.text ?? ''))
    const caretRow = screen.length + editorRow + ed.y - editStart + 1
    screen.push(...composer.map(pad))
    if (footer) screen.push(pad(splitBar(status, shortcut, w)))
    const frame = screen.slice(0, H)
    const paint = frameDiff(previous, frame)
    previous = frame
    const caret =
      focus === 'composer' && !menu && !busy && w >= 5
        ? `\x1b[${Math.min(H, caretRow)};${margin.length + 3 + ed.x}H\x1b[?25h`
        : ''
    if (paint || caret !== lastCaret) stdout.write(`\x1b[?25l${paint}${caret}`)
    lastCaret = caret
  }

  function attach() {
    stdin.setRawMode(true)
    attached = true
    previous = []
    stdout.write('\x1b[?1049h\x1b[?2004h\x1b[?25l\x1b[2J')
    stdin.resume()
  }
  function detach() {
    if (!attached) return
    attached = false
    stdin.setRawMode(raw)
    stdin.pause()
    stdout.write('\x1b[0m\x1b[?2004l\x1b[?25h\x1b[?1049l')
  }
  function quit() {
    closed = true
    finish()
  }
  const resize = () => {
    previous = []
    draw()
  }
  const tick = () => {
    if (attached && !closed) {
      poll()
      draw()
    }
  }
  function tree() {
    const jobs = selectedJobs()
    if (!jobs.length) {
      notice = 'No agents yet'
      return
    }
    view = 'transcript'
    menu = undefined
    focus = 'tree'
    selected = jobs.includes(selected ?? '') ? selected : jobs[0]
    reveal = true
  }
  async function action(text: string) {
    const [cmd, target] = text.split(/\s+/, 2)
    const sid = target ?? id
    switch (cmd) {
      case '/quit':
        quit()
        return
      case '/new':
        open()
        return
      case '/sessions':
        menu = 'sessions'
        choice = 0
        return
      case '/plan':
        mode = mode === 'build' ? 'plan' : 'build'
        return
      case '/agents':
        tree()
        return
      case '/runtime':
      case '/logs':
      case '/report':
        if (!state) throw Error('Open a session first.')
        view = cmd === '/runtime' ? 'runtime' : cmd === '/logs' ? 'logs' : 'report'
        focus = 'composer'
        offset = 0
        return
      case '/login':
        detach()
        try {
          await login(target === '--codex')
          checkAccount()
        } finally {
          if (!closed) attach()
        }
        return
      case '/file': {
        const path = text.slice(5).trim()
        insert(path ? attachment(path) : '/file ')
        return
      }
      case '/resume':
      case '/stop':
        if (!sid) throw Error(`Usage: ${cmd} <session-id>`)
        load(root, sid)
        if (cmd === '/resume') {
          await resume(sid)
          open(sid)
        } else {
          stop(sid)
          notice = `Stop requested · ${sid}`
        }
        return
      default:
        if (cmd.startsWith('/')) throw Error('Unknown command. Press Ctrl+P for available commands.')
        open(await submit(text, mode, id))
    }
  }
  async function run(text: string) {
    if (!text.trim() || busy) return
    const original = value,
      at = cursor
    value = ''
    cursor = 0
    notice = ''
    busy = true
    try {
      draw()
      await action(text.startsWith('/') ? text.trim() : text)
      if (history.at(-1) !== text) history.push(text)
      historyIndex = history.length
      draft = ''
    } catch (e) {
      error(e)
      value = original
      cursor = at
    } finally {
      busy = false
      if (!closed) {
        poll()
        draw()
      }
    }
  }
  const insert = (s: string) => {
    s = s
      .replace(/\r\n?/g, '\n')
      .replace(/\t/g, '    ')
      .replace(/(?!\n)[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '')
    if (value.length + s.length > 120000) {
      notice = 'Objective limit: 120,000 characters'
      return
    }
    value = value.slice(0, cursor) + s + value.slice(cursor)
    cursor += s.length
  }
  function key(k: string, text = '') {
    if (k === 'quit') {
      quit()
      return
    }
    if (busy || closed) return
    notice = ''
    if (k === 'palette') {
      menu = menu === 'commands' ? undefined : 'commands'
      choice = 0
      return
    }
    if (k === 'esc') {
      if (menu) menu = undefined
      else if (expanded) {
        expanded = undefined
        reveal = true
      } else if (focus === 'tree') {
        focus = 'composer'
        offset = 0
      } else if (view !== 'transcript') {
        view = 'transcript'
        offset = 0
      }
      return
    }
    if (menu) {
      if (k === 'up' || k === 'down') choice += k === 'up' ? -1 : 1
      if (k === 'enter') {
        const option = options()[choice]
        if (!option) return
        if (menu === 'sessions') {
          open(option[0])
          mode = recent.find((s) => s.id === id)?.mode ?? mode
          poll()
        } else {
          menu = undefined
          void run(option[0])
        }
      }
      return
    }
    if (k === 'pgup' || k === 'pgdn') {
      offset = Math.max(
        0,
        Math.min(maxOffset, offset + (k === 'pgup' ? 1 : -1) * Math.max(1, bodySize - 2)),
      )
      return
    }
    if (k === 'tab') {
      if (focus === 'tree') {
        focus = 'composer'
        expanded = undefined
        offset = 0
      } else if (state) tree()
      else {
        menu = 'sessions'
        choice = 0
      }
      return
    }
    if (focus === 'tree') {
      const jobs = selectedJobs(),
        i = jobs.indexOf(selected ?? '')
      if (k === 'up' || k === 'down') {
        expanded = undefined
        selected = jobs[Math.max(0, Math.min(jobs.length - 1, i + (k === 'up' ? -1 : 1)))]
        reveal = true
      }
      if (k === 'enter') {
        expanded = expanded === selected ? undefined : selected
        reveal = true
      }
      return
    }
    if (k === 'enter') {
      void run(value)
      return
    }
    if (k === 'text' || k === 'newline') {
      insert(k === 'newline' ? '\n' : text)
      return
    }
    const segments = segmenter.segment(value)
    const prev = cursor ? (segments.containing(cursor - 1)?.index ?? cursor - 1) : 0
    const next =
      cursor < value.length
        ? (segments.containing(cursor)?.segment.length ?? 1) +
          (segments.containing(cursor)?.index ?? cursor)
        : value.length
    const start = cursor === 0 ? 0 : value.lastIndexOf('\n', cursor - 1) + 1
    const end = value.indexOf('\n', cursor),
      lineEnd = end < 0 ? value.length : end
    switch (k) {
      case 'left':
        cursor = prev
        break
      case 'right':
        cursor = next
        break
      case 'home':
        cursor = start
        break
      case 'end':
        cursor = lineEnd
        break
      case 'backspace':
        value = value.slice(0, prev) + value.slice(cursor)
        cursor = prev
        break
      case 'delete':
        value = value.slice(0, cursor) + value.slice(next)
        break
      case 'kill':
        value = value.slice(0, start) + value.slice(cursor)
        cursor = start
        break
      case 'up':
      case 'down': {
        if ((k === 'up' && start > 0) || (k === 'down' && end >= 0)) {
          const edge =
            k === 'up'
              ? start - 1
              : value.indexOf('\n', end + 1) === -1
                ? value.length
                : value.indexOf('\n', end + 1)
          const start2 = k === 'up' ? (edge === 0 ? 0 : value.lastIndexOf('\n', edge - 1) + 1) : end + 1
          const target = Math.min(edge, start2 + cursor - start)
          cursor = segments.containing(target)?.index ?? target
        } else if (history.length) {
          if (historyIndex === history.length) draft = value
          historyIndex = Math.max(0, Math.min(history.length, historyIndex + (k === 'up' ? -1 : 1)))
          value = history[historyIndex] ?? draft
          cursor = value.length
        }
      }
    }
  }

  const controls: Record<string, string> = {
    '\x03': 'quit',
    '\x04': 'quit',
    '\x10': 'palette',
    '\x01': 'home',
    '\x05': 'end',
    '\x15': 'kill',
    '\x7f': 'backspace',
    '\b': 'backspace',
    '\t': 'tab',
    '\r': 'enter',
    '\n': 'newline',
  }
  const pasteEnd = '\x1b[201~'
  let pasteOverflow = false
  function data(chunk: Buffer | string) {
    if (!attached || closed) return
    clearTimeout(escapeTimer)
    input += typeof chunk === 'string' ? chunk : decoder.write(chunk)
    while (input && !closed && attached) {
      if (pasting) {
        const i = input.indexOf(pasteEnd)
        const take = i < 0 ? Math.max(0, input.length - pasteEnd.length + 1) : i
        if (pasted.length + take > 120000) pasteOverflow = true
        if (!pasteOverflow) pasted += input.slice(0, take)
        input = input.slice(take + (i < 0 ? 0 : pasteEnd.length))
        if (i < 0) break
        pasting = false
        if (pasteOverflow) notice = 'Objective limit: 120,000 characters'
        else if (focus === 'composer' && !menu && !busy) insert(pasted)
        pasted = ''
        pasteOverflow = false
        continue
      }
      if (input[0] === '\x1b') {
        const csi = /^(?:\[|O)([0-?]*[ -/]*[@-~])/.exec(input.slice(1))
        if (csi) {
          input = input.slice(csi[0].length + 1)
          if (csi[1] === '200~') pasting = true
          else if (keys[csi[1]]) key(keys[csi[1]])
          continue
        }
        if (input.startsWith('\x1b\r') || input.startsWith('\x1b\n')) {
          input = input.slice(2)
          key('newline')
          continue
        }
        if (/^(?:(?:\[|O)[0-?]*[ -/]*)?$/.test(input.slice(1)) && input.length < 64) {
          escapeTimer = setTimeout(() => {
            const bare = input === '\x1b'
            input = ''
            if (bare) {
              key('esc')
              draw()
            }
          }, 40)
          break
        }
        input = input.slice(1)
        key('esc')
        continue
      }
      const text = /^\P{Cc}+/u.exec(input)?.[0]
      if (text) {
        input = input.slice(text.length)
        key('text', text)
        continue
      }
      const c = input[0]
      input = input.slice(input.startsWith('\r\n') ? 2 : 1)
      if (controls[c]) key(controls[c])
    }
    draw()
  }
  let timer: ReturnType<typeof setInterval> | undefined
  try {
    stdin.on('data', data).once('end', quit)
    stdout.on('resize', resize)
    process.on('SIGINT', quit).on('SIGTERM', quit).on('SIGHUP', quit)
    attach()
    tick()
    timer = setInterval(tick, 650)
    await done
  } finally {
    clearInterval(timer)
    clearTimeout(escapeTimer)
    stdin.off('data', data).off('end', quit)
    stdout.off('resize', resize)
    process.off('SIGINT', quit).off('SIGTERM', quit).off('SIGHUP', quit)
    detach()
    if (flowing) stdin.resume()
  }
}
