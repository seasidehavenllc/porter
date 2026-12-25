// What the account's games ask of the engine, added up: which library names, globals, jobs and drawing exports,
// each with how many games use it, and how each game fares when run without a screen. No game is named and no
// code of one is printed (the log may be public): games are g1, g2, ... and an error is told by its kind.
//   node src/survey.js            (SPAWN_TOKEN)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import * as acorn from 'acorn'
import * as walk from 'acorn-walk'
import YAML from 'yaml'
import { fetchAssets, cachePath, storeNames } from './assets.js'
import { readGlb, makeModel } from '../runtime/models.js'
import { spawnAccount, gameList, cloneGame } from './spawn.js'

const HERE = path.dirname(fileURLToPath(import.meta.url)), LIB = path.join(HERE, '../runtime/lib')
const GLOBALS = new Set(['having', 'changed', 'near', 'spawn', 'destroy', 'gone', 'watch', 'time', 'on', 'me', 'room', 'pointer', 'pointers', 'canvas', 'mainCamera', 'detail', 'gpu', 'files', 'page', 'chat', 'storage', 'game', 'intersecting', 'open', 'haptic'])
const DRAW = /^(mesh|model|shader|vertexCount|instances|instanceAttributes|attributes|indexBuffer|bounds|pipeline|textures|surfaces|buffers|passes|chunkSize|lodBias|detailRange|pointerEvents|job|local|server)$|_(mesh|shader)$/
const libFiles = new Set()
{ const visit = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? visit(path.join(d, e.name)) : libFiles.add(path.relative(LIB, path.join(d, e.name)).replace(/\.js$/, '')) }; visit(LIB) }

const uses = new Map() // kind -> name -> set of games
const note = (kind, name, g) => { let m = uses.get(kind); if (!m) uses.set(kind, (m = new Map())); let s = m.get(name); if (!s) m.set(name, (s = new Set())); s.add(g) }

