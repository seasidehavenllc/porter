import { isDeepStrictEqual } from 'node:util'
// The porter's web build. GAME=<folder of a Spawn game> picks the game.
import { puts } from '../runtime/puts.js'
import { noBar } from '../runtime/bars.js'
import { storeNames } from '../src/assets.js'
import fs from 'node:fs'
import path from 'node:path'
import { peopleAhead } from './people-ahead.js'
import { fileURLToPath } from 'node:url'
import YAML from 'yaml'
import { BRINGS } from '../runtime/brings.js'
import { strays } from '../runtime/strays.js'
import { isThread } from '../runtime/threads.js'
import * as vite from 'vite'
import { makeCompiler, loadLocals } from './jswgsl.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const LIB = path.resolve(here, '../runtime/lib')
const GAME = path.resolve(process.env.GAME || '../game')
const slug = path.basename(GAME).replace(/[^\w.-]/g, '_')
const CACHE = path.resolve(process.env.PORTER_CACHE || path.join(here, '..', '.cache'), slug)

// the game's store files, from `porter assets`: served at ./cdn/ and copied into the build
// a game's yml as it reads, so a phone need not read it at each start (its text where it holds what json can't say)
const readYml = (t) => { try { const d = YAML.parse(t); if (d && typeof d === 'object' && isDeepStrictEqual(JSON.parse(JSON.stringify(d)), d)) return d } catch { /* the page says what is wrong with it */ } return t }
function store() {
  const serve = (req, res, next) => {
    const u = decodeURIComponent((req.url || '').split('?')[0])
    const i = u.indexOf('/cdn/')
    if (i < 0) return next()
    const f = path.join(CACHE, u.slice(i + 1))
    if (!f.startsWith(CACHE) || !fs.existsSync(f)) return next()
    const types = { '.mp3': 'audio/mpeg', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.ttf': 'font/ttf', '.glb': 'model/gltf-binary' }
    res.setHeader('Content-Type', types[path.extname(f)] || 'application/octet-stream')
    fs.createReadStream(f).pipe(res)
  }
  return {
    name: 'porter-store',
    configureServer(s) { s.middlewares.use(serve) },
    configurePreviewServer(s) { s.middlewares.use(serve) },
    async closeBundle() {
      for (const f of gameFiles(GAME).threads) await buildThread(f, path.join(outDir, path.relative(GAME, f)))
      // the game's own data files, by their place in it: files.bytes("notes/a.txt"), new Worker("mill.js")
      for (const [f, to] of dataFiles(GAME)) { fs.mkdirSync(path.dirname(path.join(outDir, to)), { recursive: true }); fs.copyFileSync(f, path.join(outDir, to)) }
      const from = path.join(CACHE, 'cdn')
      if (!fs.existsSync(from)) { console.warn('porter: no store files for this game yet: run `porter assets ' + GAME + '`'); return }
      fs.cpSync(from, path.join(outDir, 'cdn'), { recursive: true })
    },
  }
}

// multiplayer while developing: the room server on the dev and preview servers' own port, at /rooms
function rooms() {
  const attach = async (s) => { if (!s.httpServer) return; const { createRoomServer } = await import('../server/room.js'); createRoomServer({ server: s.httpServer, path: '/rooms' }) }
  return { name: 'porter-rooms', configureServer: attach, configurePreviewServer: attach }
}

function gameFiles(root) {
  const js = [], yml = [], threads = []
  const visit = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === 'standalone') continue
      const p = path.join(dir, e.name)
      if (e.isDirectory()) visit(p)
      // a library file the game ejected stands in the library's place: it runs when something imports it, not as a part of the game
      else if (p.endsWith('.js')) { if (!marked(p)) (isThread(fs.readFileSync(p, 'utf8')) ? threads : js).push(p) }
      else if (/\.ya?ml$/.test(e.name) && !/^world(\.config)?\.ya?ml$/.test(e.name)) yml.push(p) // (a folder's too: its placements, its tools)
    }
  }
  visit(root)
  return { js, yml, threads }
}

