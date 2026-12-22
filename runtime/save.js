// What a player keeps. On Spawn a player's things follow them: what they earned is there the next time
// they come. The porter keeps them on the device: every shared field of this player's things, and, for a
// game whose world is the thing built (keepWorld), the room's changed and made things too.
//
// Not kept, as on Spawn's own terms: things and fields a file says are local, boxes, the player's hands
// (button, stick, aim), and things already on their way out (`ends`).
import * as T from './things.js'

const BOX = ['style', 'class', 'children', 'press', 'scroll']
const SKIP = new Set(['player', 'ends', ...BOX])
export const FORMAT = 1

export function createSaver(engine, { store, keepWorld = false, every = 5 } = {}) {
  const me = engine.me
  // what the files themselves made, in order: the same at every start, so a save finds them again
  const loaded = new Map([...T.world.things].map((t, i) => [t.__raw, t.__block ? 'b:' + t.__block : 'l:' + i]))
  const start = new Map() // key -> a loaded world thing's fields as the files made it
  let last = '', wait = every

  const own = (t) => t.player === me
  const local = (t) => { for (const p of t.__raw.__props) if (BOX.includes(p) || T.world.defs.get(p)?.local === true) return true; return false }
  const kept = (t) => t.__alive && !t.__remote && t.ends === undefined && (own(t) || (keepWorld && !t.player)) && !local(t)

  // a value as JSON, its type known: a time is kept as how long from now, a thing by its key in this save
  const enc = (v, type, keys, depth = 0) => {
    if (v === undefined || typeof v === 'function') return undefined
    if (v === null) return null
    if (typeof v === 'number') { if (!Number.isFinite(v)) return 0; return type === 'time' ? (v ? { $n: v - T.time.now } : 0) : v }
    if (typeof v !== 'object') return v
    if (depth > 6) return undefined
    if (v.__raw) return keys.has(v.__raw) ? { $t: keys.get(v.__raw) } : null
    if (v === me) return { $me: 1 }
    const inner = typeof type === 'string' ? type.replace(/\[\d*\]$/, '') : undefined
    if (ArrayBuffer.isView(v) || Array.isArray(v)) return Array.from(v, (x) => { const e = enc(x, inner, keys, depth + 1); return e === undefined ? null : e })
    const o = {}
    for (const k in v) { const e = enc(v[k], undefined, keys, depth + 1); if (e !== undefined) o[k] = e }
    return o
  }
  const dec = (v, things) => {
    if (v === null || typeof v !== 'object') return v
    if (Array.isArray(v)) return v.map((x) => dec(x, things))
    if ('$n' in v) return T.time.now + v.$n
    if ('$t' in v) return things.get(v.$t) || null
    if ('$me' in v) return me
    const o = {}
    for (const k in v) o[k] = dec(v[k], things)
    return o
  }
  const fieldsOf = (t, keys) => {
    const out = {}
    for (const p of t.__raw.__props) {
      if (SKIP.has(p)) continue
      const def = T.world.defs.get(p), schema = def?.schema, v = t.__raw[p]
      if (def?.module?.server === true && def.local) continue
      if (schema && typeof schema === 'object' && !Array.isArray(schema)) {
        const skip = new Set(Array.isArray(def.local) ? def.local : []), o = {}
        for (const f in v) {
          if (skip.has(f) || T.INPUT_TYPES.has(schema[f]) || !(f in schema)) continue
          const e = enc(v[f], schema[f], keys); if (e !== undefined) o[f] = e
        }
        out[p] = o
      } else { const e = enc(v, schema, keys); if (e !== undefined) out[p] = e }
    }
    return out
  }

  function take() {
    const things = [], keys = new Map(), list = []
    let n = 0
    for (const t of T.world.things) if (kept(t)) { const k = loaded.get(t.__raw) || 'm:' + n++; keys.set(t.__raw, k); list.push([k, t]) }
    for (const [k, t] of list) {
      const f = fieldsOf(t, keys)
      if (!own(t) && start.get(k) === JSON.stringify(f)) continue // the world as its files made it
      things.push([k, own(t) ? 1 : 0, f, t.name])
    }
    // (a world thing the files made that play took away)
    const gone = keepWorld ? [...loaded].filter(([raw, k]) => !raw.__alive && start.has(k)).map(([, k]) => k) : []
    return { format: FORMAT, things, gone }
  }
  function markStart() {
    if (!keepWorld) return
    const keys = new Map([...T.world.things].map((t) => [t.__raw, loaded.get(t.__raw)]))
    for (const t of T.world.things) if (kept(t) && !own(t)) start.set(loaded.get(t.__raw), JSON.stringify(fieldsOf(t, keys)))
  }

  function restore(text) {
    markStart()
    let s
    try { s = JSON.parse(text || 'null') } catch { s = null }
    if (!s || s.format !== FORMAT || !Array.isArray(s.things)) return 0
    const byKey = new Map()
    for (const t of T.world.things) { const k = loaded.get(t.__raw); if (k) byKey.set(k, t) }
    const put = []
    for (const [k, mine, f, name] of s.things) {
      let t = byKey.get(k)
      if (!t || (mine && !own(t))) {
        if (k[0] !== 'm') continue // a thing this version of the game has no more
        t = T.spawn(mine ? { player: me } : {}); if (name) t.name = name
        byKey.set(k, t)
      }
      put.push([t, f])
    }
    for (const [t, f] of put) for (const p in f) {
      const def = T.world.defs.get(p), schema = def?.schema
      // a property its files no longer say is left out; one of the library's is kept as given
      if (!def && !t.__raw.__props.has(p) && /^[a-z]/i.test(p) && !['at', 'size', 'rotation', 'color', 'velocity', 'text', 'camera', 'passable', 'avatar'].includes(p) && !p.includes('/')) continue
      try {
        const v = dec(f[p], byKey)
        if (schema && typeof schema === 'object' && !Array.isArray(schema)) {
          const known = {}
          for (const q in v) if (q in schema) known[q] = v[q]
          if (t.__raw.__props.has(p)) { const cur = t[p]; for (const q in known) cur[q] = known[q] } else t[p] = known
        } else t[p] = v
      } catch (e) { engine.record('save ' + p, e) }
    }
    for (const k of s.gone || []) { const t = byKey.get(k); if (t) T.destroy(t) }
    last = text
    return put.length
  }
  function save() {
    if (!store) return false
    let text
    try { text = JSON.stringify(take()) } catch (e) { engine.record('save', e); return false }
    if (text === last) return false
    if (text.length > 4 * 1024 * 1024) { engine.record('save', new Error('a player keeps 4 MB: this is ' + (text.length >> 20))); return false }
    try { store.set(text) } catch (e) { engine.record('save', e); return false }
    last = text
    return true
  }
  return { restore, save, take, forget() { last = ''; store?.set('') }, tick(dt) { wait -= dt; if (wait <= 0) { wait = every; save() } } }
}