export function look(root, g) {
  const own = { js: 0, ejected: 0, yml: 0 }
  const texts = []
  const visit = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name.startsWith('.') || ['node_modules', 'standalone'].includes(e.name)) continue
    const p = path.join(d, e.name)
    if (e.isDirectory()) { visit(p); continue }
    if (/\.ya?ml$/.test(p)) { own.yml++; texts.push(fs.readFileSync(p, 'utf8')); if (d !== root) note('has', 'yml in a folder', g); continue }
    if (!/\.m?js$/.test(p)) { note('files', path.extname(p) || 'none', g); continue }
    const src = fs.readFileSync(p, 'utf8')
    if (/ejected from library\//.test(src.slice(0, 600))) { own.ejected++; note('ejected', path.relative(root, p).split(path.sep)[0], g); continue }
    own.js++; texts.push(src)
    let ast; try { ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module' }) } catch { note('has', 'a file that does not parse', g); continue }
    for (const n of ast.body) {
      if (n.source?.value?.startsWith?.('lib/')) for (const s of n.specifiers || []) note('lib', n.source.value + ' ' + (s.imported?.name || s.local?.name || '*').replace(/^\w+$/, (x) => (s.type === 'ImportNamespaceSpecifier' ? '*' : x)), g)
      if (n.type === 'ExportNamedDeclaration') for (const d of n.declaration?.declarations || (n.declaration?.id ? [n.declaration] : [])) if (d.id?.name && DRAW.test(d.id.name)) {
        note('export', d.id.name.replace(/^.*_(mesh|shader)$/, '*_$1'), g)
        if (d.id.name === 'job') for (const q of d.init?.properties || []) note('job', q.key?.name || q.key?.value, g)
        if (d.id.name === 'mesh' && d.init?.type === 'Literal') note('has', 'mesh as a path ' + path.extname(String(d.init.value)), g)
      }
    }
    walk.simple(ast, { MemberExpression(n) {
      const a = n.object?.name, b = n.property?.name
      if (GLOBALS.has(a) && !n.computed && !['pointer', 'time', 'canvas', 'mainCamera'].includes(a)) note('global', a + '.' + b, g)
      if (['m', 'g', 'b'].includes(a) && !n.computed) note('builder', b, g)
    }, CallExpression(n) { if (GLOBALS.has(n.callee?.name)) note('call', n.callee.name + (n.callee.name === 'on' && n.arguments[0]?.type === 'Literal' ? ' ' + n.arguments[0].value : ''), g) } })
  } }
  visit(root)
  const all = texts.join('\n')
  for (const m of all.matchAll(/\b((?:physics|motion|avatar|light|sound|fx|land|shape|water|portal|way|sky|curve|home|hands|geometry|boxes)\/[a-z]+)\s*['"]?\]?\s*[:.]/g)) note('property', m[1], g)
  try { for (const t of YAML.parse(fs.readFileSync(path.join(root, 'world.yml'), 'utf8'))?.tools || []) if (/lib\//.test(t)) note('tool', String(t).replace(/^later\s+/, ''), g) } catch { note('has', 'no world.yml that reads', g) }
  if (/camera:\s*(\{[^}]*\b)?(fov:\s*)?0\b/.test(all)) note('has', 'flat camera', g)
  if (/cdn\/[^'"`\s]+\.glb|\.glb\b/.test(all)) note('has', '.glb', g)
  return own
}

const HOME = path.join(HERE, '..')
const child = (args, more, ms) => new Promise((ok) => {
  const env = { ...process.env, ...more }; for (const k in env) if (/TOKEN|KEY|SECRET/i.test(k)) delete env[k]
  const p = spawn(process.execPath, args, { cwd: HOME, env }); let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d))
  const t = setTimeout(() => p.kill('SIGKILL'), ms); p.on('close', (code) => { clearTimeout(t); ok({ code, out }) })
})
// what the store's models are made of: kinds and counts, no names
async function models(dir, g) {
  if (!storeNames(dir).some((n) => n.endsWith('.glb'))) return
  await fetchAssets(dir, { log() {}, only: /\.glb$/ }).catch(() => note('models', 'could not be fetched', g))
  for (const n of storeNames(dir).filter((x) => x.endsWith('.glb'))) {
    const f = path.join(cachePath(dir), n); if (!fs.existsSync(f)) { note('models', 'one is missing', g); continue }
    try {
      const b = fs.readFileSync(f), ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), j = readGlb(ab).json || readGlb(ab).j || {}
      for (const x of j.extensionsUsed || []) note('models', 'uses ' + x, g)
      for (const x of j.images || []) note('models', 'pictures ' + (x.mimeType || 'by address'), g)
      note('models', `${(j.skins || []).length ? 'skinned' : 'still'}, ${(j.animations || []).length ? 'with clips' : 'no clips'}`, g)
      const M = makeModel(n, ab); note('models', M.parts.length ? 'read' : 'read, and empty', g)
    } catch (e) { note('models', 'not read: ' + String(e.message).slice(0, 80), g) }
  }
}
// how a game's own drawing passes are asked for, every name of its own masked
const KEYS = new Set('export const passes label shader target camera count times pipeline stencilReference blendConstant fn vec4f vec3f vec2f Pixel VertexOutput Row u32 i32 f32 bool out at rotation fov size resolution clip having view uv px layer return let var surface display fragment sky fog null true false textureLoad textureSample'.split(' '))
function passes(dir, g) {
  const visit = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name.startsWith('.')) continue; const f = path.join(d, e.name); if (e.isDirectory()) visit(f); else if (e.name.endsWith('.js')) {
    const t = fs.readFileSync(f, 'utf8'); if (/ejected from library\//.test(t.slice(0, 600))) continue
    const i = t.search(/export\s+const\s+passes\b/); if (i >= 0) note('passes', t.slice(i, i + 900).replace(/\/\/.*$/gm, '').replace(/\s+/g, ' ').replace(/[A-Za-z_]\w*/g, (n) => (KEYS.has(n) ? n : '_')).slice(0, 500), g)
  } } }
  visit(dir)
}
const run = (root) => new Promise((ok) => {
  const env = { ...process.env }; for (const k in env) if (/TOKEN|KEY|SECRET/i.test(k)) delete env[k]
  const p = spawn(process.execPath, ['--import', './runtime/register.js', 'src/survey-run.js', root, '4'], { cwd: path.join(HERE, '..'), env })
  let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d))
  const t = setTimeout(() => p.kill('SIGKILL'), 60000)
  p.on('close', (code) => { clearTimeout(t); ok({ code, out }) })
})
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const me = await spawnAccount(), games = gameList(me).filter((w) => w.portable), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'survey-'))
  // SHARD "2/6": the second of six machines, each with its share of the games
  const [part, of] = (process.env.SHARD || '1/1').split('/').map(Number)
  const jobs = games.map((w, i) => ({ w, g: 'g' + (i + 1), dir: path.join(tmp, 'g' + (i + 1)) })).filter((_, i) => i % of === part - 1), lines = []
  await Promise.all([0, 1, 2, 3].map(async () => { for (let j; (j = jobs.shift());) {
    try { cloneGame(me, j.w.address, j.dir); passes(j.dir, j.g) } catch { lines.push([j.g, 'could not be fetched']); continue }
    const own = look(j.dir, j.g), r = await run(j.dir)
    const errs = r.out.split('\n').filter((l) => l.startsWith('ERR ')).map((l) => l.slice(4))
    lines.push([j.g, `${own.js} js, ${own.ejected} ejected, ${own.yml} yml; ${r.code === 0 ? 'ran to the end' : 'stopped (' + r.code + ')'}; errors ${errs.length}`])
    const how = /^TIMES (.+)$/m.exec(r.out)?.[1]
    if (how) note('errors', j.g + ' had them: ' + how, j.g)
    for (const e of errs) note('errors', e, j.g)
  } }))
  // each built, one after another (vite keeps one cache), and opened in a browser three at a time
  if (process.env.SEE || process.env.CHROME) {
    const built = [], going = new Set()
    for (const g of games.map((_, i) => 'g' + (i + 1))) {
      const dir = path.join(tmp, g), out = path.join(tmp, g + '-out')
      if (!fs.existsSync(dir)) continue
      await models(dir, g).catch(() => {})
      const r = await child(['node_modules/vite/bin/vite.js', 'build', '--config', 'web/vite.config.js'], { GAME: dir, OUT: out, PORTER_NOAHEAD: '1' }, 90000)
      if (r.code !== 0) { built.push([g, 'did not build']); continue }
      while (going.size >= 2) await Promise.race(going)
      const one = child(['src/survey-see.js', dir, out], {}, 170000).then((s) => {
        built.push([g, /^SEEN (.*)$/m.exec(s.out)?.[1] || 'no answer'])
        for (const l of s.out.split('\n')) if (l.startsWith('SAID ')) note('screen', l.slice(5), g)
        fs.rmSync(out, { recursive: true, force: true }); going.delete(one)
      })
      going.add(one)
    }
    await Promise.all(going)
    console.log('== seen'); for (const l of built.sort((a, b) => a[0].slice(1) - b[0].slice(1))) console.log(l.join(': '))
  }
  console.log('== games'); for (const l of lines.sort((a, b) => a[0].slice(1) - b[0].slice(1))) console.log(l.join(': '))
  for (const [k, m] of uses) {
    console.log('== ' + k)
    const list = [...m].sort((a, b) => b[1].size - a[1].size)
    if (k === 'lib') { const by = {}; for (const [n, s] of list) { const [mod, name] = n.split(' '); (by[mod] ||= []).push(`${name}(${s.size})`) } for (const mod in by) console.log((libFiles.has(mod.slice(4)) ? '   ' : 'NO ') + mod + ': ' + by[mod].join(' ')) } else if (k === 'errors') for (const [n, s] of list) console.log(`${s.size}: ${n}`); else console.log(list.map(([n, s]) => `${n}(${s.size})`).join(' '))
  }
  fs.rmSync(tmp, { recursive: true, force: true })
}
