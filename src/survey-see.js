// One built game opened in a browser for the survey: what its shaders and page said, the game's own names masked.
//   node src/survey-see.js <game> <built folder>
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core')
const [, , game, dir] = process.argv
const props = new Set(), visit = (d, at) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name.startsWith('.')) continue; if (e.isDirectory()) visit(path.join(d, e.name), at + e.name + '_'); else if (e.name.endsWith('.js')) props.add(at + e.name.slice(0, -3)) } }
visit(game, '')
const WORDS = new Set('Invalid PipelineLayout BindGroupLayout BindGroup ShaderModule RenderPipeline ComputePipeline Buffer Texture unlabeled due previous storage buffers uniform limit maximum exceeds per stage visibility binding bindings entry point location fn let var const return struct if else for loop switch true false discard unresolved call target value identifier type function cannot be no matching to operator argument expected got found in for and or not the a an of shader overlay mesh compile error invalid too many few arguments constructor missing attribute duplicate redeclaration declaration declared recursive cyclic dependency fallback post sky land ground textures surfaces undefined null is reading properties read struct member swizzle must have assign vertex fragment keep load Load failed could start stopped by as with from entry point resource binding buffers limit exceeds maximum per stage storage buffer texture sampler bind group layout pipeline validation while calling Device create Render Pipeline Async'.split(' '))
const ENGINE = new Set(fs.readFileSync(new URL('../runtime/web/render/wgsl.js', import.meta.url), 'utf8').match(/[A-Za-z_]\w*/g))
const hide = (n) => (WORDS.has(n) || ENGINE.has(n) || /^(vec|mat|f32|i32|u32|array|ptr|avatar|motion|bone|light|shadow|surface|camera|fog|texture|land|sky|portal|water|sdf|abstract)/i.test(n) ? n : '_')
for (const d of ['runtime', 'runtime/web/render', 'runtime/lib', 'runtime/lib/avatar', 'runtime/lib/motion', 'web']) for (const f of fs.readdirSync(new URL('../' + d + '/', import.meta.url))) if (f.endsWith('.js')) for (const n of fs.readFileSync(new URL('../' + d + '/' + f, import.meta.url), 'utf8').match(/[A-Za-z_]\w*/g)) ENGINE.add(n)
const own = (n) => [...props].some((p) => n === p || n.startsWith(p + '_'))
// a name nothing gives is told by its hash: a library's can be found by it, a game's own stays unread
const tag = (n) => (hide(n) !== '_' ? n : '#' + createHash('sha1').update(n).digest('hex').slice(0, 8))
const mask = (t) => String(t).slice(0, 420).replace(/(?:unresolved [\w ]+|undeclared identifier) '(\w+)'/g, (m, n) => m.replace(/'\w+'/, own(n) ? "'(a field)'" : `'\u0001${n}\u0001'`)).replace(/\u0001\w+\u0001|[A-Za-z_]\w*/g, (n) => (n[0] === '\u0001' ? tag(n.slice(1, -1)) : hide(n)))
const T = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.png': 'image/png', '.css': 'text/css' }
const srv = http.createServer((q, r) => { const f = path.join(dir, path.normalize(decodeURIComponent(q.url.split('?')[0])).replace(/\/$/, '/index.html')); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); r.end(e ? '' : d) }) })
await new Promise((ok) => srv.listen(0, ok))
// (which way of showing a picture without a card lasts differs from machine to machine)
const b = await chromium.launch({ ...(process.env.CHROME ? { channel: 'chrome' } : {}), args: ['--no-sandbox', '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-webgpu-adapter=swiftshader', ...(process.env.GITHUB_ACTIONS ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=vulkan', '--disable-vulkan-surface'])] })
const p = await b.newPage({ viewport: { width: 320, height: 180 } }), said = new Set()
// where a page's error was thrown: that stretch of the built page, its names masked
const place = (stack) => (String(stack).match(/https?:\/\/[^\s)]+:\d+:\d+/g) || []).slice(0, 3).map((u) => { const m = /\/([^/?]+\.js)[^:]*:(\d+):(\d+)$/.exec(u), f = m && [path.join(dir, 'assets', m[1]), path.join(dir, m[1])].find((x) => fs.existsSync(x)); return f ? ' <= ' + mask((fs.readFileSync(f, 'utf8').split('\n')[m[2] - 1] || '').slice(Math.max(0, m[3] - 70), +m[3] + 50).replace(/(["'`])(?:(?!\1).)*\1/g, "''")) : '' }).join('')
p.on('pageerror', (e) => said.add('page: ' + mask(e.message) + place(e.stack)))
p.on('console', (m) => { const t = m.text(), lib = /no library module (lib\/[\w/]+)/.exec(t); if (lib) { said.add('nothing gives the module ' + lib[1]); return } if (/gpu lost/i.test(t)) said.add('the drawing was lost: ' + t.replace(/.*gpu lost/i, '').slice(0, 60)); if (/^porter: |validation|WebGPU|GPUValidation/i.test(t) && !/parsing WGSL|experimental/.test(t)) said.add(mask(t)) })
await p.goto(`http://localhost:${srv.address().port}/?fresh`, { waitUntil: 'load' }).catch((e) => said.add('load: ' + e.message.split('\n')[0].slice(0, 80)))
let s = null
for (let i = 0; i < 60 && !(s?.draws !== undefined); i++) { await p.waitForTimeout(1500); s = await Promise.race([p.evaluate('(()=>{const r=globalThis.__porter?.renderer;return r?{...r.stats,problems:r.problems}:null})()').catch(() => null), new Promise((ok) => setTimeout(() => ok(s), 8000))]) }
// (its shapes are made over some pictures: counted once they stand, or after a while)
for (let i = 0; s && i < 25; i++) { const q = await Promise.race([p.evaluate('(()=>{const r=globalThis.__porter?.renderer;return r?{...r.stats,problems:r.problems,made:r.made}:null})()').catch(() => null), new Promise((ok) => setTimeout(() => ok(null), 4000))]); if (q) s = q; if (q?.made) break; await p.waitForTimeout(1000) }
for (const [f, m] of s?.problems || []) said.add((/^(sky|post|textures|surfaces|land|lib|avatar|geometry)/.test(f) ? f.split('/')[0] : 'a part') + ': ' + mask(m))
for (const n of s?.stubbed || []) if (!own(n)) said.add('nothing gives ' + tag(n))
// whether there is a picture at all: how many colours it has, and how much of it is one flat colour. Numbers only.
let look = ''
if (s) try { for (let turn = 0; turn < 3 && (!turn || / BLANK/.test(look)); turn++) {
  await p.waitForTimeout(turn ? 9000 : 3000)
  const shot = (await p.screenshot({ timeout: 45000 })).toString('base64'), q = await b.newPage()
  const [n, most] = await q.evaluate(async (d) => { const i = new Image(); i.src = 'data:image/png;base64,' + d; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); const a = g.getImageData(0, 0, c.width, c.height).data, m = new Map(); for (let k = 0; k < a.length; k += 4) { const h = (a[k] >> 4 << 8) | (a[k + 1] >> 4 << 4) | (a[k + 2] >> 4); m.set(h, (m.get(h) || 0) + 1) } return [m.size, Math.max(...m.values()) / (a.length / 4)] }, shot)
  look = `, ${n} colours, ${Math.round(most * 100)}% one` + (n < 4 || most > 0.985 ? ' BLANK' : '') + (turn ? ` (look ${turn + 1})` : '')
  await q.close() }
} catch { look = ', not looked at' }
console.log('SEEN ' + (s ? `${s.draws ?? 'no'} draws, ${s.parts ?? 0} parts, ${s.fallbacks ?? 0} fallen back` + look : 'no picture' + ((await p.evaluate(() => { const P = globalThis.__porter; return !P ? ', not begun' : P.renderer ? ', still making it' : `, still at ${P.stage}, ${P.making || 0} shaders` }).catch(() => ', busy')))))
for (const l of [...said].slice(0, 40)) console.log('SAID ' + l.replace(/\s+/g, ' ').slice(0, 600))
process.exit(0)
