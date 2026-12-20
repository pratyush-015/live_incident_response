import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { randomBytes, createHash } from 'node:crypto'
import { project, blank } from './public/model.js'
import { intent, canSee, clean, point, check } from './domain.mjs'
const random = (n = 24) => randomBytes(n).toString('base64url')
const hash = (s) => createHash('sha256').update(s).digest('hex')
const member = (b) => ({ name: clean(b.name, 36), team: clean(b.team, 36) })
const dir = process.env.DATA_DIR || 'data'
mkdirSync(dir, { recursive: true })
const db = new DatabaseSync(dir + '/relay.sqlite')
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY, invite TEXT, review TEXT);
CREATE TABLE IF NOT EXISTS sessions(room TEXT, hash TEXT, who TEXT, PRIMARY KEY(room,hash));
CREATE TABLE IF NOT EXISTS log(room TEXT,n INTEGER,kind TEXT,data TEXT,op TEXT,PRIMARY KEY(room,n),UNIQUE(room,op));
CREATE INDEX IF NOT EXISTS kinds ON log(room,kind,n);
CREATE TRIGGER IF NOT EXISTS immutable BEFORE UPDATE ON log BEGIN SELECT RAISE(ABORT,'Immutable'); END;
CREATE TRIGGER IF NOT EXISTS permanent BEFORE DELETE ON log BEGIN SELECT RAISE(ABORT,'Immutable'); END;
CREATE TRIGGER IF NOT EXISTS sealed BEFORE INSERT ON log WHEN EXISTS(SELECT 1 FROM log WHERE room=NEW.room AND kind='close') BEGIN SELECT RAISE(ABORT,'Closed'); END;`)
const insert = db.prepare('INSERT INTO log VALUES(?,?,?,?,?)'),
  find = db.prepare('SELECT * FROM rooms WHERE id=?'),
  session = db.prepare('SELECT who FROM sessions WHERE room=? AND hash=?'),
  latest = db.prepare('SELECT MAX(n) AS n FROM log WHERE room=?'),
  existing = db.prepare('SELECT n FROM log WHERE room=? AND op=?'),
  tail = db.prepare('SELECT data FROM log WHERE room=? AND n>? ORDER BY n LIMIT 160')
const rooms = new Map()
function transaction(fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    fn()
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}
function room(id, data = [], seq = 0) {
  const s = data.reduce(project, blank())
  s.seq = seq
  return { id, s, data, pings: new Map(), captured: 0, at: data.at(-1)?.at || 0 }
}
function append(r, by, fields, op = null) {
  const e = { ...fields, by, n: r.s.seq + 1, at: Math.max(r.at, Date.now()) }
  insert.run(r.id, e.n, e.kind, JSON.stringify(e), op)
  r.at = e.at
  if (e.kind === 'flight') r.s.seq = e.n
  else {
    project(r.s, e)
    r.data.push(e)
  }
  return e
}
function add(r, uid, token, profile) {
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(r.id, hash(token), uid)
  append(r, uid, { kind: 'join', ...profile })
  r.pings.set(uid, Date.now())
}
export function auth(id, token) {
  const uid = session.get(id, hash(token))?.who
  check(uid, 'Access required.', 403)
  const r = rooms.get(id)
  check(r && r.s.people[uid] && !r.s.people[uid].left, 'Access ended.', 410)
  return { r, uid }
}
export function create(b, ids) {
  const r = room(random(12)),
    invite = random(),
    review = random(),
    uid = random(9),
    token = random()
  const profile = member(b),
    title = clean(b.title),
    center = point(b.point)
  check(
    Array.isArray(b.ids) && b.ids.length && b.ids.length <= 12 && b.ids.every((id) => ids.includes(id)),
    'Select available aircraft.',
  )
  transaction(() => {
    db.prepare('INSERT INTO rooms VALUES(?,?,?)').run(r.id, hash(invite), hash(review))
    append(r, uid, { kind: 'open', title, point: center, ids: [...new Set(b.ids)] })
    add(r, uid, token, profile)
  })
  rooms.set(r.id, r)
  return { id: r.id, uid, token, invite, review }
}
export function join(id, b) {
  const r = rooms.get(id)
  check(find.get(id)?.invite === hash(clean(b.invite)), 'Invitation unavailable.', 403)
  check(r, 'Incident has ended.', 410)
  const token = clean(b.token, 64)
  check(/^[0-9a-f]{48}$/.test(token))
  let uid = session.get(id, hash(token))?.who
  if (!uid) {
    check(Object.keys(r.s.people).length < 100, 'Room full.', 409)
    uid = random(9)
    transaction(() => add(r, uid, token, member(b)))
  }
  check(!r.s.people[uid].left, 'Access ended.', 410)
  return { id, uid, token }
}
export function act({ r, uid }, b) {
  const op = uid + '.' + clean(b.op, 100)
  const known = existing.get(r.id, op)
  if (known) return known
  const fields = intent(r.s, uid, b, Date.now())
  if (!fields) return { ok: true }
  const e = append(r, uid, fields, op)
  if (e.kind === 'close') rooms.delete(r.id)
  if (e.kind === 'leave') r.pings.delete(uid)
  return { n: e.n }
}
export function sync({ r, uid }, after, bridge) {
  if (!r.s.people[uid].connected) append(r, uid, { kind: 'online' })
  r.pings.set(uid, Date.now())
  const list = r.data
  let lo = 0,
    hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (list[mid].n <= after) lo = mid + 1
    else hi = mid
  }
  let size = 0,
    events = [],
    cursor = after
  for (; lo < list.length && size < 390000 && events.length < 180; lo++) {
    const e = list[lo]
    cursor = e.n
    if (canSee(e, uid)) {
      events.push(e)
      size += 1000 + (e.photo?.length || 0)
    }
  }
  const more = lo < list.length
  return {
    events,
    cursor: more ? cursor : r.s.seq,
    more,
    now: Date.now(),
    pings: Object.fromEntries(r.pings),
    ...bridge.view(r.s.ids),
  }
}
export function review(id, key, after) {
  check(find.get(id)?.review === hash(key) && !rooms.has(id), 'Review unavailable.', 403)
  const events = tail.all(id, after).map((row) => JSON.parse(row.data))
  const cursor = events.at(-1)?.n || after
  return { events, cursor, more: cursor < latest.get(id).n }
}
export function record(text, drone = null, kind = 'sim', detail = null) {
  for (const r of rooms.values())
    if (!drone || r.s.ids.includes(drone)) {
      if (detail?.faults) {
        const faults = detail.faults.filter((f) => !f.deviceId || r.s.ids.includes(f.deviceId))
        append(r, 'system', {
          kind,
          drone,
          text: 'Simulator faults · ' + (faults.map((f) => f.kind).join(', ') || 'clear'),
          detail: { faults },
        })
      } else append(r, 'system', { kind, drone, text, detail })
    }
}
export function pulse(bridge) {
  const now = Date.now()
  for (const r of rooms.values()) {
    for (const [id, t] of r.pings)
      if (now - t >= 15000 && r.s.people[id].connected) append(r, id, { kind: 'offline' })
    const viewed = [...r.pings.values()].some((t) => now - t < 60000)
    if (now - r.captured >= (viewed ? 2000 : 30000)) {
      append(r, 'system', { kind: 'flight', ...bridge.view(r.s.ids) })
      r.captured = now
    }
  }
}
for (const { id } of db
  .prepare(
    "SELECT id FROM rooms WHERE NOT EXISTS (SELECT 1 FROM log WHERE log.room=rooms.id AND kind='close')",
  )
  .all()) {
  const data = db
    .prepare("SELECT data FROM log WHERE room=? AND kind!='flight' ORDER BY n")
    .all(id)
    .map((o) => JSON.parse(o.data))
  const r = room(id, data, latest.get(id).n)
  for (const p of Object.values(r.s.people)) if (p.connected) append(r, p.id, { kind: 'offline' })
  rooms.set(id, r)
}
