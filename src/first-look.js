// The picture a built game's menu stands on until its world is up, for a device that has not seen it yet: the game
// opened here, its world drawn once with nothing laid over it, kept beside it as first.jpg.
//   node src/first-look.js <built folder> [seconds at most]
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import os from 'node:os'
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core')
const [, , dir, most = '420'] = process.argv, T0 = Date.now(), left = () => +most * 1000 - (Date.now() - T0)
setTimeout(() => finish(), +most * 1000)
const T = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.css': 'text/css' }
const srv = http.createServer((q, r) => { const f = path.join(dir, path.normalize(decodeURIComponent(q.url.split('?')[0])).replace(/\/$/, '/index.html')); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); r.end(e ? '' : d) }) })
await new Promise((ok) => srv.listen(0, ok))
const said = []
let shot = null
// (what there is when it ends, or when the time is up)
function finish() {
  if (shot) {
    fs.writeFileSync(path.join(dir, 'first.jpg'), shot)
    const page = path.join(dir, 'index.html')
    fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace(/<body(?: data-first="[^"]*")?>/, '<body data-first="./first.jpg">'))
  }
  console.log(`${shot ? `first picture: ${Math.round(shot.length / 1024)} kB` : 'no first picture'} after ${Math.round((Date.now() - T0) / 1000)} s: ${said.map((x) => [x].flat().join(' ')).join(' | ')}`)
  process.exit(0)
}
// opened as a phone first; where that takes the drawing down with it (a machine without a card can run out), as a small window
async function open(way, most) {
  const until = Date.now() + most, left = () => until - Date.now(), seen = [`${way.touch ? 'phone' : 'window'} ${way.w}${way.plain ? ' plain' : ''}`]
  said.push(seen)
  const b = await chromium.launch({ ...(way.whole ? { channel: 'chromium' } : {}), logger: { isEnabled: (n) => n === 'browser', log: (n, how, m) => { if (/gpu.process|exit_code|out of memory|OOM|watchdog|SIG[A-Z]{3}|FATAL|Check failed/i.test(m) && !/<launching>|--no-sandbox/.test(m) && seen.length < 30) seen.push('[' + String(m).replace(/.*?\]\s*/, '').slice(0, 160) + ']') } }, args: ['--enable-logging=stderr', '--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu-watchdog', '--enable-unsafe-webgpu', ...(way.args || ['--use-angle=vulkan', '--enable-features=Vulkan', '--disable-vulkan-surface', '--use-vulkan=swiftshader']), '--use-webgpu-adapter=swiftshader'] })
  const p = await (await b.newContext({ viewport: { width: way.w, height: way.h }, ...(way.touch ? { hasTouch: true, isMobile: true } : {}) })).newPage()
  p.on('console', (m) => { const l = /gpu lost.{0,160}/i.exec(m.text()); if (l) seen.push(`at ${Math.round((Date.now() - T0) / 1000)} s ${l[0]}, ${Math.round(os.freemem() / 1048576)} MB free`) }); p.on('crash', () => seen.push('the page died'))
  // (plain: nothing of the page is touched, and the browser's own screenshot is the picture)
  if (!way.plain) await p.addInitScript((touch) => {
    if (touch) Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 })
    // (drawn without a card, a picture takes long: the next is begun once the last is done, or they queue up for minutes)
    let queue = null
    // (what is drawn is never handed to the browser to show, only copied from: showing it is what fails without a card)
    let glass = null, tex = null
    GPUCanvasContext.prototype.configure = function (c) { glass = c; globalThis.__glass = { ctx: this, ...c } }
    GPUCanvasContext.prototype.getCurrentTexture = function () {
      const { width, height } = this.canvas
      if (!tex || tex.width !== width || tex.height !== height) { tex?.destroy(); tex = glass.device.createTexture({ size: [width, height], format: glass.format, viewFormats: glass.viewFormats || [], usage: (glass.usage ?? 16) | 1 }) }
      return tex
    }
    const D = GPUAdapter.prototype.requestDevice, raf = requestAnimationFrame.bind(globalThis)
    GPUAdapter.prototype.requestDevice = async function (...a) { const d = await D.apply(this, a); queue = d.queue; return d }
    globalThis.requestAnimationFrame = (f) => { if (!queue) return raf(f); queue.onSubmittedWorkDone().then(() => raf(f), () => raf(f)); return 0 }
  }, way.touch)
  await p.goto(`http://localhost:${srv.address().port}/?fresh`)
  const ask = (q, ms = 8000) => Promise.race([p.evaluate(q).catch(() => null), new Promise((ok) => setTimeout(() => ok(null), ms))])
  let state = null, best = 0
  // (all the making a picture can take, here: nobody is waiting on this menu to be smooth)
  const how = () => ask('(()=>{const R=globalThis.__porter?.renderer;if(!R)return null;if(!R.__f){R.__f=1;R.calm=false;Object.defineProperty(R,"calm",{set(){},get(){return false}})}return[!!R.made,R.stats?.draws|0,+getComputedStyle(document.getElementById("view")).opacity]})()', 20000)
  while (left() > 40000) { state = (await how()) || state; if (state?.[2] > 0.99) break; await p.waitForTimeout(1000) }
  // The picture is copied out of the texture it was drawn in, right after it is drawn; how many colours it has tells
  // whether there is one. (Not by way of the canvas or a screenshot: without a card these come out empty, or never)
  const look = () => ask(() => new Promise((ok) => {
    const R = __porter.renderer, f = R.frame
    R.frame = function (...a) {
      const r = f.apply(R, a)
      R.frame = f
      ;(async () => {
        const { ctx, device, format } = __glass, t = ctx.getCurrentTexture(), w = t.width, h = t.height, row = Math.ceil(w * 4 / 256) * 256
        const buf = device.createBuffer({ size: row * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), e = device.createCommandEncoder()
        e.copyTextureToBuffer({ texture: t }, { buffer: buf, bytesPerRow: row }, [w, h]); device.queue.submit([e.finish()])
        await buf.mapAsync(GPUMapMode.READ)
        const px = new Uint8Array(buf.getMappedRange()), c = document.createElement('canvas'), g = c.getContext('2d'), im = (c.width = w, c.height = h, g.createImageData(w, h)), s = new Set(), sw = format.startsWith('bgra')
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * row + x * 4, o = (y * w + x) * 4; im.data[o] = px[i + (sw ? 2 : 0)]; im.data[o + 1] = px[i + 1]; im.data[o + 2] = px[i + (sw ? 0 : 2)]; im.data[o + 3] = 255; if (!(x & 3)) s.add((im.data[o] >> 4) * 256 + (im.data[o + 1] >> 4) * 16 + (im.data[o + 2] >> 4)) }
        g.putImageData(im, 0, 0); ok([s.size, c.toDataURL('image/jpeg', 0.78)])
      })().catch((e) => ok([0, '', String(e?.message || e).slice(0, 80)]))
      return r
    }
  }), Math.min(shot ? 30000 : 90000, left() - 3000))
  // (the first good one is kept at once; then the fullest, until all of the place is made or half the time is gone)
  if (way.plain) while (left() > 50000 && !state?.[0]) { await p.waitForTimeout(1500); state = (await how()) || state }
  while (!way.plain && left() > 12000) {
    const all = state?.[0], r = await look(); seen.push(r ? r[2] || r[0] : 'slow')
    if (r && r[0] > 25 && r[1].length >= best) { best = r[1].length; shot = Buffer.from(r[1].slice(r[1].indexOf(',') + 1), 'base64') }
    if (shot && (all || left() < most / 2)) break
    if (r?.[2]) break // (its card is gone: it will not come back)
    await p.waitForTimeout(3000); state = (await how()) || state
  }
  if (!shot) { // as the browser itself shows it, then
    await ask(() => { document.head.append(Object.assign(document.createElement('style'), { textContent: '#boxes,#status,#last,#render-problem{display:none!important}' })) })
    const by = await p.screenshot({ type: 'jpeg', quality: 78, timeout: Math.max(5000, Math.min(45000, left())) }).catch(() => null)
    seen.push(by ? `screenshot ${by.length}` : 'no screenshot'); if (by?.length > 6000) shot = by
  }
  seen.push(JSON.stringify(state))
  await Promise.race([b.close(), new Promise((ok) => setTimeout(ok, 5000))])
}
const ways = [{ touch: true, w: 560, h: 260 }, { plain: true, w: 480, h: 222 }, { plain: true, w: 320, h: 180 }]
for (let i = 0; i < ways.length && !shot; i++) await open(ways[i], (left() - 8000) / (ways.length - i)).catch((e) => said.push(String(e?.message || e).split('\n')[0].slice(0, 90)))
finish()
