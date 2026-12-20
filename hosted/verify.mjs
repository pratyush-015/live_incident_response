import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { strict as a } from 'node:assert'
import w from './dist/server/index.js'
const db = new DatabaseSync(':memory:')
db.exec(readFileSync('drizzle/0000_rooms.sql', 'utf8'))
const env = {
  DB: {
    prepare(sql) {
      return {
        bind(...args) {
          const s = db.prepare(sql)
          return {
            run: () => s.run(...args),
            first: () => s.get(...args),
            all: () => ({ results: s.all(...args) }),
          }
        },
      }
    },
    batch(q) {
      db.exec('begin')
      const res = q.map((c) => ({ meta: c.run() }))
      db.exec('commit')
      return res
    },
  },
}
const get = async (path, data, token = '', status = 200) => {
  const response = await w.fetch(
    new Request('https://example.test/api/' + path, {
      method: data ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: data ? JSON.stringify(data) : undefined,
    }),
    env,
  )
  a.equal(response.status, status, path + ' ' + response.status)
  return response.json()
}
const o = await get('create', {
  name: 'Alice',
  team: 'Drone ops',
  point: [18.56, 73.69],
  title: 'Test',
  ids: ['drone-1'],
})
const p = o.id + '/'
const guest = await get(p + 'join', {
  name: 'Jack',
  team: 'Fire service',
  token: 'a'.repeat(48),
  invite: o.invite,
})
const s = await get(p + 'sync', null, o.token)
a.equal(s.events.length, 5)
a.ok((await get(p + 'ticket', { drone: 'drone-1' }, o.token)).path.startsWith('data:video/webm;'))
const send = { kind: 'message', op: 'order', text: 'Bring a ladder', target: 'all', urgent: true }
const e = await get(p + 'action', send, o.token)
a.equal(e.n, (await get(p + 'action', send, o.token)).n)
await get(p + 'action', { op: 'read', kind: 'ack', ref: e.n }, guest.token)
await get(p + 'action', { op: 'end', kind: 'close' }, guest.token, 403)
await get(p + 'action', { op: 'end', kind: 'close' }, o.token)
await get(p + 'sync', null, guest.token, 410)
const logs = await get(p + 'review', null, o.review)
a.equal(logs.events.at(-1).kind, 'close')
a.equal(logs.events.at(-2).kind, 'ack')
console.log('Worker contract passed')
