import { strict as a } from 'node:assert'
import { randomBytes } from 'node:crypto'
const root = process.argv[2]
if (!root) throw Error('Pass the URL of your own deployment as the first argument')
const get = async (path, data, token = '', status = 200) => {
  const response = await fetch(new URL('/api/' + path, root), {
    method: data ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
    signal: AbortSignal.timeout(20000),
  })
  if (response.status !== status)
    throw Error([path.split('/').at(-1), response.status, (await response.text()).slice(0, 80)].join(' '))
  console.log(path.split('/').at(-1), status)
  return response.json()
}
const r = await get('ready')
a.ok(r.ids.includes('drone-1'))
const o = await get('create', {
  name: 'Ops',
  team: 'Drone ops',
  point: [18.5607, 73.6965],
  title: 'Training room',
  ids: ['drone-1'],
})
const p = o.id + '/'
try {
  const guest = await get(p + 'join', {
    name: 'Crew',
    team: 'Fire service',
    token: randomBytes(24).toString('hex'),
    invite: o.invite,
  })
  const s = await get(p + 'sync', null, o.token)
  a.ok(s.events.some((e) => e.name === 'Crew'))
  a.deepEqual(Object.keys(s.planes), ['drone-1'])
  a.ok((await get(p + 'ticket', { drone: 'drone-1' }, o.token)).path.length)
  const send = { kind: 'message', op: 'order', text: 'Training check', target: 'all', urgent: true }
  const e = await get(p + 'action', send, o.token)
  a.equal(e.n, (await get(p + 'action', send, o.token)).n)
  await get(p + 'action', { op: 'read', kind: 'ack', ref: e.n }, guest.token)
  await get(p + 'action', { op: 'end', kind: 'close' }, guest.token, 403)
  await get(p + 'action', { op: 'end', kind: 'close' }, o.token)
  await get(p + 'sync', null, guest.token, 410)
  const logs = await get(p + 'review', null, o.review)
  a.equal(logs.events.at(-1).kind, 'close')
  a.ok(logs.events.find((e) => e.kind === 'ack' && e.by === guest.uid))
  console.log('Deployed room passed')
} finally {
  await get(p + 'action', { op: 'end', kind: 'close' }, o.token, 410).catch(() => {})
}
