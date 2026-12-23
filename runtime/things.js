// The engine's thing store, written from the published reference (spawn ref): things, properties
// with typed schemas, having / changed / near / spawn / destroy / gone, built-in properties, time.
// No Spawn code is used; this is our own implementation of the documented behavior.

// ---- vectors with named parts: t.at.x, t.color.l, t.size.y ---------------------------------
function vecClass(names) {
  const C = class extends Array {}
  names.forEach((n, i) => Object.defineProperty(C.prototype, n, { get() { return this[i] }, set(v) { this[i] = v; this.__owner?.touch() }, configurable: true }))
  return C
}
const VEC = {
  at: vecClass(['space', 'x', 'y', 'z']),
  xyz: vecClass(['x', 'y', 'z']),
  xyzw: vecClass(['x', 'y', 'z', 'w']),
  xy: vecClass(['x', 'y']),
  lch: vecClass(['l', 'c', 'h']),
}
// what a place is on: the body it rides or is worn by (its space when that is a thing), else null
Object.defineProperty(VEC.at.prototype, 'parent', {
  get() { const s = this[0]; return s && typeof s === 'object' ? s : null },
  set(v) { this[0] = v && typeof v === 'object' ? v : 0; this.__owner?.touch() },
  configurable: true,
})
function vec(kind, values, n) {
  const C = VEC[kind]
  const v = new C(n)
  for (let i = 0; i < n; i++) { const x = values?.[i]; v[i] = kind === 'at' && i === 0 && x && typeof x === 'object' ? x : Number(x ?? 0) } // at = [body, x, y, z]: worn by that body
  return v
}

// ---- field types ----------------------------------------------------------------------------
const NUMERIC = new Set(['f32', 'u8', 'u16', 'u32', 'i8', 'i16', 'i32', 'time'])
const ARRAYS = { f32: Float32Array, u8: Uint8Array, u16: Uint16Array, u32: Uint32Array, i8: Int8Array, i16: Int16Array, i32: Int32Array, time: Float64Array, bool: Uint8Array }

// Input fields: the player's hands, written each step by the platform. Their starts are key bindings.
export const INPUT_TYPES = new Set(['button', 'stick', 'aim'])
function inputValue(type) {
  if (type === 'button') return { held: false, pressed: false, released: false, time: 0, quiet: 0, label: '' }
  if (type === 'stick') return { right: 0, forward: 0 }
  return { turn: 0, tilt: 0, locked: true, sensitivity: 3 }
}

export function defaultFor(type) {
  if (INPUT_TYPES.has(type)) return inputValue(type)
  if (Array.isArray(type)) return type[0] // a choice: its first word
  if (typeof type !== 'string') return 0
  const list = type.match(/^(\w+)\[(\d*)\]$/)
  if (list) {
    const [, base, n] = list
    if (n === '') return []
    return ARRAYS[base] ? new ARRAYS[base](Number(n)) : new Array(Number(n)).fill(defaultFor(base))
  }
  if (NUMERIC.has(type)) return 0
  if (type === 'bool') return false
  if (type === 'vec2f') return vec('xy', null, 2)
  if (type === 'vec3f' || type === 'position') return vec('xyz', null, 3)
  if (type === 'vec4f' || type === 'quat') return vec('xyzw', type === 'quat' ? [0, 0, 0, 1] : null, 4)
  if (type === 'text') return ''
  if (type === 'thing' || type === 'player') return null
  if (type === 'range') return { value: 0, min: 0, max: 1 }
  return 0
}
const WHOLE = { u8: [0, 255], u16: [0, 65535], u32: [0, 4294967295], i8: [-128, 127], i16: [-32768, 32767], i32: [-2147483648, 2147483647] }
function coerce(type, value) {
  // a whole number is held in its type's range, its fraction dropped; what is no number reads 0
  if (typeof type === 'string' && WHOLE[type] && value !== undefined) { const [lo, hi] = WHOLE[type], v = Math.trunc(Number(value)); return v > hi ? hi : v < lo ? lo : v || 0 }
  if (INPUT_TYPES.has(type)) return value && typeof value === 'object' && !Array.isArray(value) ? value : inputValue(type)
  if (value === undefined) return defaultFor(type)
  if (type === 'vec2f') return vec('xy', value, 2)
  if (type === 'position' && value?.length >= 4) return vec('at', value, 4) // [space, x, y, z]
  if (type === 'vec3f' || type === 'position') return vec('xyz', value, 3)
  if (type === 'vec4f' || type === 'quat') return vec('xyzw', value, 4)
  if (typeof type === 'string') {
    const list = type.match(/^(\w+)\[(\d+)\]$/)
    if (list && ARRAYS[list[1]] && !(value instanceof ARRAYS[list[1]])) { const a = defaultFor(type); a.set?.(Array.from(value).slice(0, a.length)); return a }
  }
  return value
}

