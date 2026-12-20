import { check, intent, point, clean, canSee } from '../domain.mjs'
import { project, blank } from '../public/model.js'
import frames from './flight.json'
const assets = ASSETS,
  clips = CLIPS,
  ids = Object.keys(clips)
const hex = (b) => Array.from(new Uint8Array(b), (v) => v.toString(16).padStart(2, '0')).join('')
const random = (n = 24) => hex(crypto.getRandomValues(new Uint8Array(n)))
const digest = async (str) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)))
const profile = (b) => ({ name: clean(b.name, 36), team: clean(b.team, 36) })
const json = (x, status = 200) =>
  Response.json(x, {
    status,
    headers: { 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer' },
  })
const types = { js: 'application/javascript', svg: 'image/svg+xml', html: 'text/html', css: 'text/css' }
function aircraft(s, now) {
  const second = Math.floor((now - s.start) / 1000)
  const frame = frames[second % frames.length]
  const at = s.start + second * 1000
  return {
    source: true,
    planes: Object.fromEntries(
      s.ids.map((id) => {
        const data = Object.fromEntries(Object.entries(frame[id]).map(([k, value]) => [k, { at, value }]))
        return [
          id,
          {
            id,
            name: id.replace('drone-', 'Drone '),
            stream: 'sample',
            enabled: true,
            connected: true,
            frozen: false,
            data,
          },
        ]
      }),
    ),
  }
}
async function handle(req, env) {
  const url = new URL(req.url),
    path = url.pathname
  if (!path.startsWith('/api/')) {
    const key = path === '/' ? '/index.html' : path
    if (!Object.hasOwn(assets, key)) return new Response('Not found', { status: 404 })
    return new Response(assets[key], {
      headers: {
        'content-type': types[key.split('.').pop()] + '; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'content-security-policy':
          "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://tile.openstreetmap.org; media-src 'self' data: blob:",
      },
    })
  }
  if (path === '/api/ready') return json({ ids, groq: false, mode: 'replay' })
  const post = req.method === 'POST'
  check(post || req.method === 'GET', 'Unsupported method.', 405)
  if (post)
    check(
      req.headers.get('content-type')?.includes('application/json') &&
        req.headers.get('sec-fetch-site') !== 'cross-site',
      'Invalid origin.',
      403,
    )
  const raw = post ? await req.text() : '{}'
  check(raw.length <= 300000, 'Message too large.', 413)
  const b = JSON.parse(raw)
  const [, , id, route] = path.split('/')
  const db = env.DB,
    query = (sql, ...args) => db.prepare(sql).bind(...args)
  const now = Date.now()
  const after = Math.max(0, Math.floor(Number(url.searchParams.get('after')) || 0))
  const key = await digest((req.headers.get('authorization') || '').replace(/^Bearer /, ''))
  function row(room, e, op = null) {
    return query(
      'INSERT INTO entries(room,seq,kind,data,op) VALUES(?,?,?,?,?)',
      room,
      e.n,
      e.kind,
      JSON.stringify(e),
      op,
    )
  }
  function apply(doc, by, fields) {
    const s = doc.s
    const event = { ...fields, by, n: s.seq + 1, at: Math.max(doc.at, now) }
    doc.at = event.at
    const { photo, ...small } = event
    project(s, small)
    s.feed = []
    return event
  }
  if (path === '/api/create' && post) {
    const room = random(12),
      uid = random(9),
      token = random(),
      invite = random(),
      review = random()
    check(
      Array.isArray(b.ids) && b.ids.length && b.ids.length <= 4 && b.ids.every((i) => ids.includes(i)),
      'Select aircraft.',
    )
    const doc = {
      s: blank(),
      pings: { [uid]: now },
      at: now,
      flight: 0,
      users: { [await digest(token)]: uid },
      invite: await digest(invite),
      review: await digest(review),
    }
    const open = apply(doc, uid, {
      kind: 'open',
      title: clean(b.title),
      ids: [...new Set(b.ids)],
      point: point(b.point),
    })
    const join = apply(doc, uid, { kind: 'join', ...profile(b) })
    const sim = apply(doc, 'system', {
      kind: 'sim',
      text: 'FlytBase simulation · 70-second shared flight replay',
    })
    await db.batch([
      query('INSERT INTO rooms VALUES(?,?,?)', room, random(), JSON.stringify(doc)),
      row(room, open),
      row(room, join),
      row(room, sim),
    ])
    return json({ id: room, uid, token, invite, review })
  }
  for (let attempt = 0; attempt < 6; attempt++) {
    const found = await query('SELECT version,data FROM rooms WHERE id=?', id).first()
    check(found, 'Room unavailable.', 403)
    const doc = JSON.parse(found.data),
      s = doc.s
    const uid = doc.users[key]
    const updates = []
    let changed = false
    const add = (user, fields, op = null) => {
      const e = apply(doc, user, fields)
      updates.push({ e, op })
      changed = true
      return e
    }
    async function commit() {
      if (!changed) return true
      const tag = random()
      const value = JSON.stringify(doc)
      check(value.length < 850000, 'Room full. Close this incident and start another.', 409)
      const results = await db.batch([
        query('UPDATE rooms SET version=?,data=? WHERE id=? AND version=?', tag, value, id, found.version),
        ...updates.map(({ e, op }) =>
          query(
            'INSERT INTO entries(room,seq,kind,data,op) SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM rooms WHERE id=? AND version=?)',
            id,
            e.n,
            e.kind,
            JSON.stringify(e),
            op,
            id,
            tag,
          ),
        ),
      ])
      return results[0].meta.changes === 1
    }
    if (route === 'review' && !post) {
      check(s.end && key === doc.review, 'Review unavailable.', 403)
      const { results } = await query(
        'SELECT data FROM entries WHERE room=? AND seq>? ORDER BY seq LIMIT 80',
        id,
        after,
      ).all()
      const events = results.map((r) => JSON.parse(r.data)),
        cursor = events.at(-1)?.n || after
      return json({ events, cursor, more: cursor < s.seq })
    }
    if (route === 'join' && post) {
      check(doc.invite === (await digest(clean(b.invite))), 'Invitation unavailable.', 403)
      check(!s.end, 'Room closed.', 410)
      const token = clean(b.token, 64)
      check(/^[a-f0-9]{48}$/.test(token))
      const hash = await digest(token),
        person = doc.users[hash] || random(9)
      if (!doc.users[hash]) {
        check(Object.keys(doc.users).length < 60, 'Room full.', 409)
        doc.users[hash] = person
        doc.pings[person] = now
        add(person, { kind: 'join', ...profile(b) })
      }
      check(!s.people[person].left, 'Access ended.', 410)
      if (await commit()) return json({ id, uid: person, token })
      continue
    }
    check(uid, 'Access required.', 403)
    check(!s.end && !s.people[uid].left, 'Access ended.', 410)
    if (route === 'ticket' && post) {
      check(s.ids.includes(b.drone), 'Camera unavailable.', 404)
      return json({ path: 'data:video/webm;base64,' + clips[b.drone] })
    }
    if (route === 'action' && post) {
      const op = uid + '.' + clean(b.op, 100)
      const prev = await query('SELECT seq FROM entries WHERE room=? AND op=?', id, op).first()
      if (prev) return json({ n: prev.seq })
      const fields = intent(s, uid, b, now)
      if (!fields) return json({ ok: true })
      const e = add(uid, fields, op)
      if (await commit()) return json({ n: e.n })
      continue
    }
    check(route === 'sync' && !post, 'Unknown route.', 404)
    if (now - doc.pings[uid] > 1700) {
      doc.pings[uid] = now
      changed = true
    }
    if (!s.people[uid].connected) add(uid, { kind: 'online' })
    for (const [u, t] of Object.entries(doc.pings))
      if (now - t >= 15000 && s.people[u]?.connected) add(u, { kind: 'offline' })
    const air = aircraft(s, Math.max(now, s.start))
    if (now - doc.flight >= 2400) {
      doc.flight = now
      const state = air.planes['drone-1']?.data.flight_status.value.flight_status
      if (state && state !== doc.flightState) {
        doc.flightState = state
        add('system', { kind: 'sim', drone: 'drone-1', text: 'Drone 1 · ' + state })
      }
      add('system', { kind: 'flight', ...air })
    }
    if (!(await commit())) continue
    const { results } = await query(
      "SELECT data FROM entries WHERE room=? AND seq>? AND seq<=? AND kind!='flight' ORDER BY seq LIMIT 80",
      id,
      after,
      s.seq,
    ).all()
    const list = results.map((x) => JSON.parse(x.data)),
      events = list.filter((e) => canSee(e, uid))
    const more = list.length === 80
    return json({
      events,
      cursor: more ? list.at(-1).n : s.seq,
      more,
      now: Date.now(),
      pings: doc.pings,
      ...air,
    })
  }
  return json({ error: 'Please retry.' }, 503)
}
export default {
  async fetch(req, env) {
    try {
      return await handle(req, env)
    } catch (e) {
      if (!e.status) console.error('Service failure', e.message.slice(0, 120))
      return json({ error: e.status ? e.message : 'Room temporarily unavailable.' }, e.status || 500)
    }
  },
}
