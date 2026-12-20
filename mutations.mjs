import { readFileSync, existsSync } from 'node:fs'
export const variants = {
  layout: ['styles.css', '/* phone */', '#room nav button{min-height:0;height:29px;align-self:center;padding:2px}'],
  map: ['model.js', 'return point\n', 'return [point[0]+0.0012,point[1]]\n'],
  camera: [
    'model.js',
    'return stateOf(last, now, connected, enabled)',
    "return enabled&&connected&&last?'Live':stateOf(last,now,connected,enabled)",
  ],
  repeat: ['model.js', 's.feed.push(e)', "s.feed.push(e); if(e.kind==='message')s.feed.push(e)"],
  archive: [
    'model.js',
    'history.push(...part.events)',
    "history.push(...part.events.filter(e=>e.kind!=='ack'))",
  ],
  telemetry: [
    'model.js',
    'const item = p?.data?.[key]',
    "const item=p?.data?.[key];if(item&&key==='battery'&&viewer&&p.connected)return 'Live'",
  ],
}
export function serve(name) {
  const source = readFileSync('public/' + name, 'utf8')
  if (process.env.LAB !== '1' || !existsSync('.variant')) return source
  return readFileSync('.variant', 'utf8')
    .trim()
    .split(',')
    .reduce((raw, k) => {
      const [file, from, to] = variants[k] || []
      return name === file ? raw.replace(from, to) : raw
    }, source)
}
