import { videoState } from './model.js'
export function camera(video, ticket) {
  let peer,
    active = '',
    last = 0,
    born = 0,
    version = 0,
    loading = false,
    callback,
    timer,
    resource,
    controller
  function release(clear = true) {
    version++
    loading = false
    controller?.abort()
    if (resource) fetch(resource, { method: 'DELETE' }).catch(() => {})
    resource = null
    peer?.close()
    peer = null
    if (callback) video.cancelVideoFrameCallback?.(callback)
    clearInterval(timer)
    if (clear) {
      video.pause()
      video.srcObject = null
      video.removeAttribute('src')
      video.load()
      last = born = 0
      active = ''
    }
  }
  function watch(v) {
    if (video.requestVideoFrameCallback) {
      const next = () => {
        if (version !== v) return
        last = Date.now()
        callback = video.requestVideoFrameCallback(next)
      }
      callback = video.requestVideoFrameCallback(next)
    } else {
      let prev = video.currentTime
      timer = setInterval(() => {
        if (video.readyState >= 2 && prev !== video.currentTime) {
          last = Date.now()
          prev = video.currentTime
        }
      }, 300)
    }
  }
  async function open(p) {
    release(false)
    const v = version
    born = Date.now()
    loading = true
    controller = new AbortController()
    try {
      if (p.stream === 'sample') {
        const { path } = await ticket(p.id)
        if (v !== version) return
        video.srcObject = null
        video.loop = true
        video.src = path
        watch(v)
        await video.play()
      } else {
        const pc = (peer = new RTCPeerConnection({ iceServers: [] }))
        pc.addTransceiver('video', { direction: 'recvonly' })
        pc.ontrack = (e) => {
          if (v !== version) return
          video.srcObject = e.streams[0] || new MediaStream([e.track])
          watch(v)
          video.play().catch(() => {})
        }
        await pc.setLocalDescription(await pc.createOffer())
        if (pc.iceGatheringState !== 'complete')
          await new Promise((ok) => {
            pc.onicegatheringstatechange = () => {
              if (pc.iceGatheringState === 'complete') ok()
            }
            setTimeout(ok, 1500)
          })
        if (v !== version) return
        const answer = await fetch(p.whep, {
          method: 'POST',
          headers: { 'Content-Type': 'application/sdp' },
          body: pc.localDescription.sdp,
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        })
        if (!answer.ok || v !== version) return
        const location = answer.headers.get('location')
        if (location && new URL(location, p.whep).origin === new URL(p.whep).origin)
          resource = new URL(location, p.whep).href
        await pc.setRemoteDescription({ type: 'answer', sdp: await answer.text() })
      }
    } catch {
    } finally {
      if (version === v) loading = false
    }
  }
  function update(p, show, connected) {
    if (!show || !p?.enabled || p.removed || active !== p.id) {
      if (active) release()
      if (!show || !p?.enabled || p.removed) return { status: 'Unavailable', age: null }
      active = p.id
    }
    const now = Date.now()
    if (!connected || p.frozen) {
      if (!video.paused) video.pause()
    } else if (!loading) {
      if (
        !born ||
        (now - born > 5500 && (!last || now - last > 4200)) ||
        (p.stream === 'sample' && now - born > 530000)
      )
        open(p)
      else if (video.paused && (video.srcObject || video.hasAttribute('src'))) video.play().catch(() => {})
    }
    return {
      status: videoState(last, now, true, connected),
      age: last ? Math.floor((now - last) / 1000) : null,
    }
  }
  return { update, release }
}
