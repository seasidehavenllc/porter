// Runs a Spawn game's own files with no screen and lists every error by file and line: how much of
// a game runs on the porter as it stands.
//   node --import ./runtime/register.js runtime/headless.js <game folder> [seconds]
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import YAML from 'yaml'
import * as T from './things.js'
import { createEngine } from './engine.js'
import { createInputState } from './input.js'
import { createSaver } from './save.js'
import { openDatabase } from './jobs.js'
import { isThread } from './threads.js'

const LIB = path.join(path.dirname(new URL(import.meta.url).pathname), 'lib')
const taken = (f) => /ejected from library\//.test(fs.readFileSync(f, 'utf8').slice(0, 600)) // a library file the game took for its own: it runs when something imports it

export function gameFiles(root) {
  const js = [], yml = []
  const visit = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === 'standalone') continue
      const p = path.join(dir, e.name)
      if (e.isDirectory()) visit(p)
      else if (p.endsWith('.js')) { if (!taken(p) && !isThread(fs.readFileSync(p, 'utf8'))) js.push(p) }
      else if (/\.ya?ml$/.test(e.name) && !/^world(\.config)?\.ya?ml$/.test(e.name)) yml.push(p)
    }
  }
  visit(root)
  return { js, yml }
}

export async function boot(root, { seconds = 10, dt = 1 / 60, quiet = false, input = createInputState(), script, onLoaded, store, keepWorld, me, jobs, onError } = {}) {
  root = path.resolve(root)
  // No screen: canvases that draw nothing.
  if (!globalThis.OffscreenCanvas) globalThis.OffscreenCanvas = class { constructor(w, h) { this.width = w; this.height = h } getContext() { return new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ data: new Uint8ClampedArray(4), width: 0, addColorStop() {}, setTransform() {} })), set: (o, k, v) => ((o[k] = v), true) }) } }
  // No sound either: an audio context whose every node is one that does nothing.
  if (!globalThis.AudioContext) {
    const param = () => new Proxy({ value: 0 }, { get: (o, k) => (k in o ? o[k] : typeof k === 'string' ? () => param() : undefined), set: (o, k, v) => ((o[k] = v), true) })
    const node = (own = {}) => new Proxy(own, { get: (o, k) => (k in o ? o[k] : typeof k !== 'string' || k === 'then' ? undefined : (o[k] = /^(gain|frequency|Q|detune|playbackRate|delayTime|pan|offset|threshold|knee|ratio|attack|release|(position|orientation|forward|up)[XYZ])$/.test(k) ? param() : (...a) => (k === 'getChannelData' ? new Float32Array(1) : /^(connect)$/.test(k) ? a[0] : node()))), set: (o, k, v) => ((o[k] = v), true) })
    globalThis.AudioContext = class { constructor() { return node({ state: 'running', sampleRate: 48000, currentTime: 0, destination: node(), listener: node(), createBuffer: (c, n) => node({ length: n, numberOfChannels: c, getChannelData: () => new Float32Array(n) }), decodeAudioData: async () => node({ length: 1, duration: 0 }), resume: async () => {}, audioWorklet: { addModule: async () => {} } }) } }
    globalThis.addEventListener ??= () => {}
  }
  const cfg = path.join(root, 'world.config.yaml')
  const db = path.join(root, 'database.sql')
  const database = async () => { const m = await import('sql.js'); return openDatabase({ initSqlJs: m.default, schema: fs.existsSync(db) ? fs.readFileSync(db, 'utf8') : '' }) }
  const engine = createEngine({ input, me, onError, config: fs.existsSync(cfg) ? YAML.parse(fs.readFileSync(cfg, 'utf8')) || {} : {}, jobs: { database, ...jobs }, files: { bytes: async (p) => fs.readFileSync(path.join(root, p)), open: async () => null } })
  const { js, yml } = gameFiles(root)
  const rel = (f) => path.relative(root, f).replace(/\\/g, '/').replace(/\.js$/, '')
  const worldYml = fs.readFileSync(path.join(root, 'world.yml'), 'utf8')
  const text = [...js, ...yml].map((f) => fs.readFileSync(f, 'utf8')).join('\n')
  const listed = (YAML.parse(worldYml)?.tools || []).map((t) => String(t).replace(/^later\s+/, '')).filter((t) => t.startsWith('lib/')).map((t) => t.slice(4))
  for (const [n, re] of Object.entries((await import('./brings.js')).BRINGS)) if (re.test(text) && !listed.includes(n)) listed.push(n)
  const library = listed.filter((n) => fs.existsSync(path.join(LIB, n + '.js')) && !fs.existsSync(path.join(root, n + '.js'))).map((n) => ['lib/' + n, () => import(pathToFileURL(path.join(LIB, n + '.js')).href)])
  const parts = yml.map(rel).map((n, i) => [n.includes('/') ? n.slice(0, n.lastIndexOf('/')) : '', yml[i]]).filter(([d]) => d).map(([d, f]) => [d, YAML.parse(fs.readFileSync(f, 'utf8'))?.tools]).filter(([, t]) => Array.isArray(t))
  await engine.load(js.map((f) => [rel(f), () => import(pathToFileURL(f).href)]), worldYml, { library, parts })
  for (const f of yml) engine.blocksFrom(path.relative(root, f).replace(/\\/g, '/'), fs.readFileSync(f, 'utf8'))

  if (store) { engine.saver = createSaver(engine, { store, keepWorld }); engine.saver.restore(store.get()) }
  engine.settled('server', true)
  await onLoaded?.(engine)
  const steps = Math.round(seconds / dt)
  const t0 = performance.now()
  for (let i = 0; i < steps; i++) { script?.(i * dt, input, engine); engine.step(dt); engine.frame(i * dt, dt); engine.net?.tick(dt); if (engine.net) { const ahead = i * dt * 1000 - (performance.now() - t0); await new Promise((r) => (ahead > 1 ? setTimeout(r, ahead) : setImmediate(r))) } }
  const ms = performance.now() - t0

  const counts = {}
  for (const [p, s] of T.world.byProp) if (s.size) counts[p] = s.size
  const report = {
    files: js.length, loaded: engine.mods.size, properties: T.world.defs.size, tools: engine.toolSteps.length, propertySteps: engine.propSteps.length,
    blocks: engine.blocks, things: T.world.things.size, simulated: seconds, ms: Math.round(ms),
    errors: [...engine.errors].sort((a, b) => b[1] - a[1]),
    topProps: Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 25),
  }
  if (!quiet) {
    console.log(`Loaded ${report.loaded}/${js.length} files, ${report.properties} properties, ${report.blocks} blocks.`)
    console.log(`Stepped ${report.tools} tools and ${report.propertySteps} property steps for ${seconds}s in ${report.ms} ms. Things now: ${report.things}.`)
    console.log(`Most common properties: ${report.topProps.map(([k, v]) => `${k} ${v}`).join(', ')}`)
    console.log(`Distinct errors: ${report.errors.length}`)
    for (const [k, n] of report.errors.slice(0, 30)) console.log(`  ${String(n).padStart(5)}×  ${k}`)
  }
  return { report, engine }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await boot(process.argv[2], { seconds: Number(process.argv[3] || 10) })
}
