import { launch } from './browser.mjs'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const seed = Number(process.env.SEED || 623),
  passes = Number(process.env.ROUNDS || 10)
assert.ok(Number.isInteger(passes) && passes >= 1 && passes <= 16)
assert.ok(Number.isInteger(seed) && seed > 0 && seed < 2147483647)
let random = seed
function choose(n) {
  random = (random * 16807) % 2147483647
  return random % n
}
const url = process.env.ROOM_URL || 'http://127.0.0.1:3000'
const browser = await launch()
const people = ['Ira', 'Bea', 'Kit', 'Vin']
const actions = [],
  pages = [],
  result = { seed, passes, people, actions, verdict: 'incomplete' }
const dir = 'evidence/explore-' + seed
mkdirSync(dir, { recursive: true })
const read = (p, key) => p.locator('#thread').getByText(key, { exact: true })
const feed = (p) => p.locator('button[data-page=feed]').click()
let invite,
  closed = false
async function close() {
  await pages[0].locator('#settings').click()
  await pages[0].locator('#closeIncident').click()
  await pages[0].locator('#confirmEnd').click()
  await pages[0].locator('#timeline').waitFor()
  closed = true
}
try {
  for (const [i, name] of people.entries()) {
    const p = await browser.newPage({
      viewport: i % 2 ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    })
    p.setDefaultTimeout(14000)
    await p.goto(invite || url)
    await p.getByLabel('Your name').fill(name)
    await p.locator('#go').click()
    await p.locator('#linkState .Live').waitFor()
    pages.push(p)
    if (!i) {
      await p.locator('#invite').click()
      invite = await p.locator('#inviteUrl').inputValue()
      await p.getByRole('button', { name: 'Close', exact: true }).click()
    }
    await feed(p)
  }
  await Promise.all(
    pages.map((p) =>
      p
        .locator('#thread')
        .getByText(/Vin joined/)
        .first()
        .waitFor(),
    ),
  )
  for (let turn = 1; turn <= passes; turn++) {
    const sender = choose(4),
      p = pages[sender],
      key = 'Field report [' + turn + ']'
    const others = people.map((_, i) => i).filter((i) => i !== sender)
    const mask = choose(7) + 1
    const targets = others.filter((_, i) => mask & (1 << i))
    const witness = others[choose(3)],
      action = ['reload', 'offline', 'steady'][choose(3)]
    const row = { key, sender, targets, witness, action }
    actions.push(row)
    const view = pages[witness]
    if (action === 'offline') await view.context().setOffline(true)
    if (mask !== 7) {
      await p.locator('#target').selectOption('selected')
      const inputs = p.locator('#recipients input')
      for (const who of others)
        await p
          .locator('#recipients label')
          .filter({ hasText: people[who] })
          .locator('input')
          .setChecked(targets.includes(who))
      assert.equal(await inputs.count(), 3)
    }
    await p.locator('#message').fill(key)
    await p.locator('#send').click()
    await read(p, key).first().waitFor()
    const fence = 'Checkpoint [' + turn + ']'
    await p.locator('#message').fill(fence)
    await p.locator('#send').click()
    await read(p, fence).first().waitFor()
    if (action === 'offline') await view.context().setOffline(false)
    if (action === 'reload') {
      await view.reload()
      await view.locator('#linkState .Live').waitFor()
      await feed(view)
    }
    await Promise.all(pages.map((q) => read(q, fence).first().waitFor()))
    row.counts = await Promise.all(pages.map((q) => read(q, key).count()))
    assert.deepEqual(
      row.counts,
      people.map((_, i) => Number(i === sender || targets.includes(i))),
      key + ' audience mismatch',
    )
    console.log(turn, action, row.counts)
  }
  await close()
  await pages[0].locator('#search').fill('Field report')
  for (const row of actions) assert.equal(await read(pages[0], row.key).count(), 1)
  result.verdict = 'pass'
} catch (err) {
  result.verdict = 'fail'
  result.error = err.message.split('Call log:')[0].slice(0, 300)
  for (const [i, p] of pages.entries())
    await p
      .screenshot({ path: dir + '/view-' + i + '.png', mask: [p.locator('#inviteUrl')] })
      .catch(() => {})
  throw err
} finally {
  writeFileSync(dir + '/sequence.json', JSON.stringify(result, null, 2))
  for (const p of pages)
    await p
      .context()
      .setOffline(false)
      .catch(() => {})
  if (!closed && pages[0]) await close().catch(() => {})
  await browser.close()
}
