// The picture a built game's menu stands on until its world is up, for a device that has not seen it yet: the game
// opened here, its world drawn once with nothing laid over it, kept beside it as first.jpg.
//   node src/first-look.js <built folder> [seconds at most]
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core')
const [, , dir, most = '240'] = process.argv, T0 = Date.now(), left = () => +most * 1000 - (Date.now() - T0)
setTimeout(() => { console.log('no first picture: too slow'); process.exit(0) }, +most * 1000)
const T = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.css': 'text/css' }
const srv = http.createServer((q, r) => { const f = path.join(dir, path.normalize(decodeURIComponent(q.url.split('?')[0])).replace(/\/$/, '/index.html')); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); r.end(e ? '' : d) }) })
await new Promise((ok) => srv.listen(0, ok))
try {
  const b = await chromium.launch({ args: ['--no-sandbox', '--enable-unsafe-webgpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--disable-vulkan-surface', '--use-vulkan=swiftshader', '--use-webgpu-adapter=swiftshader'] })
  const p = await (await b.newContext({ viewport: { width: 640, height: 296 }, hasTouch: true, isMobile: true })).newPage()
  await p.addInitScript(() => Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 }))
  await p.goto(`http://localhost:${srv.address().port}/?fresh`)
  const ask = (q) => Promise.race([p.evaluate(q).catch(() => null), new Promise((ok) => setTimeout(() => ok(null), 8000))])
  while (left() > 60000 && !(await ask('!!__porter?.renderer?.made && getComputedStyle(document.getElementById("view")).opacity > 0.99'))) await p.waitForTimeout(1500)
  // (read off the glass right after it is drawn: at any other time a drawn picture is gone from its canvas)
  const url = await p.evaluate(() => new Promise((ok) => {
    const R = __porter.renderer, f = R.frame; let n = 0
    R.frame = function (...a) { const r = f.apply(R, a); if (++n === 3) { R.frame = f; const v = document.getElementById('view'), c = document.createElement('canvas'), k = Math.min(1, 960 / v.width); c.width = v.width * k; c.height = v.height * k; c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); ok(c.toDataURL('image/jpeg', 0.78)) } return r }
  }))
  const shot = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
  if (shot.length < 6000) throw new Error('it is blank')
  fs.writeFileSync(path.join(dir, 'first.jpg'), shot)
  const page = path.join(dir, 'index.html')
  fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace(/<body(?: data-first="[^"]*")?>/, '<body data-first="./first.jpg">'))
  console.log(`first picture: ${Math.round(shot.length / 1024)} kB after ${Math.round((Date.now() - T0) / 1000)} s`)
} catch (e) { console.log('no first picture: ' + String(e?.message || e).split('\n')[0].slice(0, 160)) }
process.exit(0)
