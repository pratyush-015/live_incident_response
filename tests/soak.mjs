import { launch } from './browser.mjs'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdirSync, writeFileSync } from 'node:fs'
import a from 'node:assert/strict'
const url = process.env.ROOM_URL || 'http://127.0.0.1:3000'
const count = Number(process.env.USERS || 6),
  minutes = Number(process.env.MINUTES || 15)
a.ok(count >= 2 && count <= 16 && Number.isInteger(count) && minutes > 0)
const browser = await launch()
const pages = [],
  errors = [],
  rounds = []
const close = async (p) => {
  await p.locator('#settings').click()
  await p.locator('#closeIncident').click()
  await p.locator('#confirmEnd').click()
  await p.locator('#timeline').waitFor()
}
try {
  let invite
  for (let i = 0; i < count; i++) {
    const p = await browser.newPage({
      viewport: i % 2 ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    })
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(12000)
    await p.goto(i === 0 ? url : invite)
    await p.getByLabel('Your name').fill('Crew ' + (i + 1))
    await p.locator('#go').click()
    await p.locator('#linkState .Live').waitFor()
    pages.push(p)
    if (!i) {
      await p.locator('#invite').click()
      invite = await p.locator('#inviteUrl').inputValue()
      await p.getByRole('button', { name: 'Close', exact: true }).click()
    }
    await p.locator('button[data-page="feed"]').click()
  }
  const start = Date.now()
  while (Date.now() - start < minutes * 60000) {
    const i = rounds.length,
      p = pages[i % pages.length],
      text = 'Radio check [' + i + ']'
    await p.locator('#message').fill(text)
    const sent = Date.now()
    await p.locator('#send').click()
    const times = await Promise.all(
      pages.map(async (view) => {
        const message = view.locator('#thread article').filter({ hasText: text })
        await message.first().waitFor()
        a.equal(await message.count(), 1)
        return Date.now() - sent
      }),
    )
    const sizes = await Promise.all(pages.map((view) => view.locator('#thread > [data-entry]').count()))
    a.ok(Math.max(...sizes) <= 100)
    rounds.push({ i, times, visible: Math.max(...sizes) })
    console.log(i, Math.max(...times), 'ms to last viewer')
    await delay(Math.max(0, Math.min(10000 + sent - Date.now(), minutes * 60000 + start - Date.now())))
  }
  const all = rounds.flatMap((r) => r.times).sort((x, y) => x - y)
  const p95 = all[Math.ceil(all.length * 0.95) - 1]
  mkdirSync('evidence', { recursive: true })
  writeFileSync('evidence/soak.json', JSON.stringify({ count, minutes, p95, errors, rounds }, null, 2))
  console.log({ count, minutes, p95, rounds: rounds.length, errors })
  a.deepEqual(errors, [])
  a.ok(p95 < 5000, 'Over 5 s at p95')
} finally {
  if (pages[0]) await close(pages[0]).catch((e) => console.error(e.message))
  await browser.close()
}
