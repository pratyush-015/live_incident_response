import { execFileSync as run } from 'node:child_process'
import { existsSync, cpSync, mkdirSync } from 'node:fs'
import { build } from 'esbuild'
import { resolve } from 'node:path'
const pin = '16db625db9c954d709acf5b25d4c24bb8c8e6eb1'
const git = (...args) => run('git', args, { encoding: 'utf8' }).trim()
if (!existsSync('starter')) {
  git('init', 'starter')
  git(
    '-C',
    'starter',
    'fetch',
    '--depth=1',
    'https://github.com/FlytBaseAILabs/flytbase-ahc-swe-qa-hackathon.git',
    pin,
  )
  git('-C', 'starter', 'checkout', '--detach', 'FETCH_HEAD')
}
if (git('-C', 'starter', 'rev-parse', 'HEAD') !== pin) throw Error('Expected starter revision ' + pin)
mkdirSync('build', { recursive: true })
await build({
  stdin: {
    contents: `
export {createApp} from "./starter/backend/src/app.ts"
export {World} from "./starter/simulator/src/world.ts"
export {Publisher} from "./starter/simulator/src/publisher.ts"
export {createControlServer} from "./starter/simulator/src/control-server.ts"`,
    loader: 'ts',
    resolveDir: process.cwd(),
  },
  alias: { '@cockpit/protocol': resolve('starter/protocol/src/index.ts') },
  external: ['express', 'cors', 'socket.io', 'socket.io-client'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: 'build/lib/kit.mjs',
})
cpSync('starter/backend/public', 'build/public', { recursive: true })
cpSync('starter/video/samples', 'build/samples', { recursive: true })
for (let i = 1; i <= 4; i++) {
  const path = 'build/samples/sample-' + i
  if (!existsSync(path + '.webm'))
    run('ffmpeg', [
      '-loglevel',
      'error',
      '-y',
      '-i',
      path + '.mp4',
      '-vf',
      'scale=640:-2,fps=15',
      '-threads',
      '3',
      '-c:v',
      'libvpx',
      '-quality',
      'realtime',
      '-cpu-used',
      '6',
      '-b:v',
      '540k',
      '-an',
      path + '.webm',
    ])
}
console.log('Prepared FlytBase ' + pin)