// ---- the world ------------------------------------------------------------------------------
export const world = {
  things: new Set(),
  byProp: new Map(), // property -> Set of things
  defs: new Map(), // property -> { schema, starts, local, module }
  version: 1,
  moved: new Set(), // bare things placed, moved or unplaced since the solids last looked
  cursors: new Map(), // changed() call site -> version it last saw
  ended: new Map(), // property -> things whose property ended this step
  endedNext: new Map(),
  site: '', // the tool or property currently stepping, for changed()
  nextId: 1,
  scope: '', // a folder's own tools, while they step, see only things with a property of that folder
}
export const time = { now: 0, scale: 1 }

// Built-in properties: their shapes, from the reference.
const BUILTIN = {
  at: (v) => vec('at', v, 4),
  size: (v) => vec('xyz', v ?? [1, 1, 1], 3),
  rotation: (v) => vec('xyz', v, 3),
  color: (v) => vec('lch', v, 3),
  velocity: (v) => vec('xyz', v, 3),
}

export function defineProperty(name, mod) {
  world.defs.set(name, { schema: mod.schema, starts: mod.starts, local: mod.local, module: mod })
  // A file's top level may spawn things with its own property before the file finishes loading:
  // give those the property's shape now.
  for (const t of world.byProp.get(name) || []) { const raw = t.__raw; raw[name] = propValue(name, plain(raw[name]), t) }
}

function propValue(name, value, thing) {
  if (BUILTIN[name]) { const v = BUILTIN[name](value); v.__owner = makeToucher(thing, name); return v }
  const def = world.defs.get(name)
  const schema = def?.schema
  if (PLAIN.has(name)) {
    if (name === 'press') return watch({ pressed: false, held: false, released: false, ...(value || {}) }, thing, name)
    if (name === 'scroll') return watch({ x: 0, y: 0, end: 0, ...(value || {}) }, thing, name)
    return value
  }
  if (schema === undefined || schema === null) {
    // Library or built-in properties with no file here (physics/body, shape/box, fx/emit, text,
    // style...): kept as given.
    if (value && typeof value === 'object' && !Array.isArray(value)) return watch({ ...value }, thing, name)
    return value === undefined ? true : value
  }
  if (typeof schema === 'string' || Array.isArray(schema)) return coerce(schema, value === true && schema !== 'bool' ? undefined : value ?? def.starts)
  const obj = {}
  for (const [field, type] of Object.entries(schema)) {
    const given = value && field in value ? value[field] : def.starts?.[field]
    obj[field] = coerce(type, given)
  }
  if (value && typeof value === 'object') for (const k of Object.keys(value)) if (!(k in obj)) obj[k] = value[k]
  return watch(obj, thing, name)
}

// every write to a thing's property is told here: when it was, and, of what places it, that it may have moved
const PLACES = new Set(['at', 'size', 'rotation', 'passable', 'physics/body', 'motion/move', 'ends'])
export function noted(raw, name) { raw.__v[name] = raw.__last = ++world.version; if (PLACES.has(name)) world.moved.add(raw) }
function makeToucher(thing, name) { return PLACES.has(name) ? { touch() { noted(thing, name) } } : { touch() { thing.__v[name] = thing.__last = ++world.version } } }

