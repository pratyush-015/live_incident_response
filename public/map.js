import { fieldState, plotPoint, stateOf } from './model.js'
export function makeMap({ el, esc, show, openDrone, action, reply, me, review }) {
  const L = window.L,
    map = L.map('map', { zoomControl: false, preferCanvas: true, minZoom: 2, maxZoom: 20 }).setView(
      [18.5613, 73.6966],
      17,
    )
  L.control.zoom({ position: 'bottomright' }).addTo(map)
  L.control.scale({ position: 'bottomleft', imperial: false }).addTo(map)
  const plan = L.imageOverlay(
    '/plan.svg',
    [
      [18.553805, 73.686107],
      [18.568195, 73.706973],
    ],
    { interactive: false },
  ).addTo(map)
  const streets = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxNativeZoom: 19,
    maxZoom: 20,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  })
  const switcher = el('mapInfo')
  function base(useStreets) {
    if (useStreets) {
      plan.remove()
      streets.addTo(map)
    } else {
      streets.remove()
      plan.addTo(map)
    }
    switcher.textContent = useStreets ? 'Street map · Use plan' : 'Site plan · Simulated'
  }
  switcher.onclick = () => base(map.hasLayer(plan))
  streets.on('tileerror', () => {
    base(false)
    switcher.textContent = 'Offline · Simulated plan'
  })
  base(false)
  const live = L.layerGroup().addTo(map),
    ink = L.layerGroup().addTo(map),
    draft = L.layerGroup().addTo(map)
  let s,
    mode = '',
    points = [],
    ref = 0,
    coords = [],
    staticKey = '',
    initial = true
  const fit = () => {
    if (coords.length)
      map.fitBounds(L.latLngBounds(coords), { padding: [50, 65], maxZoom: 17, animate: false })
  }
  const resize = () => requestAnimationFrame(() => map.invalidateSize())
  const focus = (pt) => {
    show('geo')
    requestAnimationFrame(() => {
      map.invalidateSize()
      map.setView(pt, 18, { animate: false })
    })
  }
  new ResizeObserver(resize).observe(el('geo'))
  el('fit').onclick = fit
  function pin(group, pt, label, glyph, cls, status, click) {
    const old = status && status !== 'Live',
      note = status ? ' · ' + status : ''
    const html = `<div class="marker"><div class="dot ${cls} ${old ? 'old' : ''}">${glyph}</div><b class="${old ? 'warn' : ''}">${esc(label + note)}</b></div>`
    const marker = L.marker(pt, {
      title: label + note,
      icon: L.divIcon({ className: 'symbol', html, iconSize: [38, 38], iconAnchor: [19, 17] }),
    }).addTo(group)
    marker.getElement().setAttribute('aria-label', label + note)
    marker.on('click', () => (mode ? add(pt) : click()))
  }
  function update(state, now, connected, pings) {
    s = state
    if (!s.center) return
    coords = [s.center]
    const marks = Object.values(s.marks),
      key = JSON.stringify([s.center, marks.map((m) => m.n)])
    if (key !== staticKey) {
      staticKey = key
      ink.clearLayers()
      pin(ink, s.center, 'Incident', '!', 'fire', '', () => focus(s.center))
      for (const m of marks) {
        const opts = { color: '#bb391d', weight: 4, fillOpacity: 0.18 }
        const handler = (e) => (mode ? add([e.latlng.lat, e.latlng.lng]) : describe(m))
        if (m.shape === 'Area')
          L.polygon(m.points, { ...opts, bubblingMouseEvents: false })
            .addTo(ink)
            .on('click', handler)
        if (m.shape === 'Boundary')
          L.polyline(m.points, { ...opts, dashArray: '8 5', bubblingMouseEvents: false })
            .addTo(ink)
            .on('click', handler)
        pin(ink, m.points[0], m.label, '#' + m.n, '', '', () => describe(m))
      }
    }
    marks.forEach((m) => coords.push(...m.points))
    live.clearLayers()
    for (const p of Object.values(s.people)) {
      if (!p.point || p.left) continue
      const k = stateOf(
        p.sample,
        now,
        connected && p.connected && (review || now - (pings[p.id] || 0) < 15000),
      )
      coords.push(p.point)
      pin(live, p.point, p.name, esc(p.name.slice(0, 2).toUpperCase()), 'person', k, () => show('people'))
    }
    for (const p of Object.values(s.planes)) {
      const pos = p.data.global_position?.value.position
      if (!pos || p.removed) continue
      const pt = plotPoint([pos.latitude, pos.longitude])
      coords.push(pt)
      const k = fieldState(p, 'global_position', now, connected),
        yaw = p.data.attitude?.value.yaw
      if (Number.isFinite(yaw) && k === 'Live' && fieldState(p, 'attitude', now, connected) === 'Live') {
        const rays = [yaw - 25, yaw + 25].map((a) => [
          pt[0] + Math.cos((a * Math.PI) / 180) * 0.001,
          pt[1] + (Math.sin((a * Math.PI) / 180) * 0.001) / Math.cos((pt[0] * Math.PI) / 180),
        ])
        L.polygon([pt, ...rays], {
          color: '#04776a',
          weight: 1,
          fillOpacity: 0.22,
          interactive: false,
        }).addTo(live)
      }
      pin(
        live,
        pt,
        p.name,
        `<span style="transform:rotate(${Number(yaw) || 0}deg)">▲</span>`,
        'pilot',
        k,
        () => openDrone(p.id),
      )
    }
    if (initial) {
      initial = false
      map.setView(s.center, 17, { animate: false })
      requestAnimationFrame(fit)
    }
  }
  function describe(m) {
    const canEdit = me === s.owner || me === m.by
    const box = document.createElement('div')
    box.innerHTML =
      `<strong>${esc(m.label)}</strong><p>${esc(m.shape)} · ${esc(s.people[m.by]?.name)} · #${m.n}</p>` +
      (review
        ? ''
        : '<button class="quiet" id="linkMark">Discuss</button> ' +
          (canEdit
            ? '<button class="quiet" id="replace">Redraw</button> <button class="quiet" id="retire">Retire</button>'
            : ''))
    L.popup().setLatLng(m.points[0]).setContent(box).openOn(map)
    if (!review) {
      box.querySelector('#linkMark').onclick = () => {
        map.closePopup()
        reply(m)
      }
      if (canEdit) {
        box.querySelector('#replace').onclick = () => begin(m.shape, m.n)
        box.querySelector('#retire').onclick = () => {
          map.closePopup()
          action({ kind: 'retire', ref: m.n })
        }
      }
    }
  }
  function draw() {
    draft.clearLayers()
    el('drawing').hidden = !mode
    el('tools').hidden = !!mode || review
    el('drawHelp').textContent = mode + ' · Tap map (' + points.length + ')'
    el('finish').disabled = points.length < ({ Area: 3, Boundary: 2 }[mode] || 1)
    for (const pt of points)
      L.circleMarker(pt, { radius: 5, color: '#152032', interactive: false }).addTo(draft)
    if (points.length > 1)
      (mode === 'Area' ? L.polygon : L.polyline)(points, { color: '#086c65', interactive: false }).addTo(
        draft,
      )
  }
  function begin(type, prev = 0) {
    if (review) return
    el('modal').close()
    show('geo')
    map.closePopup()
    points = []
    ref = prev
    mode = type
    draw()
  }
  function cancel() {
    mode = ''
    points = []
    ref = 0
    draw()
  }
  function add(pt) {
    if (!mode) return
    if (mode === 'My position' || mode === 'Incident') {
      action({ kind: mode === 'Incident' ? 'location' : 'position', point: pt, method: 'Manual' })
      cancel()
      return
    }
    if (mode === 'Point') points = []
    points.push(pt)
    draw()
    if (mode === 'Point') finish()
  }
  map.on('click', (e) => add([e.latlng.lat, e.latlng.lng]))
  function finish() {
    if (!points.length) return
    el('sheet').innerHTML =
      `<h2>Share ${mode.toLowerCase()}</h2><form id="markForm"><label>Label<input id="markName" maxlength="80" required placeholder="Tank 3 · no entry"></label><button class="primary">Share on map</button></form>`
    el('markName').value = s.marks[ref]?.label || ''
    el('markForm').onsubmit = (e) => {
      e.preventDefault()
      action({ kind: 'mark', shape: mode, label: el('markName').value, points, ref })
      el('modal').close()
      cancel()
    }
    el('modal').showModal()
    el('markName').focus()
  }
  el('cancel').onclick = cancel
  el('undo').onclick = () => {
    points.pop()
    draw()
  }
  el('finish').onclick = finish
  document.querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => begin(b.dataset.tool)))
  if (review) {
    el('locate').hidden = true
    el('tools').hidden = true
  }
  return { update, focus, fit, resize, begin, describe }
}
