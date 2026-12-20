import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { build } from 'esbuild'
import './generate.mjs'

const contents = {}
for (const n of readdirSync('../public')) {
  const value = readFileSync('../public/' + n, 'utf8')
  contents['/' + n] = value
    .replace(" · Sim'", " · Replay'")
    .replace("'Sim clip'", "'Replay'")
    .replace('Simulated aircraft', 'Shared flight replay')
}
for (const n of ['leaflet.js', 'leaflet.css']) {
  contents['/leaflet/' + n] = readFileSync('../node_modules/leaflet/dist/' + n, 'utf8')
}
mkdirSync('media', { recursive: true })
const clips = {}
for (let i = 1; i <= 4; i++) {
  const target = 'media/' + i + '.webm'
  if (!existsSync(target))
    execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-i',
      '../build/samples/sample-' + i + '.mp4',
      '-t',
      '10',
      '-vf',
      'scale=416:-2,fps=12',
      '-c:v',
      'libvpx',
      '-threads',
      '2',
      '-quality',
      'realtime',
      '-cpu-used',
      '6',
      '-b:v',
      '150k',
      '-an',
      target,
    ])
  clips['drone-' + i] = readFileSync(target).toString('base64')
}
mkdirSync('dist/server', { recursive: true })
await build({
  entryPoints: ['worker.js'],
  bundle: true,
  format: 'esm',
  minify: true,
  target: 'es2022',
  outfile: 'dist/server/index.js',
  define: { ASSETS: JSON.stringify(contents), CLIPS: JSON.stringify(clips) },
})
writeFileSync(
  'dist/server/wrangler.json',
  JSON.stringify({
    name: 'relay',
    main: 'index.js',
    compatibility_date: '2026-04-01',
    d1_databases: [
      { binding: 'DB', database_name: 'local', database_id: '00000000-0000-4000-8000-000000000000' },
    ],
  }),
)