// A property object reports writes, so changed() can see them.
function watch(obj, thing, name) {
  return new Proxy(obj, {
    // (what an avatar wears over its own is a list from the start, so a game can put one garment in its place)
    get(o, k) { if (k === 'wears' && name === 'avatar' && o.wears === undefined) o.wears = []; return o[k] },
    set(o, k, v) {
      const def = world.defs.get(name)
      const type = def?.schema && typeof def.schema === 'object' ? def.schema[k] : undefined
      o[k] = type ? coerce(type, v) : v
      noted(thing, name)
      return true
    },
  })
}

// Library properties that come with another: an avatar is animated by lib/motion.
const IMPLIED = { avatar: ['motion'] }

// Built-in properties with no shape of their own: boxes, players, lifetimes, cameras.
const PLAIN = new Set(['style', 'class', 'text', 'children', 'press', 'scroll', 'player', 'ends', 'camera', 'passable'])

// Properties the library gives, drawn and moved by the porter whether or not the game has a file for them.
const LIBRARY = new Set(['avatar', 'motion'])

const RESERVED = new Set(['__v', '__props', '__id', '__alive', '__shape', '__last', '__name', 'then', 'toJSON'])

// Every folder any property has been under ("physics" of "physics/body"): a read of t.name looks for a
// folder only when name is one, so the common read costs no scan of the thing's properties.
const FOLDERS = new Set()
function hasFolder(o, prefix) {
  const p = prefix + '/'
  for (const n of o.__props) if (n.startsWith(p)) return true
  return false
}
function folderView(o, prefix) {
  const base = o.__props.has(prefix) ? o[prefix] : {}
  return new Proxy(base, {
    get(b, name) {
      if (typeof name !== 'string') return b[name]
      const full = prefix + '/' + name
      if (hasFolder(o, full)) return folderView(o, full)
      if (o.__props.has(full)) return o[full]
      return b[name]
    },
    set(b, name, v) {
      const full = prefix + '/' + name
      if (o.__props.has(full) || world.defs.has(full)) setProp(o.__self, full, v)
      else b[name] = v
      return true
    },
    has(b, name) { return o.__props.has(prefix + '/' + name) || name in b },
  })
}

export class Thing {
  constructor() {
    this.__v = {} // property -> version of its last write
    this.__last = 0 // and of the last of them all
    this.__props = new Set()
    this.__id = world.nextId++
    this.__alive = true
    this.__shape = 0 // counts the properties it has gained and lost
  }
}

// t.a = {...} adds or rewrites property a; delete t.a removes it; other names are this device's own.
function thingProxy(t) {
  return new Proxy(t, {
    get(o, k) {
      if (o.__alive && !FOLDERS.has(k)) return o[k] // (nearly every read there is)
      if (typeof k === 'string' && !RESERVED.has(k) && !o.__alive && (o.__props.has(k) || world.defs.has(k) || BUILTIN[k])) return undefined
      // A folder's properties read as t.folder.name as well as t['folder/name'].
      if (typeof k === 'string' && FOLDERS.has(k) && o.__alive && hasFolder(o, k)) return folderView(o, k)
      return o[k]
    },
    set(o, k, v, recv) {
      // (a library's property, which no file of the game defines, counts as one too: a person given their avatar
      // mid-game, as a street gives its people theirs as you come near, is drawn as one given it at the start)
      if (typeof k === 'string' && !RESERVED.has(k) && (world.defs.has(k) || BUILTIN[k] || PLAIN.has(k) || LIBRARY.has(k) || o.__props.has(k) || k.includes('/'))) {
        setProp(recv, k, v)
        return true
      }
      o[k] = v
      return true
    },
    deleteProperty(o, k) {
      if (o.__props.has(k)) removeProp(o, k)
      else delete o[k]
      return true
    },
    has(o, k) { return o.__alive && (k in o) },
  })
}

