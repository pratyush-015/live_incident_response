import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { variants } from '../mutations.mjs'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { createServer } from 'node:net'

const mode = process.argv[2],
  root = 'evidence/' + new Date().toISOString().replace(/[:.]/g, '-')
mkdirSync(root, { recursive: true })
for (const port of [3121, 4000, 4100, 4199])
  await new Promise((ok, bad) => {
    const s = createServer()
    s.once('error', () => bad(Error('Stop the existing server on ' + port + ' before this comparison.')))
    s.listen(port, '127.0.0.1', () => s.close(ok))
  })
function select(key) {
  if (spawnSync(process.execPath, ['tests/switch.mjs', key], { stdio: 'inherit' }).status)
    throw Error('Switch failed')
}
const url = 'http://127.0.0.1:3121',
  env = { ...process.env }
for (const k of ['COCKPIT_URL', 'LAB', 'GROQ_API_KEY', 'GROQ_MODEL', 'ROOM_URL']) delete env[k]
const app = spawn(process.execPath, ['server.mjs'], {
  stdio: 'inherit',
  env: { ...env, LAB: '1', PORT: '3121', DATA_DIR: resolve('data', 'proof-' + Date.now()) },
})
const cases = mode === 'demo' ? ['clean', 'map,camera'] : ['clean', ...Object.keys(variants)],
  summary = []
let current
const quit = () => {
  current?.kill()
  app.kill()
}
process.on('exit', quit)
process.on('SIGINT', () => {
  quit()
  process.exit(130)
})
try {
  let ready = false
  for (let i = 0; i < 75; i++) {
    if (app.exitCode !== null) throw Error('Server exited')
    await delay(400)
    const res = await fetch(url + '/api/ready')
      .then((r) => r.json())
      .catch(() => null)
    if (res?.ids?.length >= 2) {
      ready = true
      break
    }
  }
  if (!ready) throw Error('Simulator not ready')
  for (const name of cases) {
    select(name)
    const out = join(root, 'run-' + (summary.length + 1))
    current = spawn(process.execPath, ['tests/observe.mjs', out], {
      stdio: 'inherit',
      env: { ...env, ROOM_URL: url },
    })
    const [code] = await once(current, 'exit')
    current = null
    const file = join(out, 'observations.json')
    if (!existsSync(file)) throw Error('Browser did not return evidence. Check Playwright setup.')
    const data = JSON.parse(readFileSync(file, 'utf8'))
    const failures = data.rows.filter((r) => !r.ok).map((r) => r.label)
    const expect = {
      layout: 'Phone joins',
      map: 'Rendered marker',
      camera: 'frozen decoded',
      repeat: 'lost response',
      archive: 'Replay accounts',
      telemetry: 'Telemetry loss',
    }
    const labels = name === 'clean' ? [] : name.split(',').map((k) => expect[k])
    const complete = data.total === 17 && data.rows.at(-1)?.label.includes('uncaught')
    const matched =
      complete &&
      (name === 'clean'
        ? code === 0 && !failures.length
        : code === 1 &&
          labels.every((tag) => failures.some((f) => f.includes(tag))) &&
          failures.every((f) => labels.some((tag) => f.includes(tag))))
    summary.push({ setting: name, out, passed: data.passed, total: data.total, failures, matched })
    writeFileSync(join(root, 'matrix.json'), JSON.stringify(summary, null, 2))
    const table = summary
      .map(
        (r, i) =>
          '<tr><td>' +
          r.setting +
          '</td><td>' +
          r.passed +
          ' / ' +
          r.total +
          '</td><td>' +
          r.failures.join('<br>') +
          '</td><td><a href="run-' +
          (i + 1) +
          '/index.html">' +
          (r.matched ? 'As expected' : 'Inspect') +
          '</a></td></tr>',
      )
      .join('')
    writeFileSync(
      join(root, 'index.html'),
      '<!doctype html><meta charset=utf-8><title>Relay · Fault review</title><style>body{font:17px system-ui;max-width:1050px;margin:5% auto;color:#102838}table{border-collapse:collapse;width:100%}td,th{padding:16px;text-align:left;border-bottom:1px solid #ccdadd}a{color:#00625b}</style><h1>Relay · Fault review</h1><p>The same observer ran in each case. Settings were matched to findings after each process exited.</p><table><tr><th>Setting</th><th>Passed</th><th>Observed failures</th><th>Evidence</th></tr>' +
        table +
        '</table>',
    )
    console.table(
      summary.map((r) => ({ setting: r.setting, passed: r.passed, total: r.total, match: r.matched })),
    )
    console.log('Evidence at ' + resolve(root, 'index.html'))
    if (!matched) process.exitCode = 1
    if (name === 'clean' && !matched)
      throw Error('Clean baseline failed. Inspect the evidence before comparing mutations.')
  }
} finally {
  select('clean')
  quit()
}
