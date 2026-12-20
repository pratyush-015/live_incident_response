import { launch } from './browser.mjs'
import AxeBuilder from '@axe-core/playwright'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
const base = process.env.ROOM_URL || 'http://127.0.0.1:3000'
const ctrl = (process.env.COCKPIT_URL || 'http://127.0.0.1:4000') + '/api/control/'
const out = process.argv[2] || 'evidence/single'
mkdirSync(out, { recursive: true })
const browser = await launch(),
  contexts = [],
  rows = [],
  notes = [],
  started = Date.now()
async function windowFor(mobile = false) {
  const ctx = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
    deviceScaleFactor: 1,
  })
  contexts.push(ctx)
  await ctx.tracing.start({ screenshots: true, snapshots: true, sources: false })
  const p = await ctx.newPage()
  p.setDefaultTimeout(6000)
  p.on('pageerror', (e) => notes.push(e.message))
  return p
}
const page = await windowFor(),
  phone = await windowFor(true),
  third = await windowFor()
const msg = (p, text) => p.locator('#thread article').filter({ hasText: text })
const click = (p, id) => p.locator('#' + id).click()
const view = (p, key) => p.locator('button[data-page="' + key + '"]').click()
const wait = async (fn, description, ms = 8000) => {
  const until = Date.now() + ms
  while (Date.now() < until) {
    const ok = await fn()
    if (ok) return ok
    await delay(140)
  }
  throw Error(description)
}
async function sim(path, body, method = 'POST') {
  const r = await fetch(ctrl + path, {
    method,
    body: body ? JSON.stringify(body) : undefined,
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(8500),
  })
  assert.ok(r.ok, 'Control API failed at ' + path)
  return r.json()
}
async function check(label, p, fn) {
  const row = { label, at: new Date().toISOString(), ok: false }
  rows.push(row)
  try {
    row.observed = await fn()
    row.ok = true
  } catch (e) {
    row.error = e.message.split('Call log:')[0].slice(0, 600)
  }
  row.shot = 'step-' + rows.length + '.png'
  await p.screenshot({ path: join(out, row.shot), mask: [p.locator('#inviteUrl')] }).catch(() => {
    delete row.shot
  })
  console.log(row.ok ? 'PASS' : 'FAIL', label, row.error || JSON.stringify(row.observed || ''))
}
const ready = (p) => p.locator('#linkState .Live').waitFor({ timeout: 15000 })
async function enter(p, url, name, team) {
  const t = Date.now()
  await p.goto(url, { waitUntil: 'domcontentloaded' })
  await p.getByLabel('Your name').fill(name)
  await p.locator('[name=team]').selectOption({ label: team })
  await p
    .locator('#go')
    .dblclick({ timeout: 4500 })
    .catch(() => {})
  await ready(p)
  return Date.now() - t
}
async function send(p, text) {
  await p.locator('#message').fill(text)
  await click(p, 'send')
}
const access = (p) =>
  p.evaluate(() => JSON.parse(sessionStorage.getItem('relay:' + location.hash.split('/')[1])))
const live = async (p) => {
  await p.locator('#frames .Live').waitFor({ timeout: 13000 })
  await wait(
    () => p.locator('video').evaluate((v) => v.readyState >= 2 && v.videoWidth > 0 && !v.paused),
    'No decoded video',
  )
}
const frame = (p) =>
  p.locator('video').evaluate((v) => {
    const c = document.createElement('canvas')
    c.width = 12
    c.height = 8
    const ctx = c.getContext('2d')
    ctx.drawImage(v, 0, 0, 12, 8)
    const pixels = Array.from(ctx.getImageData(0, 0, 12, 8).data).filter((_, i) => i % 4 !== 3)
    return { pixels, seconds: v.currentTime, width: v.videoWidth }
  })
