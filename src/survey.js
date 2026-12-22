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

const run = (root) => new Promise((ok) => {
  const env = { ...process.env }; for (const k in env) if (/TOKEN|KEY|SECRET/i.test(k)) delete env[k]
  const p = spawn(process.execPath, ['--import', './runtime/register.js', 'runtime/headless.js', root, '4'], { cwd: path.join(HERE, '..'), env })
  let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d))
  const t = setTimeout(() => p.kill('SIGKILL'), 60000)
  p.on('close', (code) => { clearTimeout(t); ok({ code, out }) })
})
// an error's kind: what was missing, no name of the game's
const kind = (l) => (/does not provide an export named '([^']+)'/.exec(l) && 'no export: ' + (/module '(lib\/[^']+|[^']+)'/.exec(l)?.[1] || '').replace(/^\..*/, 'own') + ' ' + /named '([^']+)'/.exec(l)[1]) ||
  (/is not a function/.test(l) && 'not a function: .' + (/([\w$]+) is not a function/.exec(l)?.[1] || '?')) || (/reading '([^']+)'/.exec(l) && 'nothing there reading .' + /reading '([^']+)'/.exec(l)[1]) || (/(\w+) is not defined/.exec(l) && 'not defined: ' + /(\w+) is not defined/.exec(l)[1]) || (/([A-Z]\w*Error)/.exec(l)?.[1] || null)

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const me = await spawnAccount(), games = gameList(me).filter((w) => w.portable), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'survey-'))
  const jobs = games.map((w, i) => ({ w, g: 'g' + (i + 1), dir: path.join(tmp, 'g' + (i + 1)) })), lines = []
  await Promise.all([0, 1, 2, 3].map(async () => { for (let j; (j = jobs.shift());) {
    try { cloneGame(me, j.w.address, j.dir) } catch { lines.push([j.g, 'could not be fetched']); continue }
    const own = look(j.dir, j.g), r = await run(j.dir)
    const n = /Distinct errors: (\d+)/.exec(r.out)?.[1]
    const kinds = {}; for (const l of r.out.split('\n')) { const k = kind(l); if (k) kinds[k] = (kinds[k] || 0) + 1 }
    lines.push([j.g, `${own.js} js, ${own.ejected} ejected, ${own.yml} yml; ran ${r.code === 0 ? 'to the end' : 'and stopped (' + r.code + ')'}; distinct errors ${n ?? '?'}`, Object.entries(kinds).map(([k, v]) => `${k} x${v}`).slice(0, 12).join(' | ')])
  } }))
  console.log('== games'); for (const l of lines.sort((a, b) => a[0].slice(1) - b[0].slice(1))) console.log(l.join(': '))
  for (const [k, m] of uses) {
    console.log('== ' + k)
    const list = [...m].sort((a, b) => b[1].size - a[1].size)
    if (k === 'lib') { const by = {}; for (const [n, s] of list) { const [mod, name] = n.split(' '); (by[mod] ||= []).push(`${name}(${s.size})`) } for (const mod in by) console.log((libFiles.has(mod.slice(4)) ? '   ' : 'NO ') + mod + ': ' + by[mod].join(' ')) } else console.log(list.map(([n, s]) => `${n}(${s.size})`).join(' '))
  }
  fs.rmSync(tmp, { recursive: true, force: true })
}
