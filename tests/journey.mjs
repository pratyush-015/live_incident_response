import { launch } from './browser.mjs'
import { strict as assert } from 'node:assert'
const base = process.argv[2] || 'http://127.0.0.1:3000'
const browser = await launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const phone = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
})
const errors = []
for (const p of [page, phone]) {
  p.setDefaultTimeout(22000)
  p.on('pageerror', (e) => errors.push(e.message))
}
async function enter(p, url, name) {
  await p.goto(url, { waitUntil: 'domcontentloaded' })
  await p.getByLabel('Your name').fill(name)
  await p.locator('#go').click()
  await p.locator('#linkState .Live').waitFor()
}
async function closeRoom() {
  await page.locator('#settings').click()
  await page.locator('#closeIncident').click()
  await page.locator('#confirmEnd').click()
  await page.locator('#timeline').waitFor()
}
let opened = false
try {
  await enter(page, base, 'Practice pilot')
  opened = true
  await page.locator('#invite').click()
  const invite = await page.locator('#inviteUrl').inputValue()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await enter(phone, invite, 'Practice crew')
  console.log('Both participants joined')
  await phone.locator('#locate').click()
  await phone.locator('#manual').click()
  await phone.locator('#map').click({ position: { x: 134, y: 218 } })
  await page.locator('[title^="Practice crew ·"]').waitFor()
  await page.locator('[data-tool="Area"]').click()
  for (const [x, y] of [
    [210, 235],
    [370, 235],
    [360, 340],
    [250, 340],
  ])
    await page.locator('#map').click({ position: { x, y } })
  await page.locator('#finish').click()
  await page.locator('#markName').fill('Warehouse perimeter')
  await page.getByRole('button', { name: 'Share on map' }).click()
  await phone.locator('button[data-page=feed]').click()
  await phone
    .locator('#thread')
    .getByText(/Warehouse perimeter/)
    .first()
    .waitFor()
  console.log('Field location and polygon propagated')
  await page.locator('button[data-page=air]').click()
  await page.locator('#aircraft').selectOption('drone-2')
  if ((await page.locator('#videoToggle').innerText()) === 'Resume')
    await page.locator('#videoToggle').click()
  await page.locator('#frames .Live').waitFor()
  await page.locator('#framePhoto').click()
  await page.locator('#send').click()
  const img = phone.locator('#thread img').first()
  await img.waitFor()
  assert.ok(
    await img.evaluate(async (x) => {
      await x.decode()
      return x.naturalWidth > 0
    }),
  )
  console.log('Second aircraft and shared frame decoded')
  await closeRoom()
  opened = false
  await phone.locator('#stopped').waitFor()
  await page.locator('#search').fill('Warehouse perimeter')
  await page
    .locator('#thread')
    .getByText(/Warehouse perimeter/)
    .first()
    .waitFor()
  assert.deepEqual(errors, [])
  console.log('Guest revoked and polygon in review')
} finally {
  if (opened && (await page.locator('#settings').isVisible())) await closeRoom().catch(() => {})
  await browser.close()
}
