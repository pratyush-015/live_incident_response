export function stateOf(at, now, connected = true, exists = true) {
  if (!exists) return 'Unavailable'
  if (!connected) return 'Disconnected'
  if (!at) return 'Unavailable'
  const age = now - at
  if (age < -2000 || age >= 8000) return 'Stale'
  return age >= 3000 ? 'Delayed' : 'Live'
}
export function fieldState(p, key, now, viewer = true) {
  const item = p?.data?.[key]
  return stateOf(item?.at, now, viewer && p?.connected, !!item && !p.removed)
}
export function videoState(last, now, enabled, connected) {
  return stateOf(last, now, connected, enabled)
}
export function plotPoint(point) {
  return point
}
export function includePage(history, part) {
  history.push(...part.events)
}
export function flatten(o, p = '') {
  return Object.entries(o || {}).flatMap(([k, v]) => {
    const key = p ? p + '.' + k : k
    return v && typeof v === 'object' ? flatten(v, key) : [[key, v]]
  })
}
export const blank = () => ({
  seq: 0,
  people: {},
  marks: {},
  messages: {},
  seen: {},
  acks: {},
  feed: [],
  planes: {},
})
export function project(s, e) {
  if (e.n <= s.seq) return s
  s.seq = e.n
  const p = s.people[e.by]
  switch (e.kind) {
    case 'open':
      Object.assign(s, { start: e.at, title: e.title, ids: e.ids, center: e.point, owner: e.by })
      break
    case 'join':
      s.people[e.by] = { id: e.by, name: e.name, team: e.team, joined: e.at, connected: true }
      break
    case 'online':
    case 'offline':
    case 'leave':
      if (p) Object.assign(p, { connected: e.kind === 'online', left: e.kind === 'leave', changed: e.at })
      break
    case 'position':
      if (p) {
        if (
          !p.anchor ||
          Math.hypot(
            (p.anchor[0] - e.point[0]) * 111195,
            (p.anchor[1] - e.point[1]) * 111195 * Math.cos((e.point[0] * Math.PI) / 180),
          ) > 5
        ) {
          p.moved = e.sample
          p.anchor = e.point
        }
        Object.assign(p, { point: e.point, sample: e.sample, method: e.method })
      }
      break
    case 'mark':
      if (e.ref) delete s.marks[e.ref]
      s.marks[e.n] = e
      break
    case 'retire':
      delete s.marks[e.ref]
      break
    case 'location':
      s.center = e.point
      break
    case 'message':
      s.messages[e.n] = e
      break
    case 'received':
    case 'ack': {
      const map = e.kind === 'ack' ? s.acks : s.seen
      const group = (map[e.ref] ??= {})
      group[e.by] = e.at
      break
    }
    case 'flight':
      s.planes = e.planes
      s.source = e.source
      return s
    case 'close':
      s.end = e.at
      break
  }
  if (!['ack', 'received', 'position'].includes(e.kind)) s.feed.push(e)
  return s
}