const inside = (dir, f) => { const r = path.relative(dir, f); return !!r && !r.startsWith('..') && !path.isAbsolute(r) }
// a game's copy of a library file: spawn eject writes "ejected from library/<name>.js" at its top
const marked = (f) => fs.existsSync(f) && /ejected from library\//.test(fs.readFileSync(f, 'utf8').slice(0, 600))
const stray = (f) => strays(GAME).has(f) // (one that can't run without the rest of the library: the porter's stands in)
const ejected = (f) => marked(f) && !stray(f)
// lib/<name>: the game's ejected copy, else the porter's own. spawn eject puts library/<name>.js at <name>.js,
// a top-level library/<name>.mjs at lib/<name>.mjs, and a folder's own file at <name>/<last part of name>.js
function libFile(name) {
  name = name.replace(/\.m?js$/, '').replace(/^lib\//, '')
  const last = name.split('/').pop()
  for (const g of [name + '.js', name + '.mjs', 'lib/' + name + '.mjs', 'lib/' + name + '.js', name + '/' + last + '.js', name + '/' + last + '.mjs']) {
    const f = path.join(GAME, g)
    if (ejected(f)) return f
  }
  for (const f of [path.join(LIB, name + '.js'), path.join(LIB, name, 'index.js')]) if (fs.existsSync(f)) return f
  return null
}

// a module a game's file asks for, as a path: what resolveId answers, without vite
function resolveGame(id, importer) {
  if (id.startsWith('lib/')) return libFile(id.slice(4))
  if (!id.startsWith('.')) return null
  const at = path.resolve(path.dirname(importer), id)
  for (const c of [at, at + '.js', at + '.mjs']) if (fs.existsSync(c) && fs.statSync(c).isFile() && !stray(c)) {
    if (inside(LIB, importer) && inside(LIB, c)) { const n = path.relative(LIB, c).replace(/\\/g, '/').replace(/\.m?js$/, ''); for (const g of [n + '.js', n + '.mjs']) if (ejected(path.join(GAME, g))) return path.join(GAME, g) }
    return c
  }
  if (inside(GAME, importer) && inside(GAME, at)) return libFile(path.relative(GAME, at).replace(/\\/g, '/').replace(/\.m?js$/, ''))
  return null
}

// f.wgsl: each function of a game's that a shader lays, as the porter's compiler makes it (web/jswgsl.js)
function wgslOfGame() {
  let C = null, used = new Set(), files = []
  return {
    name: 'porter-wgsl',
    async buildStart() {
      const all = []
      const visit = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name.startsWith('.') || e.name === 'node_modules') continue; const p = path.join(d, e.name); if (e.isDirectory()) visit(p); else if (/\.m?js$/.test(p)) all.push(p) } }
      visit(GAME)
      used = new Set()
      files = all
      const text = new Map(all.map((f) => [f, fs.readFileSync(f, 'utf8')]))
      for (const t of text.values()) for (const m of t.matchAll(/\b([A-Za-z_]\w*)\.wgsl\b/g)) used.add(m[1])
      if (!used.size) { C = null; return }
      C = makeCompiler({ resolve: resolveGame })
      const defs = all.filter((f) => [...used].some((n) => new RegExp('\\b(function|const|let)\\s+' + n + '\\b').test(text.get(f))))
      await loadLocals(defs, resolveGame, GAME)
    },
    resolveId(id) { if (id === 'virtual:porter-wgsl') return '\0virtual:porter-wgsl' },
    // every f.wgsl, by f's name, before any of the game's files runs: f.wgsl reads it
    load(id) {
      if (id !== '\0virtual:porter-wgsl') return
      const by = {}
      if (C) for (const f of files) {
        const F = C.read(f)
        if (!F) continue
        for (const [name, node] of F.decls) {
          if (!used.has(name) || !/Function/.test(node.type)) continue
          const r = C.wgslOf(f, name)
          if (r?.error) { this.warn(`${path.relative(GAME, f)}: ${name}.wgsl: ${r.error}`); continue }
          if (by[name] && by[name] !== r.text) this.warn(`two functions named ${name} lay different shaders; the first is kept`)
          by[name] ??= r.text
        }
      }
      return `const WGSL = ${JSON.stringify(by)};
if (!Object.getOwnPropertyDescriptor(Function.prototype, 'wgsl')) Object.defineProperty(Function.prototype, 'wgsl', { configurable: true, get() { return WGSL[this.name] ?? '/* porter: ' + this.name + ' is no shader function */' } })`
    },
  }
}

