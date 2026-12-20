import { test } from 'node:test'
import a from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { stateOf, fieldState, videoState, flatten, blank, project } from '../public/model.js'
import { intent, canSee, point } from '../domain.mjs'
const dir = (process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'relay-unit-')))
const log = await import('../ledger.mjs')
const aircraft = ['drone-1', 'drone-2']
const sample = { title: 'Depot', name: 'A', team: 'Drone ops', point: [18, 73], ids: aircraft.slice(0, 1) }
test('All five freshness states and boundary precedence', () => {
  const t = 50000
  for (const [age, expected] of [
    [-2100, 'Stale'],
    [0, 'Live'],
    [2999, 'Live'],
    [3000, 'Delayed'],
    [7999, 'Delayed'],
    [8000, 'Stale'],
  ])
    a.equal(stateOf(t, t + age), expected)
  a.equal(videoState(t, t, false, true), 'Unavailable')
  a.equal(videoState(t, t, true, false), 'Disconnected')
  const p = { connected: true, data: { battery: { at: t } } }
  a.equal(fieldState(p, 'wind', t), 'Unavailable')
  a.equal(fieldState(p, 'battery', t, false), 'Disconnected')
  a.equal(fieldState({ ...p, removed: true }, 'battery', t), 'Unavailable')
  a.deepEqual(flatten({ motor: { temp: [34, 37] }, error: null }), [
    ['motor.temp.0', 34],
    ['motor.temp.1', 37],
    ['error', null],
  ])
})
test('Old coordinates and degenerate shapes are rejected', () => {
  const s = { owner: 'a', people: { a: { sample: 99 } }, marks: {}, messages: {} }
  a.throws(() => point([100, 18]))
  a.throws(() => intent(s, 'a', { kind: 'position', point: [18, 73], sample: 98 }, 101))
  a.throws(() =>
    intent(
      s,
      'a',
      {
        kind: 'mark',
        label: 'C',
        shape: 'Area',
        points: [
          [1, 2],
          [1, 2],
          [1, 4],
        ],
      },
      101,
    ),
  )
})
test('Context survives revision, targeting and a late arrival', () => {
  const s = blank()
  for (const [i, team] of ['Drone ops', 'Fire service', 'Site'].entries())
    project(s, { n: i + 1, kind: 'join', by: 'p' + i, team })
  s.owner = 'p0'
  const mark = { kind: 'mark', label: 'C', shape: 'Point', points: [[18, 72]] }
  project(s, { ...intent(s, 'p1', mark, 100), by: 'p1', n: 4 })
  const privateMsg = intent(s, 'p1', { kind: 'message', target: 'pilots', text: 'Check', ref: 4 }, 105)
  a.deepEqual(privateMsg.to, ['p0'])
  a.ok(canSee(privateMsg, 'p0') && !canSee(privateMsg, 'p2'))
  a.throws(() => intent(s, 'p2', { ...mark, ref: 4 }, 110))
  project(s, { ...intent(s, 'p0', { ...mark, ref: 4, points: [[19, 73]] }, 110), n: 5, by: 'p0' })
  a.deepEqual(privateMsg.place.points, [[18, 72]])
  a.equal(s.marks[4], undefined)
  a.throws(() => intent(s, 'p1', { kind: 'message', target: 'all', ref: 4, text: 'Here' }, 115))
})
test('64 seeded delivery schedules keep one report and the correct acknowledgement', () => {
  let seed = 127
  const take = () => 1 + ((seed = (seed * 16807) % 2147483647) % 3)
  const events = [
    { kind: 'join', by: 'B' },
    { kind: 'message', by: 'A' },
    { kind: 'ack', ref: 2, by: 'B' },
    { kind: 'close', by: 'A' },
  ].map((e, i) => ({ ...e, n: i + 1, at: i + 10 }))
  for (let i = 0; i < 64; i++) {
    const s = blank()
    for (let start = 0; start < events.length;) {
      const batch = events.slice(start, start + take())
      for (let j = take(); j > 0; j--) batch.reduce(project, s)
      start += batch.length
    }
    a.equal(s.feed.filter((e) => e.kind === 'message').length, 1)
    a.equal(s.acks[2].B, 12)
    a.equal(s.end, 13)
  }
})
test('Separate credentials, duplicate operations and persistent closed record', async () => {
  const o = log.create(sample, aircraft),
    other = log.create(sample, aircraft)
  const member = { invite: o.invite, token: 'b'.repeat(48), name: 'B', team: 'Police' }
  const g = log.join(o.id, member)
  a.deepEqual(g, log.join(o.id, member))
  a.throws(() => log.auth(other.id, g.token))
  a.throws(() => log.join(other.id, member))
  a.throws(() => log.review(o.id, o.review, 0))
  const actor = log.auth(o.id, o.token)
  const body = { kind: 'message', text: 'Report', op: '1', target: 'all' }
  a.equal(log.act(actor, body).n, log.act(actor, body).n)
  log.act(actor, { kind: 'close', op: '2' })
  a.throws(() => log.auth(o.id, g.token))
  a.throws(() => log.review(o.id, o.invite, 0))
  const restored = await import('../ledger.mjs?after-restart')
  a.deepEqual(
    restored.review(o.id, o.review, 0).events.map((e) => e.kind),
    ['open', 'join', 'join', 'message', 'close'],
  )
  a.ok(restored.auth(other.id, other.token))
  const db = new DatabaseSync(join(dir, 'relay.sqlite'))
  a.throws(() => db.prepare("update log set kind='other' where room=?").run(o.id), /Immutable/)
  a.throws(() => db.prepare('delete from log where room=?').run(o.id), /Immutable/)
  a.throws(() => db.prepare("insert into log values(?,100,'late','{}',null)").run(o.id), /Closed/)
  db.close()
})
