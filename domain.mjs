export function check(c, message = 'Invalid request', status = 400) {
  if (!c) throw Object.assign(Error(message), { status })
}
export function clean(a, max = 80) {
  check(typeof a === 'string' && a.trim() && a.trim().length <= max, 'Enter 1–' + max + ' characters.')
  return a.trim()
}
export function point(p) {
  check(
    Array.isArray(p) &&
      p.length === 2 &&
      p.every(Number.isFinite) &&
      Math.abs(p[0]) <= 85 &&
      Math.abs(p[1]) <= 180,
    'Choose a valid location.',
  )
  return p.map((x) => +x.toFixed(7))
}
export const canSee = (e, user) => !e.audience || e.audience.includes(user)
export function intent(s, user, b, now) {
  const actor = s.people[user],
    owner = s.owner === user
  check(!s.end && actor && !actor.left, 'Access ended.', 410)
  const ref = Number(b.ref),
    mark = s.marks[ref],
    msg = s.messages[ref],
    kind = b.kind
  switch (kind) {
    case 'leave':
      check(!owner, 'Close the room to end it.')
      return { kind }
    case 'close':
    case 'location':
      check(owner, 'Only the owner may do this.', 403)
      return kind === 'close' ? { kind } : { kind, point: point(b.point) }
    case 'position':
      check(
        Number.isFinite(b.sample) && b.sample <= now + 2000 && b.sample >= (actor.sample || 0),
        'Old position ignored.',
        409,
      )
      return {
        kind,
        point: point(b.point),
        method: b.method === 'GPS' ? 'GPS' : 'Manual',
        sample: Math.min(now, b.sample),
      }
    case 'mark': {
      const count = { Point: 1, Boundary: 2, Area: 3 }[b.shape]
      check(
        typeof count === 'number' &&
          Array.isArray(b.points) &&
          b.points.length >= count &&
          b.points.length <= 100 &&
          (count !== 1 || b.points.length === 1),
        'Finish the geometry first.',
      )
      const points = b.points.map(point)
      check(new Set(points.map((p) => p.join())).size >= count, 'Choose distinct points.')
      if (ref)
        check(mark && (owner || mark.by === user), 'Mark already replaced or belongs to someone else.', 409)
      return { kind, shape: b.shape, label: clean(b.label), points, ref: ref || null }
    }
    case 'retire':
      check(mark && (owner || mark.by === user), 'Mark unavailable.', 409)
      return { kind, ref, label: mark.label }
    case 'message': {
      const target = b.target,
        all = Object.keys(s.people).filter((id) => id !== user && !s.people[id].left)
      let to = all
      if (target === 'pilots') {
        to = all.filter((id) => s.people[id].team === 'Drone ops')
        if (!to.length && user !== s.owner) to = [s.owner]
      } else if (target === 'selected') {
        check(Array.isArray(b.to) && b.to.every((id) => all.includes(id)), 'Select a current participant.')
        to = [...new Set(b.to)]
      } else check(target === 'all')
      if (target !== 'all') check(to.length, 'Choose a recipient or invite a pilot.')
      if (ref) check(mark, 'Mark was replaced. Check map again.', 409)
      if (b.photo)
        check(
          typeof b.photo === 'string' &&
            b.photo.length < 270000 &&
            /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(b.photo),
          'Invalid or oversized photo.',
        )
      if (b.drone) check(s.ids.includes(b.drone))
      return {
        kind,
        text: clean(b.text || (b.photo ? 'Field photo' : ''), 700),
        urgent: !!b.urgent,
        ref: ref || null,
        place: mark ? { label: mark.label, points: mark.points } : null,
        drone: b.drone || null,
        target,
        to,
        audience: target === 'all' ? null : [...to, user],
        photo: b.photo || null,
      }
    }
    case 'ack':
    case 'received':
      check(msg && canSee(msg, user) && msg.to.includes(user), 'Unknown message.', 403)
      if ((kind === 'ack' ? s.acks : s.seen)[ref]?.[user]) return null
      return { kind, ref, audience: msg.audience }
    default:
      check(false, 'Unsupported action.')
  }
}