async function pose() {
  const truth = (await sim('state', null, 'GET')).drones['drone-1']
  const { drone, site, scale } = await page.evaluate(() => {
    const center = (prefix) => {
      const m = [...document.querySelectorAll('.leaflet-marker-icon')].find((x) =>
        x.title.startsWith(prefix),
      )
      const b = m.querySelector('.dot').getBoundingClientRect()
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    }
    const bar = document.querySelector('.leaflet-control-scale-line')
    return {
      drone: center('Drone 1 ·'),
      site: center('Incident'),
      scale:
        (parseFloat(bar.innerText) * (bar.innerText.includes('km') ? 1000 : 1)) /
        bar.getBoundingClientRect().width,
    }
  })
  const east = (truth.longitude - 73.6965) * 111195 * Math.cos((truth.latitude * Math.PI) / 180),
    north = (truth.latitude - 18.5607) * 111195
  const dx = (drone.x - site.x) * scale,
    dy = (site.y - drone.y) * scale,
    error = Math.hypot(dx - east, dy - north)
  assert.ok(
    error < 15,
    'Rendered drone is ' + error.toFixed(1) + ' m from independent position, tolerance 15 m',
  )
  return { errorM: +error.toFixed(2), expected: [east, north], observed: [dx, dy] }
}
function result() {
  const report = {
    started,
    finished: Date.now(),
    passed: rows.filter((r) => r.ok).length,
    total: rows.length,
    rows,
    notes,
  }
  writeFileSync(join(out, 'observations.json'), JSON.stringify(report, null, 2))
  const esc = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const html = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><title>Relay evidence</title><style>body{margin:36px auto;max-width:1040px;padding:0 18px;color:#112636;font:16px/1.55 system-ui}article{padding:16px;margin-top:12px;background:#f1f6f7;border-left:5px solid #007764}article.fail{background:#fff1f1;border-color:#c43f33}img{width:100%;max-height:70vh;object-fit:contain}pre{white-space:pre-wrap;overflow-wrap:anywhere}h2{font-size:17px;margin:0}</style><h1>Relay · ${report.passed}/${rows.length} checks passed</h1><p>${new Date(started).toISOString()} · Chromium · Synthetic data</p>${[
    ...rows,
  ]
    .sort((a, b) => Number(a.ok) - Number(b.ok))
    .map(
      (r) =>
        `<article class="${r.ok ? 'ok' : 'fail'}"><h2>${r.ok ? 'PASS' : 'FAIL'} · ${esc(r.label)}</h2><small>${r.at}</small><pre>${esc(r.error || JSON.stringify(r.observed ?? 'Verified', null, 2))}</pre>${r.shot ? `<details ${r.ok ? '' : 'open'}><summary>Screenshot</summary><img src="${r.shot}"></details>` : ''}</article>`,
    )
    .join('')}`
  writeFileSync(join(out, 'index.html'), html)
  if (rows.some((r) => !r.ok)) process.exitCode = 1
}
let invite, owner, guest, ackObserved
try {
  await sim('fault', null, 'DELETE')
  await sim('sim', { action: 'reset' })
  await sim('sim', { action: 'start' })
  await sim('video', { action: 'start', deviceId: 'drone-1' })
  await delay(1300)
  await check('L1 · Start a room and invite across devices', page, async () => {
    const ms = await enter(page, base, 'Pratyush', 'Drone ops')
    await click(page, 'invite')
    invite = await page.locator('#inviteUrl').inputValue()
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    assert.ok(invite.startsWith(base + '/#join/'))
    owner = await access(page)
    return { roomReadyMs: ms }
  })
  if (!invite || !owner) throw Error('Could not create room')
  await check('L1 / L3 · Phone joins once and key controls fit', phone, async () => {
    const ms = await enter(phone, invite, 'Asha', 'Fire service')
    guest = await access(phone)
    await view(phone, 'people')
    const name = phone.locator('#people strong').filter({ hasText: 'Asha' })
    await name.first().waitFor()
    assert.equal(await name.count(), 1)
    const metrics = await phone.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - innerWidth,
      controls: [...document.querySelectorAll('nav button')].map((b) => ({
        label: b.innerText,
        w: b.offsetWidth,
        h: b.offsetHeight,
        inside: b.getBoundingClientRect().right <= innerWidth + 1 && b.getBoundingClientRect().left >= -1,
      })),
    }))
    assert.ok(metrics.overflow <= 1, 'Phone scrolls horizontally by ' + metrics.overflow + ' pixels')
    assert.ok(
      metrics.controls.every((c) => c.inside),
      'Navigation clipped by phone viewport',
    )
    assert.ok(
      metrics.controls.every((c) => c.h >= 40 && c.w >= 40),
      'Touch target below 40px, minimum height was ' + Math.min(...metrics.controls.map((c) => c.h)) + 'px',
    )
    assert.ok(ms < 12000, 'Join took ' + ms + ' ms')
    return { joinMs: ms, ...metrics }
  })
  if (!guest) throw Error('Phone did not join')
  await enter(third, invite, 'Ravi', 'Medical')
  await check('L2 · Rendered marker versus independent simulator position', page, async () => {
    await page.locator('[title="Drone 1 · Live"]').waitFor()
    return pose()
  })
  await check('L2 · Frame progress and different aircraft imagery', page, async () => {
    await live(page)
    const a = await frame(page)
    await delay(540)
    const b = await frame(page)
    assert.ok(a.seconds !== b.seconds && b.width > 0, 'Video did not advance')
    await view(page, 'air')
    await page.locator('#aircraft').selectOption('drone-2')
    await live(page)
    const c = await frame(page),
      delta = c.pixels.reduce((n, v, i) => n + Math.abs(v - b.pixels[i]), 0) / c.pixels.length
    assert.ok(delta > 4, 'Drone switch has no meaningful colour change')
    return { width: b.width, progressSeconds: b.seconds - a.seconds, meanChannelChange: delta }
  })
  await check('L2 · Nested telemetry and battery match the device', page, async () => {
    await view(page, 'air')
    await page.locator('#aircraft').selectOption('drone-2')
    await page
      .locator('#telemetry')
      .getByText(process.env.COCKPIT_URL ? 'temperature' : 'cell health.cycles')
      .first()
      .waitFor()
    const text = await page.locator('#telemetry [data-battery]').innerText(),
      truth = (await sim('state', null, 'GET')).drones['drone-2'].battery
    assert.ok(Math.abs(parseFloat(text) - truth) < 1, 'Battery differs from control API')
    return { expected: truth, observed: text }
  })
  await view(page, 'air')
  await page.locator('#aircraft').selectOption('drone-1')
  await view(page, 'feed')
  await check('L3 · A shared mark reaches another browser with context', phone, async () => {
    await page.locator('[data-tool=Point]').click()
    await page.locator('#map').click({ position: { x: 200, y: 224 } })
    await page.locator('#markName').fill('Tank 3')
    const t = Date.now()
    await page.getByRole('button', { name: 'Share on map' }).click()
    await view(phone, 'feed')
    const card = msg(phone, 'Tank 3')
    await card.first().waitFor()
    const arrival = Date.now() - t
    assert.equal(await card.count(), 1)
    await card.getByRole('button', { name: 'Discuss' }).click()
    await send(phone, 'Valve behind this tank')
    await msg(page, 'Valve behind this tank').first().waitFor()
    assert.ok((await msg(page, 'Valve behind this tank').first().innerText()).includes('Tank 3'))
    assert.ok(arrival < 5500, 'Remote arrival took ' + arrival + ' ms')
    return { arrivalMs: arrival }
  })
  await check('L3 · Targeted pilot request stays private', third, async () => {
    await view(phone, 'feed')
    await phone.locator('#target').selectOption('pilots')
    await send(phone, 'Check roof east')
    await msg(page, 'Check roof east').first().waitFor()
    await send(page, 'Public checkpoint')
    await msg(third, 'Public checkpoint').first().waitFor()
    assert.equal(await msg(third, 'Check roof east').count(), 0)
    const bystander = await access(third)
    const raw = await third.request.get(base + '/api/' + owner.id + '/sync', {
      headers: { authorization: 'Bearer ' + bystander.token },
    })
    assert.ok(
      raw.ok() && !(await raw.text()).includes('Check roof east'),
      'Private content reached another participant',
    )
    return 'Pilot saw request. Medical saw only the public checkpoint.'
  })
  await check('L3 · A lost response cannot duplicate a report', page, async () => {
    await view(phone, 'feed')
    let dropped = false
    await phone.route('**/action', async (route) => {
      const b = route.request().postDataJSON()
      if (!dropped && b.text === 'West gate check') {
        const r = await route.fetch()
        dropped = r.ok()
        return route.abort('failed')
      }
      return route.continue()
    })
    await send(phone, 'West gate check')
    await msg(page, 'West gate check').first().waitFor()
    await wait(
      async () => dropped && !(await phone.locator('#queue').innerText()).includes('pending'),
      'Retry did not drain',
      12000,
    )
    await phone.unroute('**/action')
    await delay(1150)
    const count = await msg(page, 'West gate check').count()
    assert.equal(count, 1, 'Expected one report, observed ' + count)
    return { responseDropped: dropped, count }
  })
  await check('L3 · Offline queue, urgent delivery and explicit acknowledgement', phone, async () => {
    await phone.context().setOffline(true)
    try {
      await phone.locator('#linkState .Disconnected').waitFor()
      await send(phone, 'Inside entrance')
      assert.ok((await phone.locator('#queue').innerText()).includes('pending'))
      await page.locator('#priority').check()
      await send(page, 'Pull back now')
      await msg(page, 'Pull back now').first().waitFor()
      assert.ok(!(await page.locator('#thread').innerText()).includes('Inside entrance'))
      assert.equal(await phone.locator('#urgent').isVisible(), false)
      await phone.screenshot({ path: join(out, 'offline.png') })
    } finally {
      await phone.context().setOffline(false)
    }
    await phone.locator('#urgent').getByText('Acknowledge', { exact: true }).click({ timeout: 13000 })
    await msg(page, 'Inside entrance').first().waitFor()
    await wait(
      async () => (await msg(page, 'Pull back now').first().innerText()).includes('Acknowledged 1/2'),
      'Missing explicit acknowledgement',
    )
    ackObserved = true
    return { queued: true, acknowledgedBy: 'Asha', waitingFor: 'Ravi' }
  })
  await check('L2 / L3 · Telemetry loss becomes delayed, then stale', page, async () => {
    await view(page, 'air')
    await live(page)
    await sim('fault', { kind: 'socket-drop', value: 100, seconds: 21 })
    await sim('fault', { kind: 'video-freeze', deviceId: 'drone-1', seconds: 21 })
    const value = page.locator('#telemetry .battery [data-battery]'),
      prior = await value.innerText(),
      states = []
    const sample = async () => {
      const label = await page.locator('#telemetry .battery .badge').first().textContent()
      if (states.at(-1) !== label) states.push(label)
      return label === 'Stale'
    }
    await wait(sample, 'Battery never became stale after a complete drop', 11000)
    assert.ok(states.includes('Delayed'), 'Missing delayed state')
    assert.equal(await value.innerText(), prior)
    return { states, retained: prior }
  })
  await check('L2 · A frozen decoded frame stops looking live', page, async () => {
    await delay(1600)
    const a = await frame(page)
    await delay(550)
    const b = await frame(page)
    const observed = await page.locator('#frames').innerText()
    assert.ok(Math.abs(b.seconds - a.seconds) < 0.05, 'Fixture video still moving')
    assert.ok(['Stale', 'Disconnected'].includes(observed), 'No new frames but camera says ' + observed)
    return { clockA: a.seconds, clockB: b.seconds, observed }
  })
  await sim('fault', null, 'DELETE')
  await check('L2 / L3 · Clear faults and automatically rejoin Cockpit', page, async () => {
    await live(page)
    const field = page.locator('#telemetry .battery .badge').first()
    await wait(async () => (await field.innerText()) === 'Live', 'Telemetry did not recover')
    await sim('fault', { kind: 'socket-refuse', seconds: 5 })
    await wait(async () => (await field.innerText()) === 'Disconnected', 'Source loss not shown', 4500)
    await wait(async () => (await field.innerText()) === 'Live', 'Source did not recover', 18000)
    await live(page)
    return 'Samples and frames recovered independently.'
  })
  await check('L3 · Controls are named, reachable and unobstructed', phone, async () => {
    await view(phone, 'feed')
    const result = await new AxeBuilder({ page: phone })
      .include('#composer')
      .withRules(['button-name', 'label', 'select-name', 'aria-valid-attr-value'])
      .analyze()
    assert.equal(result.violations.length, 0, result.violations.map((v) => v.id).join(', '))
    await phone.locator('#message').focus()
    await phone.keyboard.press('Tab')
    const focused = await phone.evaluate(() => document.activeElement.id)
    assert.ok(['photo', 'send'].includes(focused), 'Unexpected keyboard focus: ' + focused)
    const exposed = await phone.locator('#send').evaluate((b) => {
      const a = b.getBoundingClientRect()
      return b.contains(document.elementFromPoint(a.x + a.width / 2, a.y + a.height / 2))
    })
    assert.ok(exposed, 'Send button obstructed')
    return { focused, hitTest: exposed, axePasses: result.passes.map((x) => x.id) }
  })
  await check('L3 · Owner boundary, anonymous denial and reload', phone, async () => {
    const forbidden = await phone.request.post(base + '/api/' + owner.id + '/action', {
      headers: { authorization: 'Bearer ' + guest.token },
      data: { kind: 'close', op: 'check' },
    })
    const denied = await page.request.get(base + '/api/' + owner.id + '/sync')
    assert.equal(forbidden.status(), 403)
    assert.equal(denied.status(), 403)
    await phone.reload({ waitUntil: 'domcontentloaded' })
    await ready(phone)
    await view(phone, 'feed')
    await msg(phone, 'Pull back now').first().waitFor()
    return { close: 403, anonymousRead: 403, reload: true }
  })
  await check('L3 · Closure revokes guest, write and invite', third, async () => {
    await click(page, 'settings')
    await click(page, 'closeIncident')
    await click(page, 'confirmEnd')
    await page.waitForURL(/#review\//, { waitUntil: 'domcontentloaded', timeout: 13000 })
    await page.locator('#timeline').waitFor()
    await third.locator('#stopped').waitFor({ timeout: 14000 })
    const denied = await phone.request.get(base + '/api/' + owner.id + '/sync', {
      headers: { authorization: 'Bearer ' + guest.token },
    })
    assert.equal(denied.status(), 410)
    const write = await page.request.post(base + '/api/' + owner.id + '/action', {
      headers: { authorization: 'Bearer ' + owner.token },
      data: { op: 'late', kind: 'message', target: 'all', text: 'late' },
    })
    assert.equal(write.status(), 410)
    const expired = await third.request.post(base + '/api/' + owner.id + '/join', {
      data: { name: 'Sam', team: 'Site', invite: owner.invite, token: 'a'.repeat(48) },
    })
    assert.equal(expired.status(), 410)
    return { live: 410, write: 410, invite: 410 }
  })
  await check('L3 · Replay accounts for the order, acknowledgement and actor', page, async () => {
    assert.ok(ackObserved, 'Missing original acknowledgement')
    await page.locator('#search').fill('acknowledged')
    await wait(
      async () => (await page.locator('#thread').innerText()).includes('Asha acknowledged'),
      'The replay is missing Asha’s acknowledgement.',
      3000,
    )
    const all = []
    let after = 0
    do {
      const response = await page.request.get(base + '/api/' + owner.id + '/review?after=' + after, {
        headers: { authorization: 'Bearer ' + owner.review },
      })
      assert.ok(response.ok())
      const part = await response.json()
      all.push(...part.events)
      after = part.cursor
      if (!part.more) break
    } while (true)
    assert.ok(
      all.every((e, i) => e.n === i + 1 && (!i || e.at >= all[i - 1].at)),
      'Record out of order',
    )
    const order = all.find((e) => e.text === 'Pull back now'),
      ack = all.find((e) => e.kind === 'ack' && e.ref === order.n)
    assert.ok(ack && ack.by === guest.uid && order.n < ack.n && ack.n < all.at(-1).n)
    assert.equal(all.at(-1).kind, 'close')
    assert.equal(all.filter((e) => e.text === 'West gate check').length, 1)
    assert.ok(all.some((e) => e.kind === 'flight') && all.some((e) => e.kind === 'sim'))
    assert.equal(await page.locator('#composer').isVisible(), false)
    return { events: all.length, order: order.n, acknowledged: ack.n, end: all.at(-1).n }
  })
  await check('L1 · No uncaught browser exceptions', page, () => assert.deepEqual(notes, []))
} catch (e) {
  rows.push({
    label: 'Infrastructure or blocked dependency',
    ok: false,
    at: new Date().toISOString(),
    error: e.message.split('Call log:')[0].slice(0, 380),
  })
} finally {
  await sim('fault', null, 'DELETE').catch(() => {})
  for (const [i, ctx] of contexts.entries())
    await ctx.tracing.stop({ path: join(out, 'browser-' + i + '.zip') }).catch(() => {})
  await browser.close()
  result()
}
