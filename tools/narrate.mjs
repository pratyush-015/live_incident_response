import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'

const html = readFileSync(new URL('./Record-your-voice.html', import.meta.url))
createServer((req, res) => {
  if (req.url !== '/' || req.method !== 'GET') {
    res.writeHead(404).end()
    return
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(html)
}).listen(3912, '127.0.0.1', () => console.log('Recorder · http://127.0.0.1:3912'))