function setProp(t, name, value) {
  const raw = t.__raw || t
  const had = raw.__props.has(name)
  if (had && BUILTIN[name] && Array.isArray(value)) { // writing a whole vector in place
    const cur = raw[name]
    for (let i = 0; i < cur.length; i++) cur[i] = i === 0 && name === 'at' && value[0] && typeof value[0] === 'object' ? value[0] : Number(value[i] ?? cur[i])
  } else if (had && value && typeof value === 'object' && !Array.isArray(value) && typeof world.defs.get(name)?.schema === 'object') {
    raw[name] = propValue(name, { ...plain(raw[name]), ...value }, t)
  } else raw[name] = propValue(name, value, t)
  noted(raw, name)
  if (!had) {
    for (const extra of IMPLIED[name] || []) if (!raw.__props.has(extra)) setProp(t, extra, {})
    raw.__props.add(name)
    if (name.includes('/')) { const parts = name.split('/'); for (let i = 1; i < parts.length; i++) FOLDERS.add(parts.slice(0, i).join('/')) }
    let set = world.byProp.get(name)
    if (!set) world.byProp.set(name, (set = new Set()))
    set.add(t); set.turns = (set.turns || 0) + 1; members++; raw.__shape++
  }
}
function plain(o) { return o && typeof o === 'object' ? { ...o } : o }

function removeProp(raw, name) {
  raw.__props.delete(name); raw.__shape++
  const t = raw.__self
  const set = world.byProp.get(name)
  if (set) { set.delete(t); set.turns = (set.turns || 0) + 1 }
  members++; raw.__last = ++world.version; if (PLACES.has(name)) world.moved.add(raw)
  let g = world.endedNext.get(name)
  if (!g) world.endedNext.set(name, (g = []))
  g.push(t)
  delete raw[name]
}

// ---- the tools a game calls -----------------------------------------------------------------
export function spawn(props = {}) {
  const raw = new Thing()
  const t = thingProxy(raw)
  raw.__self = t
  raw.__raw = raw
  world.things.add(t)
  for (const [k, v] of Object.entries(props)) setProp(t, k, v)
  return t
}

export function destroy(t) {
  if (!t || !t.__alive) return
  const raw = t.__raw
  // a box's children go with it (a menu rebuilt by destroying its root takes its old buttons along)
  const kids = Array.isArray(t.children) ? [...t.children] : null
  for (const name of [...raw.__props]) removeProp(raw, name)
  raw.__alive = false
  world.things.delete(t)
  if (kids) for (const c of kids) if (c && c.__raw) destroy(c)
}

// having(...): a live query, read again each time it is looped over, so a game may keep one (and
// export it to its shaders as name_count() / name_k(i)); .next() reads the first thing as before
export class Query {
  constructor(names) { this.names = names }
  [Symbol.iterator]() { return each(...this.names) }
  next() { return (this.it ||= each(...this.names)).next() }
}
export function having(...names) { return new Query(names) }

function* each(...names) {
  // a copy, so things made or ended while the caller loops do not change its loop; kept until a
  // thing gains or loses a property, as most steps read the same sets many times
  const { list, raws } = thoseWith(names), scope = world.scope, at = members
  for (let i = 0; i < list.length; i++) {
    const raw = raws[i]
    if (!raw.__alive || (scope && !hasFolder(raw, scope))) continue
    if (at === members || names.every((n) => raw.__props.has(n))) yield list[i]
  }
}
let members = 0
const snaps = new Map(), NONE = { at: -1, list: [], raws: [] }
// the things with all of these properties, and each one bare, as they stand until a property comes or goes
export function thoseWith(names) {
  const key = names.length === 1 ? names[0] : names.join('|')
  let snap = snaps.get(key)
  if (snap && snap.at === members) return snap
  // (kept too while others' properties come and go: only these names' own count)
  let turns = 0
  if (snap) { for (const n of names) turns += world.byProp.get(n)?.turns || 0; if (turns === snap.turns) { snap.at = members; return snap } }
  turns = 0
  let smallest = null
  for (const n of names) {
    const s = world.byProp.get(n)
    if (!s || !s.size) return NONE
    turns += s.turns || 0
    if (!smallest || s.size < smallest.size) smallest = s
  }
  if (!smallest) return NONE
  const list = [], raws = []
  for (const t of smallest) { const raw = t.__raw || t; if (names.length === 1 || names.every((n) => raw.__props.has(n))) { list.push(t); raws.push(raw) } }
  snaps.set(key, (snap = { at: members, turns, list, raws }))
  return snap
}

