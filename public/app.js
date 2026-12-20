import { blank, project, stateOf, fieldState, flatten, includePage } from './model.js'
import { makeMap } from './map.js'
import { camera } from './video.js'
const el = (id) => document.getElementById(id),
  all = (selector) => [...document.querySelectorAll(selector)]
const esc = (t) =>
  String(t ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const badge = (k) => `<span class="badge ${k}">${k}</span>`
const time = (t) => new Date(t).toLocaleTimeString('en-GB', { hour12: false }),
  full = (t) => new Date(t).toLocaleString('en-GB', { hour12: false })
const position = (p) => (p ? p.map((x) => x.toFixed(5)).join(', ') : 'No position')
const compact = matchMedia('(max-width:760px)')
const [route, rid, secret] = location.hash.slice(1).split('/'),
  review = route === 'review',
  history = []
let s = blank(),
  cred = {},
  config = {},
  map,
  cursor = 0,
  active = false,
  page = compact.matches ? 'geo' : 'feed'
let offset = 0,
  received = 0,
  broken = true,
  pings = {},
  pollTimer,
  syncing = false,
  syncAgain = false
let selected = '',
  paused = !!navigator.connection?.saveData || /2g/.test(navigator.connection?.effectiveType || ''),
  queue = [],
  sending = null,
  context = {},
  photo = '',
  watch = null,
  ranked = []
let readAloud = false,
  lastAlert = 0,
  lastToast,
  lastThread = '',
  lastBrief = '',
  lastPeople = '',
  lastPanel = ''
const me = () => cred.uid,
  owner = () => me() === s.owner
const now = () => (review ? history[cursor]?.at || 0 : Date.now() + offset)
const connected = () => review || (!broken && navigator.onLine && Date.now() - received < 15000)
const name = (uid) => s.people[uid]?.name || (uid === 'system' ? 'Simulator' : 'Site')
const link = (type, key) => location.origin + location.pathname + '#' + type + '/' + cred.id + '/' + key
const player = camera(el('video'), (drone) =>
  api('ticket', { drone, webm: !!el('video').canPlayType('video/webm; codecs="vp8"') }),
)
const random = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(24)), (v) => v.toString(16).padStart(2, '0')).join('')
const joinToken = random()
function toast(msg) {
  clearTimeout(lastToast)
  el('toast').textContent = msg
  el('toast').hidden = false
  lastToast = setTimeout(() => (el('toast').hidden = true), 4200)
}
function sheet(html) {
  el('sheet').innerHTML = html
  if (!el('modal').open) el('modal').showModal()
}
async function request(url, body, token) {
  const headers = {}
  if (body) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = 'Bearer ' + token
  const r = await fetch(url, {
    method: body ? 'POST' : 'GET',
    body: body ? JSON.stringify(body) : undefined,
    headers,
    cache: 'no-store',
    signal: AbortSignal.timeout(url.endsWith('/brief') ? 25000 : 9200),
  })
  const data = await r.json()
  if (!r.ok) throw Object.assign(Error(data.error || 'Request failed'), { status: r.status })
  return data
}
const api = (path, body) => request('/api/' + cred.id + '/' + path, body, cred.token)
function end(title, desc) {
  active = false
  clearTimeout(pollTimer)
  stopGPS()
  player.release()
  el('modal').close()
  el('room').hidden = true
  el('lobby').hidden = false
  el('enter').hidden = true
  el('stopped').hidden = false
  el('stopTitle').textContent = title
  el('stopText').textContent = desc
  if (cred.id && !review) {
    sessionStorage.removeItem('relay:' + cred.id)
    sessionStorage.removeItem('out:' + cred.id)
  }
}
function ended() {
  if (cred.review && !review) {
    window.history.replaceState(null, '', link('review', cred.review))
    location.reload()
    return
  }
  end('Access ended', 'The incident is closed or you have left. Live information is no longer available.')
}
function show(next) {
  if (next === 'geo' && !compact.matches) next = 'feed'
  page = next
  el('room').dataset.page = page
  el('geo').hidden = compact.matches && next !== 'geo'
  for (const p of all('.pane')) p.hidden = p.id !== next
  for (const b of all('button[data-page]')) b.setAttribute('aria-pressed', String(b.dataset.page === next))
  if (!review) {
    const holder = el(compact.matches ? 'mobileVideo' : 'inset')
    if (holder !== el('camera').parentElement) holder.append(el('camera'))
    el('camera').hidden = compact.matches && page !== 'air'
  }
  map?.resize()
  if (active) {
    lastThread = lastPanel = ''
    render(true)
  }
}
compact.addEventListener('change', () => show(page))
all('button[data-page]').forEach((b) => (b.onclick = () => show(b.dataset.page)))
async function lobby() {
  if (route === 'join') {
    el('creation').hidden = true
    el('welcome').textContent = 'Join the incident'
    el('intro').textContent = 'Identify yourself so the crew knows who is responding.'
    el('go').textContent = 'Join incident'
    el('enter').elements.team.value = 'Fire service'
    el('go').disabled = false
    return
  }
  try {
    config = await request('/api/ready')
    if (!config.ids.length) throw Error()
    el('available').innerHTML = config.ids
      .map(
        (id, i) =>
          `<label class="check"><input type="checkbox" value="${esc(id)}" ${i < 4 ? 'checked' : ''}>${esc(id.replace('drone-', 'Drone '))}</label>`,
      )
      .join('')
    el('go').disabled = false
  } catch {
    el('available').textContent = 'Waiting for Cockpit · retrying…'
    setTimeout(lobby, 1900)
  }
}
el('enter').onsubmit = async (e) => {
  e.preventDefault()
  if (el('go').disabled) return
  el('go').disabled = true
  const b = Object.fromEntries(new FormData(e.target))
  try {
    cred =
      route === 'join'
        ? await request('/api/' + rid + '/join', { ...b, invite: secret, token: joinToken })
        : await request('/api/create', {
            ...b,
            point: [18.5607, 73.6965],
            ids: all('#available input:checked').map((b) => b.value),
          })
    sessionStorage.setItem('relay:' + cred.id, JSON.stringify(cred))
    window.history.replaceState(null, '', '#room/' + cred.id)
    await start()
  } catch (err) {
    el('loginError').textContent = err.message
    el('go').disabled = false
    console.warn(err.message)
  }
}
function persist() {
  try {
    sessionStorage.setItem('out:' + cred.id, JSON.stringify(queue))
  } catch {
    toast('Storage full. Keep tab open until delivery.')
  }
  el('queue').textContent = queue.length ? queue.length + ' pending' : photo ? 'Photo ready' : ''
}
function action(b) {
  if (review || !active) return
  if (b.kind === 'position') {
    b.sample ??= now()
    queue = queue.filter((item) => item.kind !== 'position' || item === sending)
  }
  if (['ack', 'received'].includes(b.kind) && queue.some((v) => v.kind === b.kind && v.ref === b.ref))
    return
  queue.push({ ...b, op: random() })
  persist()
  flush()
}
async function flush() {
  if (sending || !connected() || !queue.length || !active || review) return
  sending = queue[0]
  let again = true
  try {
    await api('action', sending)
    if (['leave', 'close'].includes(sending.kind)) {
      ended()
      return
    }
    queue.shift()
    schedule(0)
  } catch (err) {
    if (err.status === 410) {
      ended()
      return
    }
    if (err.status && err.status < 500 && err.status !== 429) {
      if (sending.kind === 'message') {
        el('message').value = sending.text
        photo = sending.photo || ''
        context = {}
        composeInfo()
      }
      queue.shift()
      toast(err.message)
    } else {
      again = false
      if (!err.status) broken = true
    }
  } finally {
    sending = null
    if (active) {
      persist()
      if (again && queue.length) setTimeout(flush, 30)
    }
  }
}
function schedule(delay = 900) {
  if (!active || review) return
  clearTimeout(pollTimer)
  if (syncing) {
    syncAgain = true
    return
  }
  pollTimer = setTimeout(sync, delay)
}
async function sync() {
  if (!active || syncing) return
  syncing = true
  let delay = 900
  try {
    const began = Date.now(),
      part = await api('sync?after=' + cursor)
    if (!active) return
    const arrival = Date.now()
    offset = part.now - (arrival + began) / 2
    if (arrival - began > 2400 && !paused) {
      paused = true
      toast('Slow network. Video paused to keep updates moving.')
    }
    received = began
    broken = false
    pings = part.pings
    for (const e of part.events) project(s, e)
    cursor = part.cursor
    s.planes = part.planes
    s.source = part.source
    if (part.more) delay = 0
    render(true)
    if (!part.more) flush()
  } catch (e) {
    if (e.status === 403 || e.status === 410) {
      ended()
      return
    }
    broken = true
    delay = 1700
    if (!String(e).includes('fetch')) console.warn(e.message)
  } finally {
    syncing = false
    schedule(syncAgain ? 0 : delay)
    syncAgain = false
  }
}
addEventListener('online', () => schedule(0))
addEventListener('offline', () => {
  broken = true
  if (active) render(true)
})
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) schedule(0)
})
function openDrone(id) {
  selected = id
  paused = false
  el('aircraft').value = id
  show('air')
}
function reply(m) {
  context = { ref: m.n }
  show('feed')
  composeInfo()
  el('message').focus()
}
async function start() {
  el('lobby').hidden = true
  el('room').hidden = false
  el('invite').hidden = !cred.invite || review
  el('composer').hidden = review
  el('timeline').hidden = !review
  map = makeMap({ el, esc, show, openDrone, action, reply, me: me(), review })
  if (review) {
    page = 'feed'
    let after = 0
    el('roomTitle').textContent = 'Loading record…'
    do {
      const part = await api('review?after=' + after)
      includePage(history, part)
      after = part.cursor
      if (!part.more) break
    } while (true)
    el('scrub').max = String(history.length - 1)
    el('scrub').value = el('scrub').max
    rebuild()
  } else {
    queue = JSON.parse(sessionStorage.getItem('out:' + cred.id) || '[]')
    persist()
  }
  active = true
  show(page)
  if (!review) {
    request('/api/ready')
      .then((v) => (config = v))
      .catch(() => {})
    await sync()
  }
}
function rebuild() {
  cursor = Number(el('scrub').value)
  s = history.slice(0, cursor + 1).reduce(project, blank())
  el('asOf').textContent = full(now()) + ' · #' + history[cursor]?.n
  lastThread = lastPeople = lastBrief = lastPanel = ''
  if (active) render(true)
}
el('scrub').oninput = rebuild
el('search').oninput = () => {
  lastThread = ''
  thread()
}
el('export').onclick = () => {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(history, null, 2)], { type: 'application/json' }))
  a.download = 'relay-' + cred.id + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
