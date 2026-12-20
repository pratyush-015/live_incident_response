import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const apiOrigin = 'https://relay-response-pd-7016.pastelraspberry32.chatgpt.site'
const out = 'dist/netlify'
mkdirSync(out + '/leaflet', { recursive: true })
// Only ship the browser client. Keep the simulator, database and tests off the public site.
for (const name of [
  'index.html',
  'app.js',
  'map.js',
  'model.js',
  'video.js',
  'styles.css',
  'plan.svg',
  'site.svg',
]) {
  const body = readFileSync('public/' + name, 'utf8')
    .replace(" · Sim'", " · Replay'")
    .replace("'Sim clip'", "'Replay'")
    .replace('Simulated aircraft', 'Shared flight replay')
  writeFileSync(out + '/' + name, body)
}
for (const name of ['leaflet.css', 'leaflet.js', 'leaflet.js.map', 'images']) {
  cpSync('node_modules/leaflet/dist/' + name, out + '/leaflet/' + name, { recursive: true })
}
copyFileSync('node_modules/leaflet/LICENSE', out + '/leaflet/LICENSE.txt')
// Keep the API on the page origin for the browser. Netlify proxies requests to Relay's Worker.
writeFileSync(out + '/_redirects', '/api/*  ' + apiOrigin + '/api/:splat  200\n')
writeFileSync(
  out + '/_headers',
  `/*
  Cache-Control: no-store
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Content-Security-Policy: default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://tile.openstreetmap.org; media-src 'self' data: blob:
`,
)
console.log('Netlify publish directory: ' + out)