// A file that runs on a thread of its own, with all it imports in it, at its own place in the build
async function buildThread(file, out) {
  const src = fs.readFileSync(file, 'utf8')
  fs.mkdirSync(path.dirname(out), { recursive: true })
  for (const m of src.matchAll(/importScripts\s*\(([^)]*)\)/g)) for (const q of m[1].matchAll(/['"`]([^'"`]+)['"`]/g)) { const from = path.resolve(path.dirname(file), q[1]); if (inside(GAME, from) && fs.existsSync(from)) { const to = path.join(path.dirname(out), q[1]); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to) } }
  if (!/^\s*(import|export)\b/m.test(src)) { fs.copyFileSync(file, out); return } // it stands alone
  const r = await vite.build({ configFile: false, root: path.dirname(file), logLevel: 'error', publicDir: false,
    plugins: [{ name: 'porter-thread', enforce: 'pre', resolveId: (id, from) => (from ? resolveGame(id, from) : null) }],
    build: { write: false, target: 'esnext', rollupOptions: { input: file, output: { format: 'iife', name: 'porterThread', codeSplitting: false } } } }).catch((e) => ({ error: e }))
  if (r.error) { console.warn('porter: the thread ' + path.relative(GAME, file) + ' could not be built: ' + r.error.message); fs.copyFileSync(file, out); return }
  fs.writeFileSync(out, (Array.isArray(r) ? r[0] : r).output.find((o) => o.type === 'chunk').code)
}

function dataFiles(root) {
  const out = []
  const visit = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name.startsWith('.') || ['node_modules', 'standalone', 'cdn'].includes(e.name)) continue; const p = path.join(d, e.name); if (e.isDirectory()) visit(p); else if (/\.(txt|bin|csv|svg|ttf|otf|woff2?|wasm|json|png|jpe?g|webp|gif|mp3|ogg|wav|glb|mp4|webm|rom|dat|gz|zip)$/i.test(e.name) || (/\.md$/.test(e.name) && !/^(AGENTS|CLAUDE|README|design)\.md$/i.test(e.name))) out.push([p, path.relative(root, p)]) } }
  visit(root)
  return out
}

function gameData(root) {
  const out = {}
  let total = 0
  const skip = /^(package(-lock)?|tsconfig|jsconfig|capacitor\.config)\.json$/
  const visit = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name.startsWith('.') || e.name === 'node_modules') continue; const p = path.join(d, e.name); if (e.isDirectory()) visit(p); else if (p.endsWith('.json') && !skip.test(e.name)) { const st = fs.statSync(p); if (st.size > 256 * 1024 || total + st.size > 8 * 1024 * 1024) continue; total += st.size; out[path.relative(root, p).replace(/\\/g, '/')] = fs.readFileSync(p, 'utf8') } } }
  visit(root)
  return out
}

// world.config.yaml: the parts a ported game reads
function worldConfig(text) {
  let c = {}
  try { c = YAML.parse(text) || {} } catch { /* a config that will not parse says nothing */ }
  return { name: c.name || '', achievements: c.achievements || {}, leaderboards: c.leaderboards || {}, settings: c.settings || {}, sell: c.sell || {}, places: c.places || {} }
}
const text = (f) => fs.readFileSync(f, 'utf8')
const usesSql = (js) => js.some((f) => /export\s+const\s+job\b[^;]*?\bsql\s*:/s.test(text(f)))
// A game whose world is what its players build keeps its world between plays: one that digs or builds the
// land, or that says so (porter: { keepWorld: true } in world.config.yaml, or PORTER_KEEP_WORLD=1)
function keepsWorld(root, js) {
  if (process.env.PORTER_KEEP_WORLD) return process.env.PORTER_KEEP_WORLD !== '0'
  const c = path.join(root, 'world.config.yaml')
  if (fs.existsSync(c)) { const m = /keepWorld:\s*(true|false)/.exec(text(c)); if (m) return m[1] === 'true' }
  return js.some((f) => /import\s*\{[^}]*\bchange\b[^}]*\}\s*from\s*['"]lib\/land['"]/.test(text(f)))
}
function libTools(root, js) {
  const listed = ((() => { try { return YAML.parse(text(path.join(root, 'world.yml')))?.tools || [] } catch { return [] } })()).map((t) => String(t).replace(/^later\s+/, '')).filter((t) => t.startsWith('lib/')).map((t) => t.slice(4))
  const all = [...js, ...gameFiles(root).yml].map(text).join('\n')
  for (const [n, re] of Object.entries(BRINGS)) if (re.test(all) && !listed.includes(n)) listed.push(n)
  return listed.filter((n) => fs.existsSync(path.join(LIB, n + '.js')) && libFile(n) === path.join(LIB, n + '.js'))
}

function ejectedShaders(root) {
  const out = []
  const visit = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name.startsWith('.') || e.name === 'node_modules') continue; const p = path.join(d, e.name); if (e.isDirectory()) visit(p); else if (/\.m?js$/.test(p) && ejected(p) && /export\s+const\s+shader\b/.test(fs.readFileSync(p, 'utf8'))) out.push(p) } }
  visit(root)
  return out
}

function game() {
  return {
    name: 'porter-game',
    enforce: 'pre',
    resolveId(id, importer) {
      if (id === 'virtual:game') return '\0virtual:game'
      if (id === 'virtual:people') return '\0virtual:people'
      if (id.startsWith('lib/')) return libFile(id.slice(4)) || '\0missing:' + id
      // between the library and a game's ejected copies (spawn eject puts lib/<name> at <name>.js in the game):
      // a library file's neighbour is the game's copy when it has one, and a copy's missing neighbour the library's
      if (importer && id.startsWith('.') && !importer.startsWith('\0')) {
        const at = path.resolve(path.dirname(importer), id)
        const name = (dir) => path.relative(dir, at).replace(/\\/g, '/').replace(/\.m?js$/, '')
        if (inside(LIB, importer) && inside(LIB, at)) { const n = name(LIB); for (const g of [n + '.js', n + '.mjs']) if (ejected(path.join(GAME, g))) return path.join(GAME, g) }
        if (inside(GAME, importer) && inside(GAME, at) && ![at, at + '.js', at + '.mjs'].some((c) => fs.existsSync(c) && !stray(c))) return libFile(name(GAME)) || '\0missing:lib/' + name(GAME)
      }
    },
    transform(code, id) { const f = id.split('?')[0]; if (/\.m?js$/.test(f) && inside(GAME, f) && !f.includes('/node_modules/')) { const b = noBar(code), t = puts(b ?? code) ?? b; if (t !== null) return { code: t, map: null } } },
    load(id) {
      if (id.startsWith('\0missing:')) return `export default new Proxy(function(){},{get:()=>()=>{}});console.warn('porter: no library module ${id.slice(9)}')`
      // the game's own art of its people, for the thread apart (web/people-worker.js)
      if (id === '\0virtual:people') { const f = ownPeople(GAME); return f ? `export const art = () => import(${JSON.stringify(f)})` : 'export const art = async () => null' }
      if (id !== '\0virtual:game') return
      const { js, yml } = gameFiles(GAME)
      const rel = (f) => path.relative(GAME, f).replace(/\\/g, '/').replace(/\.m?js$/, '')
      const cfg = fs.existsSync(path.join(GAME, 'world.config.yaml')) ? fs.readFileSync(path.join(GAME, 'world.config.yaml'), 'utf8') : ''
      const name = cfg.match(/^name:\s*(.+)$/m)?.[1]?.trim() || path.basename(GAME)
      return [
        `import 'virtual:porter-wgsl'`,
        `export const gameName = ${JSON.stringify(name)}`,
        `export const worldYml = ${JSON.stringify(fs.readFileSync(path.join(GAME, 'world.yml'), 'utf8'))}`,
        `export const ymls = ${JSON.stringify(yml.map((f) => [path.relative(GAME, f).replace(/\\/g, '/'), readYml(fs.readFileSync(f, 'utf8'))]))}`,
        `export const config = ${JSON.stringify(worldConfig(cfg))}`,
        `export const keepWorld = ${JSON.stringify(keepsWorld(GAME, js))}`,
        // the porter's own version of each library tool the game lists (one it ejected runs as its own file)
        `export const libTools = [${libTools(GAME, js).map((n) => `[${JSON.stringify('lib/' + n)}, () => import(${JSON.stringify(path.join(LIB, n + '.js'))})]`).join(',\n')}]`,
        // files another file of the game's imports: a mesh among them is that one's to place
        `export const imported = ${JSON.stringify(importedFiles(GAME, js).map(rel))}`,
        // whether anything here gives off fire, smoke, mist, dust or glow
        `export const emits = ${[...js, ...yml].some((f) => fs.readFileSync(f, 'utf8').includes('fx/emit'))}`,
        // whether a file asks what the pointer is on (a ray each picture, only for games that look)
        `export const pointed = ${js.some((f) => /\bpointers?\b[\s\S]*\.(thing|origin|direction|at|instanceIndex)\b/.test(fs.readFileSync(f, 'utf8')))}`,
        `export const peopleHere = ${!!ownPeople(GAME)}`,
        `export const models = ${JSON.stringify(storeNames(GAME).filter((n) => n.endsWith('.glb')))}`,
        `export const database = ${usesSql(js) ? `async () => { const [m, w] = await Promise.all([import('sql.js/dist/sql-wasm-browser.js'), import('sql.js/dist/sql-wasm-browser.wasm?url')]); return { initSqlJs: m.default || m, wasm: w.default, schema: ${JSON.stringify(fs.existsSync(path.join(GAME, 'database.sql')) ? fs.readFileSync(path.join(GAME, 'database.sql'), 'utf8') : '')} } }` : 'null'}`,
        `export const modules = [${js.map((f) => `[${JSON.stringify(rel(f))}, () => import(${JSON.stringify(f)})]`).join(',\n')}]`,
        // the ejected library files that carry a shader: what the renderer asks for a name nothing else gives
        // the game's own data files (people's descriptions and the like), by their place in the game
        `export const data = ${JSON.stringify(gameData(GAME))}`,
        `export const library = [${ejectedShaders(GAME).map((f) => `[${JSON.stringify(rel(f))}, () => import(${JSON.stringify(f)})]`).join(',\n')}]`,
      ].join('\n')
    },
  }
}

function importedFiles(root, js) {
  const out = new Set()
  for (const f of js) for (const m of fs.readFileSync(f, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) { const at = path.resolve(path.dirname(f), m[1]); for (const c of [at, at + '.js', at + '.mjs']) if (js.includes(c)) out.add(c) }
  return [...out]
}

// (whether it is one to be made on the thread apart, that thread finds as it loads it)
const ownPeople = (root) => { const f = path.join(root, 'avatar/art.js'); return fs.existsSync(f) ? f : null }
// every person the game describes, made now (web/people-ahead.js); kept till the maker or the people change
const people = () => ({ name: 'porter-people', apply: 'build', async closeBundle() {
  if (!ownPeople(GAME) || process.env.PORTER_NOAHEAD) return
  const r = await peopleAhead(outDir, gameData(GAME), path.join(here, '../.cache/people-made'))
  if (r) console.log(`people made ahead: ${r.n} of ${r.of ?? 0}, ${(r.size / 1e6).toFixed(0)} MB${r.why.length ? '; ' + r.why.length + ' kinds of trouble' : ''}`)
} })
const outDir = path.resolve(process.env.OUT || path.join(here, '../dist'))
export default {
  root: here,
  base: './',
  plugins: [game(), wgslOfGame(), store(), rooms(), people()],
  worker: { format: 'es', plugins: () => [game(), wgslOfGame()], rolldownOptions: { shimMissingExports: true, output: { keepNames: true } } },
  define: { __PORTER_ROOMS__: JSON.stringify(process.env.PORTER_ROOMS || '') },
  server: { fs: { allow: [GAME, path.resolve(here, '..')] } },
  build: { outDir, emptyOutDir: true,
    // a name a library file asks of a game's own file of the same name (Spawn's builds let that be undefined)
    rolldownOptions: { shimMissingExports: true, output: { keepNames: true } }, target: 'es2022', chunkSizeWarningLimit: 4000, minify: process.env.PORTER_NOMINIFY ? false : undefined },
  optimizeDeps: { exclude: ['yaml'] },
}