export function* changed(...names) {
  // changed(n, a, ...): once each time a number of a's crosses a multiple of n (0: at any change)
  if (typeof names[0] === 'number') { yield* crossed(names[0], names.slice(1)); return }
  names = names.map((n) => String(n).split('.')[0]) // "physics/body.mass": a field's change is its property's
  const key = world.site + '|' + names.join(',')
  const since = world.cursors.get(key) ?? 0
  const now = world.version
  world.cursors.set(key, now)
  for (const t of having(...names)) if (names.some((n) => (t.__raw.__v[n] ?? 0) > since)) yield t
}

const crossings = new Map() // call site -> things -> what each stood at
function* crossed(n, names) {
  const key = world.site + '|' + n + '|' + names.join(',')
  let seen = crossings.get(key)
  if (!seen) crossings.set(key, (seen = new WeakMap()))
  const nums = (v) => (typeof v === 'number' ? [v] : v && typeof v === 'object' ? Object.values(v).filter((x) => typeof x === 'number') : [])
  const bare = names.map((x) => String(x).split('.')[0])
  for (const t of having(...bare)) {
    const now = names.flatMap((x) => { const [p, f] = String(x).split('.'); return nums(f ? t[p]?.[f] : t[p]) }).map((v) => (n > 0 ? Math.floor(v / n) : v)).join()
    if (seen.get(t.__raw) !== now) { seen.set(t.__raw, now); yield t }
  }
}
// watch(thing, fn): fn(thing) after each write to it, until it is gone. Answers what stops it.
const watches = new Set()
export function watchThing(t, fn) { const w = { t, fn, v: 0 }; watches.add(w); return () => watches.delete(w) }
export function tellWatches(record = () => {}) {
  for (const w of watches) {
    if (!w.t.__alive) { watches.delete(w); continue }
    let v = 0
    for (const k in w.t.__v) if (w.t.__v[k] > v) v = w.t.__v[k]
    if (w.v && v > w.v) { try { w.fn(w.t) } catch (e) { record(e) } }
    w.v = v || 1
  }
}

// ---- where a thing is in the world: its own at, or, on a body it rides, that body's at and turn with
// its own place and turn on it. out: [space, x, y, z, rotation y, x, z], as worldPosition of lib/space
const turnY = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c] }
const turnX = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c] }
const turnZ = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]] }
export const turnBy = (p, r) => (r ? turnY(turnX(turnZ(p, r[2] || 0), r[0] || 0), r[1] || 0) : p)
export function worldPosition(t, out = new Float64Array(7), deep = 0) {
  const a = t?.at, r = t?.rotation
  if (!a) return out
  const on = a[0]
  if (on && typeof on === 'object' && deep < 8) {
    const base = worldPosition(on, new Float64Array(7), deep + 1), br = [base[5], base[4], base[6]]
    const p = turnBy([a[1], a[2], a[3]], br)
    out[0] = base[0]; out[1] = base[1] + p[0]; out[2] = base[2] + p[1]; out[3] = base[3] + p[2]
    if (!r || (!r[0] && !r[1] && !r[2])) { out[4] = base[4]; out[5] = base[5]; out[6] = base[6] }
    else {
      // both turns as one: where its axes go
      const f = turnBy(turnBy([0, 0, 1], r), br), u = turnBy(turnBy([0, 1, 0], r), br), x = turnBy(turnBy([1, 0, 0], r), br)
      out[5] = Math.asin(Math.max(-1, Math.min(1, -f[1]))); out[4] = Math.atan2(f[0], f[2]); out[6] = Math.atan2(x[1], u[1])
    }
    return out
  }
  out[0] = typeof on === 'number' ? on : 0; out[1] = a[1]; out[2] = a[2]; out[3] = a[3]
  out[4] = r ? r[1] : 0; out[5] = r ? r[0] : 0; out[6] = r ? r[2] : 0
  return out
}
const NEAR = new Float64Array(7), FROM = new Float64Array(7)