function age(at) {
  const d = Math.max(0, Math.floor((now() - at) / 1000))
  return d >= 60 ? Math.floor(d / 60) + 'm ago' : d + 's ago'
}
const visible = (id) => id !== me() && !s.people[id].left
function recipients() {
  const checked = new Set(all('#recipients input:checked').map((b) => b.value))
  el('recipients').innerHTML =
    Object.keys(s.people)
      .filter(visible)
      .map(
        (id) =>
          `<label class="check"><input type="checkbox" value="${id}" ${checked.has(id) ? 'checked' : ''}>${esc(name(id))}</label>`,
      )
      .join('') || '<p>Invite a participant first.</p>'
  el('recipients').hidden = el('target').value !== 'selected'
}
el('target').onchange = recipients
function composeInfo() {
  const t = context.ref
    ? '#' + context.ref + ' ' + (s.marks[context.ref]?.label || 'Replaced mark')
    : context.drone
      ? 'View · ' + context.drone
      : ''
  el('context').innerHTML = t
    ? esc(t) + ' <button type="button" id="clearCtx" class="quiet">Remove</button>'
    : ''
  if (el('clearCtx'))
    el('clearCtx').onclick = () => {
      context = {}
      composeInfo()
    }
}
el('photo').onchange = async (e) => {
  const file = e.target.files[0]
  if (!file) return
  el('send').disabled = true
  try {
    if (file.size > 14000000) throw Error('Use an image under 14 MB.')
    const img = await createImageBitmap(file),
      c = document.createElement('canvas')
    const scale = Math.min(1, 840 / Math.max(img.width, img.height))
    c.width = Math.max(1, Math.round(img.width * scale))
    c.height = Math.max(1, Math.round(img.height * scale))
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    img.close()
    photo = c.toDataURL('image/jpeg', 0.62)
    if (photo.length >= 270000) photo = c.toDataURL('image/jpeg', 0.33)
    if (photo.length >= 270000) {
      photo = ''
      throw Error('Choose a smaller photo.')
    }
    persist()
  } catch (err) {
    toast(err.message)
  } finally {
    el('send').disabled = false
  }
}
el('composer').onsubmit = (e) => {
  e.preventDefault()
  const text = el('message').value.trim(),
    target = el('target').value,
    to = all('#recipients input:checked').map((b) => b.value)
  if (!text && !photo) return el('message').focus()
  if (target === 'selected' && !to.length) return toast('Choose a recipient.')
  action({ kind: 'message', ...context, text, photo, urgent: el('priority').checked, target, to })
  photo = ''
  context = {}
  e.target.reset()
  recipients()
  composeInfo()
  persist()
  el('thread').scrollTop = 0
}
function systemLine(e) {
  const a = name(e.by)
  return (
    {
      open: 'Incident started · ' + e.title,
      close: 'Incident closed',
      join: a + ' joined · ' + e.team,
      leave: a + ' left',
      online: a + ' reconnected',
      offline: a + ' disconnected',
      location: a + ' moved incident to ' + position(e.point),
      retire: a + ' retired ' + e.label,
      position: a + ' · ' + e.method + ' ' + position(e.point) + ' · observed ' + time(e.sample || e.at),
      received: a + ' received #' + e.ref,
      ack: a + ' acknowledged #' + e.ref,
      flight: 'Aircraft snapshot · ' + Object.keys(e.planes || {}).join(', '),
    }[e.kind] ||
    e.text ||
    e.kind
  )
}
function jump(n, label = 'Show on map') {
  return `<button class="quiet" data-jump="${n}">${esc(label)}</button>`
}
function card(e) {
  const stamp = `<time title="${full(e.at)}">${time(e.at)} · #${e.n}</time>`
  if (e.kind === 'mark')
    return `<article data-entry="${e.n}"><div class="line"><strong>${esc(e.label)}</strong>${stamp}</div><p class="sub">${esc(e.shape)} by ${esc(name(e.by))}${e.ref ? ' · replaces #' + e.ref : ''} · ${s.marks[e.n] ? 'Active' : 'Retired'}</p>${jump(e.n)} ${s.marks[e.n] && !review ? `<button data-reply="${e.n}">Discuss</button>` : ''}</article>`
  if (e.kind !== 'message') {
    const d =
      e.kind === 'flight' || e.detail
        ? `<details><summary>Details</summary><pre>${esc(JSON.stringify(e.planes || e.detail, null, 2))}</pre></details>`
        : ''
    return `<div class="system" data-entry="${e.n}">${stamp}<div>${esc(systemLine(e))}</div>${d}</div>`
  }
  const seen = Object.keys(s.seen[e.n] || {}),
    ack = Object.keys(s.acks[e.n] || {})
  const target = e.audience ? e.to.map(name).join(', ') : 'Everyone'
  const proof = e.to.length
    ? `<details class="mini" data-proof="${e.n}"><summary>Received ${seen.length}/${e.to.length} · Acknowledged ${ack.length}/${e.to.length}</summary>${e.to.map((id) => esc(name(id)) + ' · ' + (ack.includes(id) ? 'Acknowledged ' + time(s.acks[e.n][id]) : seen.includes(id) ? 'Received ' + time(s.seen[e.n][id]) : 'Pending delivery')).join('<br>')}</details>`
    : ''
  return `<article data-entry="${e.n}" class="${e.urgent ? 'critical' : e.by === me() ? 'mine' : ''}"><div class="line"><strong>${esc(name(e.by))}</strong>${stamp}</div><div class="mini">${e.urgent ? 'URGENT · ' : ''}${e.target === 'pilots' ? 'Pilot request · ' : ''}To ${esc(target)}</div><p>${esc(e.text)}</p>${e.photo ? `<img src="${e.photo}" loading="lazy" alt="Field report by ${esc(name(e.by))}">` : ''}${e.place ? jump(e.n, e.place.label) : ''}${e.drone ? `<button data-open="${e.drone}">${esc(e.drone)} · ${review ? 'details' : 'current view'}</button>` : ''}${proof}${!review && e.to.includes(me()) && !ack.includes(me()) ? `<button data-ack="${e.n}">Acknowledge</button>` : ''}</article>`
}
function thread() {
  const list = el('thread'),
    q = el('search').value.trim().toLowerCase(),
    key = [s.seq, review ? cursor : 0, q].join('/')
  if (key === lastThread) return
  lastThread = key
  const keep = all('#thread details[open]')
    .map((d) => d.dataset.proof)
    .filter(Boolean)
  let rows = review ? history.slice(0, cursor + 1) : s.feed
  if (q)
    rows = rows.filter((e) =>
      [systemLine(e), name(e.by), e.label, e.text, e.n, e.drone, e.place?.label]
        .join(' ')
        .toLowerCase()
        .includes(q),
    )
  const limit = 100,
    offset = list.scrollTop
  list.innerHTML =
    rows.slice(-limit).reverse().map(card).join('') +
      (rows.length > limit ? `<button id="older">Earlier updates (${rows.length - limit})</button>` : '') ||
    '<p>No matching events.</p>'
  for (const id of keep) {
    const d = list.querySelector('[data-proof="' + id + '"]')
    if (d) d.open = true
  }
  if (el('older')) {
    let count = limit
    el('older').onclick = () => {
      el('older').insertAdjacentHTML(
        'beforebegin',
        rows
          .slice(Math.max(0, rows.length - count - limit), rows.length - count)
          .reverse()
          .map(card)
          .join(''),
      )
      count += limit
      if (count >= rows.length) el('older').remove()
      else el('older').textContent = 'Earlier updates (' + (rows.length - count) + ')'
    }
  }
  list.scrollTop = offset
}
function alerts() {
  if (review) return
  const incoming = Object.values(s.messages).filter((e) => e.to.includes(me()))
  for (const e of incoming.filter((e) => !s.seen[e.n]?.[me()]).slice(0, 8))
    action({ kind: 'received', ref: e.n })
  const e = incoming.filter((e) => e.urgent && !s.acks[e.n]?.[me()]).at(-1)
  el('urgent').hidden = !e
  if (!e) lastAlert = 0
  if (e && lastAlert !== e.n) {
    lastAlert = e.n
    el('urgent').innerHTML =
      `URGENT · ${esc(name(e.by))} · ${esc(e.text)} <button data-ack="${e.n}">Acknowledge</button>`
    navigator.vibrate?.([200, 100, 200])
    if (readAloud && window.speechSynthesis) speechSynthesis.speak(new SpeechSynthesisUtterance(e.text))
  }
}
document.addEventListener('click', (event) => {
  const d = event.target.closest('button')?.dataset
  if (!d) return
  if (d.ack) action({ kind: 'ack', ref: +d.ack })
  if (d.open) openDrone(d.open)
  if (d.reply && s.marks[d.reply]) reply(s.marks[d.reply])
  if (d.jump) {
    const e = s.feed.find((v) => v.n === +d.jump)
    if (!e) return
    const pt = e.points?.[0] || e.place?.points?.[0] || e.point
    if (pt) map.focus(pt)
    const m = s.marks[e.ref && e.kind === 'message' ? e.ref : e.n]
    if (m) setTimeout(() => map.describe(m), 80)
    else toast('Historical position · ' + position(pt))
  }
  if (d.person && s.people[d.person]?.point) map.focus(s.people[d.person].point)
  if (d.message) {
    el('target').value = 'selected'
    recipients()
    for (const b of all('#recipients input')) b.checked = b.value === d.message
    show('feed')
    el('message').focus()
  }
})
function people() {
  const people = Object.values(s.people)
  const html =
    `<h3>Response team · ${people.filter((p) => !p.left).length} present</h3>` +
    people
      .map((p) => {
        const on = p.connected && connected() && (review || now() - (pings[p.id] || 0) < 15000)
        const k = stateOf(p.sample, now(), on, !!p.point),
          still = p.moved && now() - p.moved >= 600000 && k === 'Live'
        return `<div class="item"><div class="line"><strong>${esc(p.name)}${p.id === me() ? ' · You' : ''}</strong>${badge(p.left ? 'Left' : review ? (p.connected ? 'Connected' : 'Offline') : on ? stateOf(pings[p.id], now()) : 'Disconnected')}</div><p class="mini">${esc(p.team)}${p.id === s.owner ? ' · Owner' : ''} · Joined ${time(p.joined)}</p><div class="line">Position ${badge(k)}</div><div class="mini">${position(p.point)} ${p.sample ? ' · ' + p.method + ' ' + age(p.sample) : ''}</div>
 ${still ? '<strong class="danger">Stationary for 10+ minutes</strong>' : ''}
 ${p.point ? `<button class="quiet" data-person="${p.id}">Locate</button>` : ''}
 ${visible(p.id) && !review ? `<button class="quiet" data-message="${p.id}">Message</button>` : ''}</div>`
      })
      .join('')
  if (html !== lastPeople && !el('people').matches(':active')) el('people').innerHTML = lastPeople = html
}
function air() {
  const p = s.planes[selected]
  if (!p || p.removed) {
    lastPanel = ''
    el('telemetry').innerHTML = '<p class="item">Aircraft unavailable in this view.</p>'
    return
  }
  const battery = p.data.battery?.value.percent,
    low = battery != null && battery <= 20,
    pos = p.data.global_position?.value.position
  const field = (k) => badge(fieldState(p, k, now(), connected()))
  const metrics = Object.entries(p.data)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, o]) => {
      const open =
        el('telemetry').querySelector('details[data-key="' + CSS.escape(k) + '"]')?.open ??
        ['battery', 'global_position'].includes(k)
      return `<details data-key="${esc(k)}" ${open ? 'open' : ''}><summary>${field(k)}${esc(k.replaceAll('_', ' '))}</summary><div class="mini">${o.received ? 'Received' : 'Sampled'} ${time(o.at)} · ${age(o.at)}</div>${flatten(
        o.value,
      )
        .map(
          ([key, value]) =>
            `<div class="kv"><span>${esc(key.replaceAll('_', ' '))}</span><b>${esc(typeof value === 'number' ? Number(value.toFixed(7)) : value)}</b></div>`,
        )
        .join('')}</details>`
    })
    .join('')
  const recent = s.feed
    .filter((e) => e.kind === 'alert' && e.drone === selected)
    .slice(-4)
    .reverse()
  const html = `<div class="battery"><div class="line"><strong data-battery>${battery == null ? '—' : esc(battery) + '%'}</strong>${field('battery')}</div><div class="line">${esc(p.data.flight_status?.value.flight_status?.replaceAll('_', ' ') || 'Flight state')} ${field('flight_status')}</div>${low ? '<p class="danger">Low battery · View may end soon.</p>' : ''}</div><div class="line">Position ${field('global_position')}</div><p class="mini">${pos ? position([pos.latitude, pos.longitude]) : 'Unknown'} · yaw estimates viewing direction</p>
 <button class="quiet" id="findDrone" ${pos ? '' : 'disabled'}>Locate</button>
 ${review ? '<p class="note">Snapshot at replay time. Video is not recorded.</p>' : '<button class="quiet" id="askPilot">Ask pilot</button> <button class="quiet" id="framePhoto">Share frame</button>'}
 <h3>Warnings</h3>${recent.map((e) => `<p>${esc(e.text)} · ${time(e.at)}</p>`).join('') || '<p class="mini">No warnings recorded.</p>'}
 <h3>Telemetry</h3>${metrics}`
  if (html === lastPanel || el('telemetry').matches(':active')) return
  lastPanel = html
  const focus = document.activeElement?.closest?.('#telemetry details')?.dataset.key
  el('telemetry').innerHTML = html
  if (focus)
    el('telemetry')
      .querySelector('details[data-key="' + CSS.escape(focus) + '"] summary')
      ?.focus({ preventScroll: true })
  el('findDrone').onclick = () => map.focus([pos.latitude, pos.longitude])
  if (!review) {
    el('askPilot').onclick = () => {
      context = { drone: p.id }
      el('target').value = 'pilots'
      recipients()
      composeInfo()
      show('feed')
      el('message').focus()
    }
    el('framePhoto').onclick = () => {
      const v = el('video')
      if (!v.videoWidth || !el('frames').querySelector('.Live')) return toast('Wait for a live frame.')
      const c = document.createElement('canvas')
      c.width = 640
      c.height = Math.round((640 * v.videoHeight) / v.videoWidth)
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height)
      photo = c.toDataURL('image/jpeg', 0.65)
      context = { drone: p.id }
      el('message').value = 'Frame from ' + p.name + ' at ' + full(now())
      composeInfo()
      persist()
      show('feed')
    }
  }
}
function brief() {
  const updates = s.feed.filter((e) => ['message', 'mark', 'retire', 'location', 'alert'].includes(e.kind))
  const priority = Object.values(s.messages).filter(
    (e) => e.urgent && e.to.some((id) => !s.acks[e.n]?.[id]),
  )
  const order = ranked.length
    ? ranked.map((id) => updates.find((e) => e.n === id)).filter(Boolean)
    : updates.slice(-6).reverse()
  const key = [s.seq, ranked.join(','), config.groq].join('/')
  if (lastBrief === key) return
  lastBrief = key
  el('brief').innerHTML =
    `<h3>Shift handover</h3><div class="mini">Opened ${full(s.start)}${s.end ? ' · Closed ' + full(s.end) : ''}</div>
 <p class="item">${Object.values(s.people).filter((p) => !p.left).length} participants · ${Object.keys(s.marks).length} active marks</p>
 <h3>Awaiting acknowledgement</h3>${priority.reverse().map(card).join('') || '<div class="mini">No pending urgent orders in this view.</div>'}
 <h3>Active map marks</h3>${
   Object.values(s.marks)
     .map((e) => jump(e.n, '#' + e.n + ' · ' + e.label))
     .join(' ') || '<p class="mini">No shared marks yet.</p>'
 }
 <h3>${ranked.length ? 'Groq picks · Original reports' : 'Recent reports'}</h3>
 ${!review && owner() && config.groq ? '<button class="quiet" id="rank">Select highlights with Groq</button><p class="note">Sends up to 35 shared text updates to Groq. Verify against the log.</p>' : ''}
 ${order.map(card).join('') || '<p class="mini">Reports will appear here.</p>'}`
  if (el('rank'))
    el('rank').onclick = async (e) => {
      e.target.disabled = true
      try {
        ranked = (await api('brief', {})).ids
        brief()
      } catch (err) {
        toast(err.message)
      } finally {
        e.target.disabled = false
      }
    }
}
function render(force = false) {
  if (!active || !s.center) return
  const clock = now(),
    status = review ? 'Review' : stateOf(received, Date.now(), connected())
  el('roomTitle').textContent = s.title
  const dur = Math.max(0, (s.end || clock) - s.start)
  el('elapsed').textContent =
    (review ? 'Replay' : 'Active') + ' · ' + new Date(dur).toISOString().slice(11, 19) + ' · Sim'
  el('linkState').innerHTML = badge(status)
  const low = Object.values(s.planes).filter((p) => !p.removed && p.data.battery?.value.percent <= 20)
  const warning = review
    ? 'Read-only · ' + full(clock)
    : status !== 'Live'
      ? 'Connection ' + status.toLowerCase() + ' · Last known information. Updates queue here.'
      : !s.source
        ? 'Drone source disconnected · Room still active'
        : low.length
          ? 'Low battery · ' + low.map((p) => p.name).join(', ')
          : ''
  el('notice').hidden = !warning
  el('notice').textContent = warning
  if (!s.ids.includes(selected)) selected = s.ids[0]
  if (el('aircraft').options.length !== s.ids.length)
    el('aircraft').innerHTML = s.ids
      .map((id) => `<option value="${id}">${esc(s.planes[id]?.name || id)}</option>`)
      .join('')
  el('aircraft').value = selected
  const p = s.planes[selected]
  if (!review) {
    const v = player.update(p, !paused && !el('camera').hidden, connected() && !!p?.connected)
    el('videoName').textContent = p?.name || selected
    el('frames').innerHTML = badge(v.status)
    el('videoType').textContent = paused
      ? 'Data saver'
      : (p?.stream === 'sample' ? 'Sim clip' : 'WebRTC') +
        (v.age === null ? ' · no frames' : ' · ' + v.age + 's ago')
    el('videoToggle').textContent = paused ? 'Resume' : 'Pause'
    alerts()
  }
  if (force || !connected() || status === 'Delayed' || status === 'Stale')
    map.update(s, clock, connected(), pings)
  if (force && !review) {
    const roster = Object.keys(s.people).filter(visible).join()
    if (el('recipients').dataset.roster !== roster) {
      recipients()
      el('recipients').dataset.roster = roster
    }
  }
  if (page === 'air') air()
  if (page === 'feed') thread()
  if (page === 'people') people()
  if (page === 'brief') brief()
}
el('aircraft').onchange = (e) => openDrone(e.target.value)
el('videoToggle').onclick = () => {
  paused = !paused
  render()
}
el('videoName').onclick = () => openDrone(selected)
el('invite').onclick = () => {
  sheet(
    '<h2>Invite responders</h2><p>Anyone with this link can join this incident until you close it. Share it privately.</p><input id="inviteUrl" readonly aria-label="Invitation link"><button id="copy" class="primary">Copy invite link</button>',
  )
  el('inviteUrl').value = link('join', cred.invite)
  el('copy').onclick = async () => {
    el('inviteUrl').select()
    try {
      await navigator.clipboard.writeText(el('inviteUrl').value)
      el('copy').textContent = 'Copied'
    } catch {
      el('copy').textContent = 'Select and copy the link above'
    }
  }
}
function stopGPS() {
  if (watch !== null) navigator.geolocation.clearWatch(watch)
  watch = null
  el('locate').textContent = 'My position'
}
el('locate').onclick = () => {
  sheet(
    `<h2>Share my position</h2><p>Locations appear in the incident record. GPS requires HTTPS or localhost. Manual pins age like other observations.</p><button id="gps">${watch === null ? 'Share GPS' : 'Stop GPS'}</button><button id="manual">Mark on map</button>`,
  )
  el('manual').onclick = () => {
    stopGPS()
    map.begin('My position')
  }
  el('gps').onclick = () => {
    el('modal').close()
    if (watch !== null) {
      stopGPS()
      return toast('GPS stopped. Last position retained.')
    }
    if (!navigator.geolocation) return toast('GPS unavailable. Set your position on the map.')
    let last = 0
    watch = navigator.geolocation.watchPosition(
      (p) => {
        if (p.timestamp - last < 1500) return
        last = p.timestamp
        action({
          kind: 'position',
          point: [p.coords.latitude, p.coords.longitude],
          method: 'GPS',
          sample: p.timestamp + offset,
        })
      },
      () => {
        stopGPS()
        toast('Location unavailable. Try a manual position.')
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 },
    )
    el('locate').textContent = 'GPS sharing'
  }
}
el('settings').onclick = () => {
  const controls = owner()
    ? '<button id="move">Move incident</button><button id="closeIncident" class="danger">End incident</button>'
    : '<button id="leave" class="danger">Leave incident</button>'
  sheet(
    `<h2>${esc(s.title)}</h2><p>${full(s.start)} · ${position(s.center)}</p><p>Live under 3s · Delayed from 3s · Stale from 8s. A lost source or 15s without room contact is disconnected. Missing sources are unavailable.</p><p>Shared marks remain until revised or retired. The cone estimates heading. Aircraft are simulated.</p>${review ? '<button id="reviewLink">Copy reviewer link</button>' : `<label class="check"><input type="checkbox" id="speak" ${readAloud ? 'checked' : ''}>Read new urgent orders aloud</label>${controls}`}`,
  )
  if (review) {
    el('reviewLink').onclick = async () => {
      try {
        await navigator.clipboard.writeText(location.href)
        el('reviewLink').textContent = 'Copied · protect this link'
      } catch {
        el('reviewLink').textContent = 'Copy the current address'
      }
    }
    return
  }
  el('speak').onchange = (e) => (readAloud = e.target.checked)
  if (owner()) {
    el('move').onclick = () => map.begin('Incident')
    el('closeIncident').onclick = () => {
      sheet(
        '<h2>End this incident?</h2><p>Live access will stop and all entries will be locked. Save the private reviewer link that opens next. It includes targeted messages and photos.</p><button class="danger" id="confirmEnd">End and review</button>',
      )
      el('confirmEnd').onclick = () => {
        if (!connected() || queue.length) return (el('confirmEnd').textContent = 'Wait for pending updates')
        el('confirmEnd').disabled = true
        action({ kind: 'close' })
      }
    }
  } else
    el('leave').onclick = () => {
      el('modal').close()
      action({ kind: 'leave' })
    }
}
async function main() {
  if (review) {
    cred = { id: rid, token: secret }
    await start()
  } else if (route === 'room') {
    const saved = sessionStorage.getItem('relay:' + rid)
    if (!saved)
      return end(
        'Private incident',
        'Ask the owner for the invite link. A room address alone does not grant access.',
      )
    cred = JSON.parse(saved)
    await start()
  } else await lobby()
  setInterval(() => {
    if (active && !review) render()
  }, 500)
}
main().catch((err) => end('Unable to open incident', err.message))
