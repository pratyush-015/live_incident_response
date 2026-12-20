import { io } from 'socket.io-client'
import express from 'express'
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'

async function boot() {
  const { createApp, World, Publisher, createControlServer } = await import('./build/lib/kit.mjs')
  const listen = (server, port) =>
    new Promise((ok, bad) => server.once('error', bad).listen(port, '127.0.0.1', ok))
  const secret = randomBytes(24).toString('hex'),
    paths = new Set()
  const video = express()
  video.get('/v3/paths/list', (q, r) => r.json({ items: [...paths] }))
  video.post('/v3/config/paths/add/:id', (q, r) => {
    paths.add(q.params.id)
    r.json({})
  })
  video.delete('/v3/config/paths/delete/:id', (q, r) => {
    paths.delete(q.params.id)
    r.json({})
  })
  await listen(createServer(video), 4199)
  const kit = createApp({
    simSharedSecret: secret,
    simUrl: 'http://127.0.0.1:4100',
    corsOrigin: ['http://localhost:4000', 'http://127.0.0.1:4000'],
    orgId: 'flytbase',
    videoApiUrl: 'http://127.0.0.1:4199',
    videoRtspInternal: '',
    videoWhepPublicUrl: 'http://127.0.0.1:8889',
    videoSampleFiles: ['sample-1.mp4', 'sample-2.mp4', 'sample-3.mp4', 'sample-4.mp4'],
  })
  await listen(kit.httpServer, 4000)
  const world = new World({
    orgId: 'flytbase',
    drones: 4,
    seed: 42,
    speed: 1,
    tickMs: 500,
    home: { latitude: 18.5613, longitude: 73.6944 },
    homeElevation: 560,
  })
  await listen(createControlServer(world), 4100)
  const pub = new Publisher('http://127.0.0.1:4000', secret)
  world.start()
  for (const id of world.drones.keys()) await kit.video.start(id)
  setInterval(() => {
    const out = world.step()
    for (const m of out) {
      m.payload._sample = Date.now()
      if (m.topic.endsWith('drone-2/telemetry/battery'))
        m.payload.cell_health = { cycles: 47, condition: 'nominal' }
    }
    const list = world.takeDevicesMessage(pub.takeJustConnected())
    if (list) out.push(list)
    pub.publish(out)
  }, 500)
  return paths
}

export async function connect(record) {
  const external = process.env.COCKPIT_URL,
    url = external || 'http://127.0.0.1:4000'
  const paths = external ? null : await boot()
  const org = process.env.ORG_ID || 'flytbase',
    planes = new Map()
  const socket = io(url, { auth: { 'org-id': org }, transports: ['websocket'] })
  const attrs = [
    'heartbeat',
    'global_position',
    'battery',
    'flight_status',
    'video',
    'alerts',
    'attitude',
    ...(process.env.EXTRA_TOPICS || '').split(',').filter(Boolean),
  ]
  const sub = (topic) => socket.emit('Subscribe', { topic })
  let health = false,
    control = '',
    freshAt = 0
  socket.on('connect', () => {
    sub('devices')
    record('Telemetry socket connected')
  })
  socket.on('disconnect', () => {
    record('Telemetry socket disconnected')
    if (!socket.active) setTimeout(() => socket.connect(), 1100)
  })
  socket.on('connect_error', () => {
    if (!socket.active) setTimeout(() => socket.connect(), 1200)
  })
  socket.on('devices', (list) => {
    const old = new Set(planes.keys())
    for (const d of list) {
      if (d.type !== 'drone' || !/^drone-[0-9]+$/.test(d.id)) continue
      old.delete(d.id)
      if (!planes.has(d.id) || planes.get(d.id).removed) {
        planes.set(d.id, { id: d.id, name: d.name, data: {}, enabled: false })
        record(d.name + ' attached', d.id)
      }
      planes.get(d.id).joined = Date.now()
      for (const attr of attrs) sub(org + '/' + d.id + '/telemetry/' + attr)
    }
    for (const id of old) {
      const p = planes.get(id)
      if (!p.removed) record(p.name + ' removed', id)
      p.removed = true
    }
  })
  socket.onAny((topic, body) => {
    const [prefix, id, channel, key] = topic.split('/'),
      p = planes.get(id)
    if (
      !p ||
      p.removed ||
      channel !== 'telemetry' ||
      prefix !== org ||
      !body ||
      !key ||
      ['constructor', '__proto__', 'prototype'].includes(key)
    )
      return
    if (key === 'video') {
      if (p.enabled !== !!body.enabled)
        record(p.name + (body.enabled ? ' camera enabled' : ' camera off'), id)
      p.enabled = !!body.enabled
      p.whep = external ? body.url : null
      return
    }
    const { _sample, ...value } = body
    if (key === 'alerts') return record(p.name + ' · ' + value.message, id, 'alert', value)
    const sample = _sample ?? value.timestamp ?? value.device_heartbeat_timestamp
    if (!Number.isFinite(sample) && Date.now() - p.joined < 350) return
    const at = Number.isFinite(sample) ? sample : Date.now()
    if (at <= (p.data[key]?.at ?? 0)) return
    if (key === 'flight_status' && value.flight_status !== p.data[key]?.value.flight_status)
      record(p.name + ' · ' + value.flight_status, id)
    p.data[key] = { at, value, received: !Number.isFinite(sample) }
  })
  let pending = false
  async function status() {
    if (pending) return
    pending = true
    try {
      const [h, f] = await Promise.all(
        ['health', 'control/fault'].map((a) =>
          fetch(url + '/api/' + a, { signal: AbortSignal.timeout(2200) }).then((r) => r.json()),
        ),
      )
      if (health !== (h.simulator === 'connected')) record('Simulator ' + h.simulator)
      health = h.simulator === 'connected'
      freshAt = Date.now()
      const next = JSON.stringify(f.faults)
      if (control !== next && (control || f.faults.length))
        record('Faults', null, 'sim', { faults: f.faults })
      control = next
    } catch {
      if (health) record('Simulator unavailable')
      health = false
    } finally {
      pending = false
    }
  }
  status()
  setInterval(status, 1000)
  function view(ids) {
    const source = socket.connected && health && Date.now() - freshAt < 5000
    return {
      source,
      planes: Object.fromEntries(
        ids.map((id) => {
          const p = planes.get(id) ?? { id, name: id, removed: true, data: {} }
          return [
            id,
            {
              ...p,
              connected: source && !p.removed && p.data.heartbeat?.value.connected !== false,
              stream: external ? 'whep' : 'sample',
              frozen: !!paths && !paths.has(id),
            },
          ]
        }),
      ),
    }
  }
  return { view, ids: () => [...planes.values()].filter((p) => !p.removed).map((p) => p.id) }
}