export function* near(t, reach, ...names) {
  let space, x, y, z
  if (Array.isArray(t) && !t.__raw) [space, x, y, z] = t
  else { if (!t?.at) return; [space, x, y, z] = worldPosition(t, FROM) }
  const r2 = reach * reach
  const pool = names.length ? having(...names) : world.things
  for (const o of pool) {
    if (o === t) continue
    const a = o.at
    if (!a) continue
    const b = typeof a[0] === 'object' && a[0] ? worldPosition(o, NEAR) : a // (one that rides another is where that one takes it)
    if (b[0] !== space) continue
    const dx = b[1] - x, dy = b[2] - y, dz = b[3] - z
    if (dx * dx + dy * dy + dz * dz <= r2) yield o
  }
}

export function gone(name) { return world.ended.get(name) || [] }

// End of each step: 'ends' times run out, gone() lists move on.
export function settle() {
  for (const t of having('ends')) if (t.ends > 0 && time.now >= t.ends) destroy(t)
  world.ended = world.endedNext
  world.endedNext = new Map()
}

export function reset() {
  world.things.clear(); world.byProp.clear(); snaps.clear(); members++; world.moved.clear(); world.cursors.clear(); world.ended.clear(); world.endedNext.clear()
  world.version = 1
  time.now = 0
}

// intersecting([space, x0, y0, z0, x1, y1, z1, radius], ...properties): the things with those
// properties whose box (at, size, rotation) the capsule from (x0,y0,z0) to (x1,y1,z1) touches.
export function* intersecting(cap, ...names) {
  // [space, x, y, z, side]: in a cube
  if (cap.length === 5) { const h = cap[4] / 2; for (const t of having(...names)) { const a = t.at, s = t.size || [1, 1, 1]; if (a && a[0] === cap[0] && Math.abs(a[1] - cap[1]) <= h + s[0] / 2 && Math.abs(a[2] - cap[2]) <= h + s[1] / 2 && Math.abs(a[3] - cap[3]) <= h + s[2] / 2) yield t } return }
  const [sp, x0, y0, z0, x1, y1, z1, r = 0] = cap
  for (const t of having(...names)) {
    const a = t.at
    if (!a || a[0] !== sp) continue
    const s = t.size || [1, 1, 1], ro = t.rotation
    // the segment in the box's own frame (undo YXZ rotation)
    const local = (x, y, z) => {
      let px = x - a[1], py = y - a[2], pz = z - a[3]
      if (ro && (ro[0] || ro[1] || ro[2])) {
        const cy = Math.cos(-ro[1]), sy = Math.sin(-ro[1]); [px, pz] = [px * cy + pz * sy, -px * sy + pz * cy]
        const cx = Math.cos(-ro[0]), sx = Math.sin(-ro[0]); [py, pz] = [py * cx - pz * sx, py * sx + pz * cx]
        const cz = Math.cos(-ro[2]), sz = Math.sin(-ro[2]); [px, py] = [px * cz - py * sz, px * sz + py * cz]
      }
      return [px, py, pz]
    }
    const p = local(x0, y0, z0), q = local(x1, y1, z1)
    const hx = Math.abs(s[0]) / 2, hy = Math.abs(s[1]) / 2, hz = Math.abs(s[2]) / 2
    const d2 = (u) => {
      const x = p[0] + (q[0] - p[0]) * u, y = p[1] + (q[1] - p[1]) * u, z = p[2] + (q[2] - p[2]) * u
      const dx = Math.max(Math.abs(x) - hx, 0), dy = Math.max(Math.abs(y) - hy, 0), dz = Math.max(Math.abs(z) - hz, 0)
      return dx * dx + dy * dy + dz * dz
    }
    let lo = 0, hi = 1
    for (let i = 0; i < 24; i++) { const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3; if (d2(m1) <= d2(m2)) hi = m2; else lo = m1 }
    if (Math.min(d2((lo + hi) / 2), d2(0), d2(1)) <= r * r) yield t
  }
}

// what a write like `t.shape.box = v` becomes (puts.js)
export function putIn(on, folder, name) {
  return { set v(x) { if (on?.__raw && on[folder] === undefined) on[folder + '/' + name] = x; else on[folder][name] = x } }
}
