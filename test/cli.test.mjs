import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, realpathSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { create, Session, settings } from '../dist/state.js'
import { report } from '../dist/report.js'

function fixture(t) {
  const root = realpathSync(mkdtempSync('/tmp/craft-cli-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const env = {
    PATH: '/usr/bin:/bin',
    HOME: root,
    CRAFT_HOME: join(root, 'account'),
    CODEX_HOME: join(root, 'codex'),
    NODE_V8_COVERAGE: process.env.NODE_V8_COVERAGE,
  }
  const cli = resolve('dist/cli.js')
  function run(...args) {
    const r = spawnSync(process.execPath, [cli, ...args], {
      cwd: root,
      env,
      encoding: 'utf8',
      timeout: 12000,
    })
    if (r.error) throw r.error
    return r
  }
  const ctx = new Session(root, create(root, 'Local smoke check', settings.parse({})))
  Object.assign(ctx.s, {
    started: ctx.s.created,
    ended: ctx.s.created,
    status: 'planned',
    phase: 'planned',
    answer: 'Ready to build',
  })
  ctx.s.agents = [
    {
      key: 'root',
      parent: 'craft',
      label: 'Inspect workspace',
      role: 'Planner',
      start: ctx.s.created,
      status: 'completed',
      result: { ok: true, summary: 'Read the project' },
    },
  ]
  ctx.event('root', 'tool', 'read_slice hello.ts')
  ctx.save()
  report(ctx)
  return { run, root, env, ctx, cli }
}
test('CLI inspects saved sessions, validates settings and reports missing access without reading secrets', (t) => {
  const { run, ctx, root } = fixture(t)
  assert.match(run().stdout, /Interactive terminal/)
  assert.match(run('--version').stdout, /^\d+\.\d+\./)
  assert.equal(run('init').status, 0)
  assert.equal(JSON.parse(run('config', 'concurrency', '2').stdout).concurrency, 2)
  assert.equal(run('config', 'concurrency', '0').status, 1)
  assert.equal(run('config', 'nonexistent', '0').status, 1)
  assert.equal(JSON.parse(run('sessions', '--json').stdout)[0].id, ctx.s.id)
  assert.equal(JSON.parse(run('status', '--json').stdout).status, 'planned')
  assert.equal(JSON.parse(run('agents', '--json').stdout)[0].key, 'root')
  assert.match(run('logs').stdout, /hello.ts/)
  assert.equal(JSON.parse(run('report', '--json').stdout).counts.agents, 1)
  assert.match(run('resume').stdout, /Ready to build/)
  assert.match(run('stop').stderr, /No matching active/)
  assert.equal(run('login', '--codex').status, 1)
  assert.equal(run('doctor', '--json').status, 1)
  assert.equal(run('plan', 'No account').status, 1)
  writeFileSync(join(root, '.env'), 'PRIVATE_TEST_SENTINEL')
  for (const name of ['.env', '../outside']) {
    const result = run('run', '--file', name)
    assert.equal(result.status, 1)
    assert.doesNotMatch(result.stderr + result.stdout, /PRIVATE_TEST_SENTINEL/)
  }
})
test('PTY session browser, Unicode composer, agent details, logs, report, palette and detach', (t) => {
  const { cli, root, env } = fixture(t)
  const probe = spawnSync('python3', ['--version'])
  if (probe.status !== 0) {
    t.skip('Python PTY unavailable')
    return
  }
  mkdirSync(join(root, 'demo'))
  const result = spawnSync(
    'python3',
    [
      '-c',
      String.raw`
import os,pty,select,struct,termios,fcntl,time,sys
pid,fd=pty.fork()
if not pid:os.execl(sys.argv[1],*sys.argv[1:])
def size(w,h):
 fcntl.ioctl(fd,termios.TIOCSWINSZ,struct.pack('HHHH',h,w,0,0))
def wait(needle):
 out=b''
 end=time.monotonic()+8
 while time.monotonic()<end:
  if select.select([fd],[],[],.2)[0]:
   out+=os.read(fd,65536)
   if needle.encode() in out:return
 raise Exception((needle,out[-1600:]))
def send(b):
 os.write(fd,b)
 time.sleep(.16)
try:
 size(100,32)
 wait('Recent sessions')
 send(b'\t')
 wait('SESSION DIRECTORY')
 send(b'\r')
 wait('Inspect workspace')
 send(b'\t\r')
 wait('Read the project')
 send(b'\x1b')
 send(b'\t')
 send(b'/runtime\r')
 wait('Workflow orchestration')
 send(b'/logs\r')
 wait('read_slice hello.ts')
 send(b'/report\r')
 wait('Morning report')
 send(b'\x1b')
 send(b'\x10')
 wait('COMMAND PALETTE')
 send(b'\x1b')
 send('\u001b[200~hello\nworld 🚀\u001b[201~'.encode())
 wait('world')
 send(b'\x1b[D\x7f\x1b[H\x1b[C\x1b[3~\x1b[F\x01\x05\x15')
 size(36,14)
 send(b'\x03')
 for _ in range(80):
  if select.select([fd],[],[],.02)[0]:
   try:os.read(fd,65536)
   except OSError:pass
  status=os.waitpid(pid,os.WNOHANG)
  if status[0]:
   pid=0
   assert status[1]==0
   break
  time.sleep(.05)
 assert not pid
finally:
 if pid:os.kill(pid,9)
`,
      process.execPath,
      cli,
    ],
    { cwd: root, env, encoding: 'utf8', timeout: 45000 },
  )
  assert.equal(result.status, 0, result.stderr)
})

test('runtime separates Omega checkpoints from Tirion calls without exposing session details', (t) => {
  const { run, ctx } = fixture(t)
  ctx.event('root', 'start', 'model · sess_PRIVATE')
  ctx.event('root', 'tool', 'shell private-argument')
  ctx.event('root', 'tool', 'shell · Success')
  ctx.s.checkpoint = 'wave-worker / 1'
  ctx.event('omega', 'checkpoint', ctx.s.checkpoint)
  ctx.save()
  const { status, stdout } = run('runtime')
  assert.equal(status, 0)
  assert.match(stdout, /Omega.*Workflow orchestration/)
  assert.match(stdout, /wave-worker \/ 1/)
  assert.match(stdout, /Tirion.*Agent execution/)
  assert.match(stdout, /Tool calls {2}2/)
  assert.match(stdout, /read_slice.*shell/)
  assert.doesNotMatch(stdout, /sess_PRIVATE|private-argument|hello.ts/)
  assert.match(run('runtime', ctx.s.id, '--json').stdout, /Craft.*Git integration/)
})
