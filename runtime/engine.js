// The parts of the engine every platform shares: the globals a game's files call, loading their
// properties and blocks, input onto the player's things, and the step order.
import YAML from 'yaml'
import * as T from './things.js'
import { applyInput } from './input.js'
import { rolled, wornBy } from './lib/avatar/person.js'
import { createJobs } from './jobs.js'
import { createChat } from './chat.js'
const drawnBy = new WeakMap()
import { initPhysics, stepPhysics, setLand, physicsStats, solidList, moveThing, raycast } from './physics.js'

export function createEngine(platform = {}) {
  const errors = new Map()
  const record = (where, e) => {
    const frame = (e?.stack || '').split('\n').find((l) => /\.js[:?]/.test(l) && !l.includes('/runtime/')) || ''
    const at = frame.match(/([^/\\]+\.js)(?:\?[^:]*)?:(\d+)/)
    const key = `${at ? at[1] + ':' + at[2] : where}  ${String(e?.message || e).slice(0, 160)}`
    errors.set(key, (errors.get(key) || 0) + 1)
    if (errors.get(key) === 1) platform.onError?.(key, e)
  }
  // on(event, fn): what a game listens for. "frame" with each picture; "gpu" once it can draw; "server" on the
  // device that runs the world; "chat" "unsaid" "making" as they come. One already past is told at once.
  const handlers = new Map(), past = new Map()
  const on = (ev, fn) => {
    if (typeof fn !== 'function') return () => {}
    let l = handlers.get(ev); if (!l) handlers.set(ev, (l = []))
    l.push(fn)
    if (past.has(ev)) queueMicrotask(() => { try { fn(...past.get(ev)) } catch (e) { record(`on(${ev})`, e) } })
    return () => { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1) }
  }
  const emit = (ev, ...args) => { for (const fn of [...(handlers.get(ev) || [])]) { try { fn(...args) } catch (e) { record(`on(${ev})`, e) } } }
  const settled = (ev, ...args) => { past.set(ev, args); emit(ev, ...args) } // a thing that happens once
  const me = platform.me || { name: 'PLAYER', guest: false, builds: false, god: false, id: 1, picture: async () => new Uint8Array(), person: '' }
  if (!me.person) me.person = rolled(me.id || 1)
  // what a game may ask of its player; what only Spawn knows of them (friends, purchases) is empty
  for (const [k, v] of Object.entries({ key: String(me.id || 1), guest: false, god: false, builds: false, mods: false, owns: [], friends: [], liked: [], wisps: [], waitlisted: false, party: null, guild: null, den: null, region: '', left: null, right: null,
    lookSensitivity: 1, invertY: false, fov: 0, reduceMotion: false, reduceFlashing: false, talking: false, picture: async () => new Uint8Array(), figure: async () => new Uint8Array() })) if (me[k] === undefined) me[k] = v
  const canvas = platform.canvas || { width: 1280, height: 720, safeArea: [0, 0, 1280, 720] }
  const pointer = platform.pointer || { x: 0, y: 0, dx: 0, dy: 0, down: false, buttons: 0, touch: false, wheel: 0 }
  // room.join(name) moves to another room (a custom match, back to 'main'): the platform reloads the
  // game there; without one it only renames the room.
  const room = { name: platform.roomName || 'main', build: 0, maxPlayers: 0, solo: false, slot: 0, spectating: false, spectators: [], reset: () => engine.resetRoom(), rejoin: () => platform.rejoin?.(), remove: (p) => engine.net?.remove?.(p), join: (name) => (platform.joinRoom ? platform.joinRoom(String(name)) : (room.name = String(name))) }
  const engine = { me, canvas, pointer, room, errors, record, on, emit, settled, mods: new Map(), tools: [], blocks: 0, input: platform.input, config: platform.config || {} }
  const chat = (engine.chat = createChat(engine))

  // The globals the reference lists, and four names FAULTLINE uses that it doesn't.
  const gpu = platform.gpu || {}
  const nothing = { writeBuffer() {}, writeTexture() {}, readBuffer: async (a) => a, readTexture: async (a) => a, mesh: async () => null, readMesh: async () => [], features: new Set(), limits: {} }
  for (const k in nothing) if (gpu[k] === undefined) gpu[k] = nothing[k]
  const page = platform.page || {}
  const plainPage = { moment() {}, open() {}, cross() {}, back() {}, query: {}, from: null, seen: null, invited: null, ended: false, online: true, lowMemory: false }
  for (const k in plainPage) if (page[k] === undefined) page[k] = plainPage[k]
  const files = platform.files || {}
  const noFiles = { bytes: async () => null, open: async () => null, upload: async () => null, list: async () => [], source: () => [], save: async () => { throw Object.assign(new Error('a ported game saves no files of its own'), { refused: 'blocked' }) } }
  for (const k in noFiles) if (files[k] === undefined) files[k] = noFiles[k]
  Object.assign(globalThis, {
    having: T.having, changed: T.changed, near: T.near, spawn: T.spawn, destroy: T.destroy, gone: T.gone, watch: T.watchThing,
    time: T.time, on, me, room, canvas, pointer, pointers: platform.pointers || [pointer], detail: platform.detail ?? 1,
    gpu, files, page, chat: chat.api, storage: platform.storage || memoryStorage(),
    game: { address: platform.address || '', name: platform.config?.name || '' },
    intersecting: T.intersecting, worldPosition: T.worldPosition, __putIn: T.putIn,
    open: platform.open || (() => {}),
    haptic: platform.haptic || (() => {}),
  })
  // mainCamera: this device's camera, a thing with camera that is local or its player's: its at,
  // rotation and camera (the fov) read through, with .thing and the directions it looks along.
  engine.cameraThing = () => {
    let best = null
    for (const t of T.having('camera')) {
      const local = [...(t.__props || [])].some((p) => T.world.defs.get(p)?.local)
      if (local || (me && t.player === me)) return t
      best ||= t
    }
    return best
  }
  let camView = null, camOf = null
  Object.defineProperty(globalThis, 'mainCamera', {
    configurable: true,
    get() {
      const t = engine.cameraThing()
      if (!t) return null
      if (camOf !== t) {
        camOf = t
        const dir = (f) => { const r = t.rotation || [0, 0, 0]; return f(r[0], r[1]) }
        camView = new Proxy(t, {
          get(o, k) {
            switch (k) {
              case 'thing': return t
              case 'fov': return t.camera
              case 'space': return t.at?.space
              case 'forward': return dir((x, y) => [-Math.sin(y) * Math.cos(x), Math.sin(x), -Math.cos(y) * Math.cos(x)])
              case 'right': return dir((x, y) => [Math.cos(y), 0, -Math.sin(y)])
              case 'up': return dir((x, y) => [Math.sin(y) * Math.sin(x), Math.cos(x), Math.cos(y) * Math.sin(x)])
              case 'resolution': return [canvas.width, canvas.height]
              case 'time': return T.time.now % 3600
              case 'detail': return globalThis.detail
              case 'peak': return 1
            }
            return t[k]
          },
        })
      }
      return camView
    },
  })
  globalThis.__porter = { engine, world: T.world, physics: physicsStats, solidList, moveThing, raycast, ...(globalThis.__porter || {}) }

  // modules: [[name, () => import(...)]] in any order. Imported one by one, after the globals.
  engine.load = async (modules, worldYml, { library = [], parts = [] } = {}) => {
    await initPhysics()
    // Math.random: the same on every device. Seeded, so what the files make while loading is the
    // same everywhere and multiplayer need not send it.
    let seed = 0x9e3779b9
    Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
    const world = YAML.parse(worldYml || '') || {}
    // a tool: a file's name, lib/<name>, or `later <name>`, one that comes with its import()
    const listed = (world.tools || []).map((t) => String(t).replace(/^later\s+/, ''))
    engine.tools = listed.filter((t) => !t.startsWith('lib/'))
    engine.libTools = listed.filter((t) => t.startsWith('lib/'))
    for (const [name, load] of modules) {
      try {
        const m = await load()
        engine.mods.set(name, m)
        if ('schema' in m) T.defineProperty(name, m)
      } catch (e) { record(name + '.js (load)', e) }
    }
    engine.landMod = engine.mods.get('land/ground')
    setLand(engine.landMod, listed.includes('lib/land'))
    // the library's own tools and properties, the porter's versions: water, weather, joints, doorways
    for (const [name, load] of library) {
      try {
        const m = await load()
        for (const [prop, def] of Object.entries(m.properties || {})) if (!T.world.defs.has(prop)) { T.defineProperty(prop, def); if ((typeof def.step === 'function' || def.shader) && !engine.mods.has(prop)) (engine.libProps ||= new Map()).set(prop, def) }
        m.begin?.(engine)
        if (typeof m.step === 'function') (engine.libSteps ||= []).push([name, m.step])
      } catch (e) { record(name + ' (library)', e) }
    }
    // lib/motion/move is a property with no file of the game's: its shape comes from the library.
    if (!T.world.defs.has('motion/move')) T.defineProperty('motion/move', await import('./lib/motion/move.js'))
    engine.toolSteps = engine.tools.map((n) => [n, engine.mods.get(n)?.step, '']).filter(([, s]) => typeof s === 'function')
    // a folder's own part.yml names tools too: each sees only things with a property of that folder
    const scoped = new Set()
    for (const [folder, names] of parts) for (const n of names) {
      const full = engine.mods.has(folder + '/' + n) ? folder + '/' + n : n, step = engine.mods.get(full)?.step
      if (typeof step === 'function') { engine.toolSteps.push([full, step, folder]); scoped.add(full) }
    }
    engine.propSteps = [...engine.mods].filter(([n, m]) => 'schema' in m && typeof m.step === 'function' && !engine.tools.includes(n) && !scoped.has(n))
    for (const [n, m] of engine.libProps || []) if (m.step) engine.propSteps.push([n, m])
    engine.jobs = createJobs(engine, platform.jobs || {})
  }

  // Blocks: each key of a .yml is a thing; per: player makes one for this player.
  engine.blocksFrom = (file, text) => {
    const doc = (typeof text === 'string' ? YAML.parse(text) : text) || {} // (a build has read it already)
    const folder = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : ''
    for (const [key, props] of Object.entries(doc)) {
      if (folder && key === 'tools' && Array.isArray(props)) continue // the folder's tools, no thing
      try {
        const { per, ...given } = props || {}
        let rest = given
        // in a folder a property may be named as its files there are
        if (folder) { rest = {}; for (const k in given) rest[!T.world.defs.has(k) && T.world.defs.has(folder + '/' + k) ? folder + '/' + k : k] = given[k] }
        const t = T.spawn(rest)
        t.name = key
        t.__block = file.replace(/\.ya?ml$/, '') + ':' + key // the same thing on every device
        if (per === 'player' || (Array.isArray(per) && per[0] === 'player')) { t.player = me; if (Array.isArray(per)) t.__per = per.slice(1) }
        engine.blocks++
      } catch (e) { record(`${file}:${key}`, e) }
    }
  }

  engine.step = (dt) => {
    T.time.now += dt * T.time.scale
    platform.beforeStep?.()
    if (engine.input) applyInput(engine.input, me, dt)
    for (const [n, step, scope] of engine.toolSteps) { T.world.site = n; T.world.scope = scope; try { step(dt) } catch (e) { record(n + '.js', e) } finally { T.world.scope = '' } }
    for (const [n, m] of engine.propSteps) {
      T.world.site = n
      for (const t of T.having(n)) { try { m.step(t, dt) } catch (e) { record(n + '.js', e); break } }
    }
    for (const [n, step] of engine.libSteps || []) { T.world.site = n; try { step(dt) } catch (e) { record(n, e) } }
    engine.jobs?.step()
    try { stepPhysics(dt) } catch (e) { record('physics', e) }
    // lib/avatar: whom each person is drawn as: their own person, their player's, or one rolled for them
    for (const t of T.having('avatar')) {
      const a = t.avatar
      if (!a || typeof a !== 'object') continue
      // (what they wear over it, `wears`: each garment in place of their own of its kind; drawn again when it changes)
      const base = a.person || t.player?.person || rolled(t.__id || 0), was = drawnBy.get(a)
      if (a.drawn && (!was || a.drawn !== was.drawn)) continue
      const key = typeof base === 'string' ? base + '\n' + (Array.isArray(a.wears) ? a.wears.join('\n') : '') : null
      if (was && key !== null && was.key === key) continue
      a.drawn = Array.isArray(a.wears) && a.wears.length ? wornBy(base, a.wears) : base
      drawnBy.set(a, { key: a.drawn === base && Array.isArray(a.wears) && a.wears.length ? null : key, drawn: a.drawn })
    }
    T.tellWatches((e) => record('watch', e))
    T.settle()
    engine.saver?.tick(dt)
    engine.input?.endStep?.()
    platform.afterStep?.()
  }
  engine.frame = (now, dt) => emit('frame', now, dt)
  // room.reset(): the room anew, what each player keeps staying: the platform starts the game over
  engine.resetRoom = () => { engine.saver?.save(); if (platform.restart) platform.restart(); else T.reset() }
  return engine
}

function memoryStorage() { const m = new Map(); return { read: async (k) => m.get(k) ?? null, write: async (k, v) => { v == null ? m.delete(k) : m.set(k, v) } } }
