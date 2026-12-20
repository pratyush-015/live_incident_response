import { launch } from './browser.mjs'
import { once } from 'node:events'
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:net'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { variants } from '../mutations.mjs'

const url = 'http://127.0.0.1:3144'
export async function bench(page, runUI) {
  for (const port of [3144, 4000, 4100, 4199])
    await new Promise((ok, bad) => {
      const s = createServer()
      s.once('error', () => bad(Error('Stop your simulator on ' + port + ' first.')))
      s.listen(port, '127.0.0.1', () => s.close(ok))
    })
  const env = { ...process.env, ROOM_URL: url }
  for (const key of ['LAB', 'SHOW', 'COCKPIT_URL', 'GROQ_MODEL', 'GROQ_API_KEY']) delete env[key]
  const proc = spawn(process.execPath, ['server.mjs'], {
    env: { ...env, PORT: '3144', LAB: '1', DATA_DIR: 'data/bench-' + Date.now() },
    stdio: 'inherit',
  })
  let child
  const reset = (keys = []) => {
    if (spawnSync(process.execPath, ['tests/switch.mjs', ...keys], { stdio: 'inherit' }).status)
      throw Error('Failed to set lab switches.')
  }
  const stop = () => {
    child?.kill()
    proc.kill()
  }
  process.on('exit', stop)
  const onStop = () => {
    stop()
    reset()
    process.exit(130)
  }
  process.once('SIGINT', onStop)
  try {
    for (let i = 0; i < 80; i++) {
      if (proc.exitCode != null) throw Error('Lab failed to start')
      await delay(350)
      if (
        (
          await fetch(url + '/api/ready')
            .then((r) => r.json())
            .catch(() => null)
        )?.ids?.length >= 2
      )
        break
    }
    await page.setContent(readFileSync('tests/bench.html', 'utf8'))
    const task = runUI?.(page)
    while (!page.isClosed()) {
      const next = await page
        .waitForSelector('body[data-state=requested]', { timeout: 0 })
        .catch(() => null)
      if (!next) break
      const keys = await page.locator('input:checked').evaluateAll((nodes) => nodes.map((n) => n.value))
      if (!keys.every((k) => Object.hasOwn(variants, k))) throw Error('Invalid switch')
      reset(keys)
      await page.evaluate(() => (document.body.dataset.state = 'running'))
      const path = 'evidence/bench-' + Date.now()
      const failures = []
      child = spawn(process.execPath, ['tests/observe.mjs', path], {
        env,
        stdio: ['ignore', 'pipe', 'inherit'],
      })
      const done = once(child, 'exit')
      for await (const line of createInterface({ input: child.stdout })) {
        console.log(line)
        if (page.isClosed()) {
          child.kill()
          break
        }
        if (line.startsWith('FAIL ')) {
          const parts = line.match(
            /^FAIL (.+?)(?: (Rendered drone is|No new frames|Touch target|Battery never|The replay|Expected values|locator\.).*)$/,
          )
          failures.push({
            ok: false,
            label: parts?.[1] || 'Browser check',
            error: parts ? line.slice(6 + parts[1].length) : line.slice(5),
          })
          await page.evaluate((rows) => window.findings(rows), failures)
        }
        await page.evaluate((s) => window.updateTest(s), line)
      }
      await done
      reset()
      if (page.isClosed()) break
      const report = JSON.parse(readFileSync(path + '/observations.json', 'utf8'))
      await page.evaluate(([r, path]) => window.finish(r, path), [report, path + '/index.html'])
      if (runUI) {
        await task
        break
      }
    }
  } finally {
    stop()
    reset()
    process.off('exit', stop)
    process.off('SIGINT', onStop)
  }
}
if (process.argv[1]?.endsWith('bench.mjs')) {
  process.env.SHOW = '1'
  const browser = await launch()
  try {
    await bench(await browser.newPage({ viewport: { width: 1366, height: 768 } }))
  } finally {
    await browser.close()
  }
}
