// The picture a built game's menu stands on until its world is up, for a device that has not seen it yet: the game
// opened here, its world drawn once with nothing laid over it, kept beside it as first.jpg.
//   node src/first-look.js <built folder> [seconds at most]
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core')
const [, , dir, most = '420'] = process.argv, T0 = Date.now(), left = () => +most * 1000 - (Date.now() - T0)
setTimeout(() => { console.log('no first picture: too slow'); process.exit(0) }, +most * 1000)
const T = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.css': 'text/css' }
const srv = http.createServer((q, r) => { const f = path.join(dir, path.normalize(decodeURIComponent(q.url.split('?')[0])).replace(/\/$/, '/index.html')); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); r.end(e ? '' : d) }) })
await new Promise((ok) => srv.listen(0, ok))
try {
  const b = await chromium.launch({ args: ['--no-sandbox', '--enable-unsafe-webgpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--disable-vulkan-surface', '--use-vulkan=swiftshader', '--use-webgpu-adapter=swiftshader'] })
  const p = await (await b.newContext({ viewport: { width: 560, height: 260 }, hasTouch: true, isMobile: true })).newPage()
  await p.addInitScript(() => {
    Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 })
    // (drawn without a card, a picture takes long: the next is begun once the last is done, or they queue up for minutes)
    let queue = null
    const conf = GPUCanvasContext.prototype.configure
    GPUCanvasContext.prototype.configure = function (c) { globalThis.__glass = { ctx: this, ...c }; return conf.call(this, { ...c, usage: (c.usage ?? 16) | 1 }) } // (its texture may be copied from)
    const D = GPUAdapter.prototype.requestDevice, raf = requestAnimationFrame.bind(globalThis)
    GPUAdapter.prototype.requestDevice = async function (...a) { const d = await D.apply(this, a); queue = d.queue; return d }
    globalThis.requestAnimationFrame = (f) => { if (!queue) return raf(f); queue.onSubmittedWorkDone().then(() => raf(f), () => raf(f)); return 0 }
  })
  await p.goto(`http://localhost:${srv.address().port}/?fresh`)
  const ask = (q, ms = 8000) => Promise.race([p.evaluate(q).catch(() => null), new Promise((ok) => setTimeout(() => ok(null), ms))])
  let state = null, shot = null, best = 0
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
  const seen = []
  while (left() > 12000) {
    const all = state?.[0], r = await look(); seen.push(r ? r[2] || r[0] : 'slow')
    if (r && r[0] > 25 && r[1].length >= best) { best = r[1].length; shot = Buffer.from(r[1].slice(r[1].indexOf(',') + 1), 'base64') }
    if (shot && (all || left() < +most * 500)) break
    await p.waitForTimeout(3000); state = (await how()) || state
  }
  if (!shot) throw new Error(`it is blank (${JSON.stringify(state)}, colours ${seen.join(' ')})`)
  fs.writeFileSync(path.join(dir, 'first.jpg'), shot)
  const page = path.join(dir, 'index.html')
  fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace(/<body(?: data-first="[^"]*")?>/, '<body data-first="./first.jpg">'))
  console.log(`first picture: ${Math.round(shot.length / 1024)} kB after ${Math.round((Date.now() - T0) / 1000)} s, colours ${seen.join(' ')}, ${JSON.stringify(state)}`)
} catch (e) { console.log('no first picture: ' + String(e?.message || e).split('\n')[0].slice(0, 160)) }
process.exit(0)
