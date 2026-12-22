// lib/way, the porter's own: the way over the floors from one place to another, round walls and through doors.
// Everyone after the same goal shares one map of it: laid outward from the goal over cells half a meter wide, a
// little each step, so a crowd costs what one does. It minds what stands still and nobody who walks.
import { time, having } from '../things.js'
import { raycast, blocked } from '../physics.js'
const CELL = 0.5, MOST = 24000, LONG = 1.5 // milliseconds of laying in one step
// who walks or is thrown about is no wall; a door or a lift that something turns is
const mover = (t) => { const p = t['physics/body']; return !!t.player || t['motion/move'] !== undefined || t['way/walks'] !== undefined || t['way/body'] !== undefined || (p !== undefined && !p?.fixed && (!p?.kinematic || !!p?.upright)) }
const clock = () => (globalThis.performance ? performance.now() : Date.now())
const bodyOf = (b = {}) => ({ wide: b.wide ?? 0.6, tall: b.tall ?? 1.8, step: b.step ?? 0.4, drop: b.drop ?? 1.2, jump: typeof b.jump === 'number' ? b.jump : b.jump ? 1.2 : 0, slope: b.slope ?? 1, cost: typeof b.cost === 'function' ? b.cost : null, flies: !!(b.flies || b.swims), feet: b.feet })
// a thing, or [space, x, y, z]: its feet
function feetOf(o, b) {
  const t = Array.isArray(o) || ArrayBuffer.isView(o) || typeof o?.at === 'function' || !o?.at ? null : o, a = t ? t.at : o, up = b.feet ?? (t ? (t.size?.[1] ?? 0) / 2 : 0)
  return { space: +a[0], x: a[1], y: a[2] - up, z: a[3], thing: t }
}
// the floors under a point between two heights, highest first, each with room to stand
function floors(space, x, z, from, to, tall, skip) {
  const o = []
  let y = from
  for (let i = 0; i < 6 && y > to; i++) {
    const h = raycast([space, x, y, z], [0, -1, 0], y - to, skip)
    if (!h) break
    if (h.distance < 1e-3) { y -= 0.25; continue } // it began in something solid
    if (h.ny > 0.5) { const roof = raycast([space, x, h.y + 0.05, z], [0, 1, 0], tall - 0.05, skip); if (!roof) o.push(h.y) }
    y = h.y - 0.05
  }
  return o
}
// nothing in the way between two places as wide and as tall as the body
function open(space, ax, ay, az, bx, by, bz, b, skip) {
  const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz)
  if (d < 1e-4) return true
  const y = Math.max(ay, by) + b.step + 0.05, top = Math.max(ay, by) + b.tall * 0.9, sx = (-dz / d) * b.wide * 0.45, sz = (dx / d) * b.wide * 0.45
  for (const s of [0, 1, -1]) if (raycast([space, ax + sx * s, y, az + sz * s], [dx, 0, dz], d, skip)) return false
  return !raycast([space, ax, top, az], [dx, 0, dz], d, skip)
}
// straight over the floor from one to the other: how far it can be walked, and whether that is all of it
export function walk(from, to, body) {
  const b = bodyOf(body), f = feetOf(from, b), g = feetOf(to, b), dx = g.x - f.x, dz = g.z - f.z, d = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(d / CELL)), o = { clear: false, far: 0, x: f.x, y: f.y, z: f.z }
  if (f.space !== g.space) return o
  const skip = (t) => t === f.thing || t === g.thing || mover(t)
  let y = floors(f.space, f.x, f.z, f.y + b.step + 0.1, f.y - b.drop - 1, 0.5, skip)[0] ?? f.y
  for (let i = 1; i <= n; i++) {
    const x = f.x + (dx * i) / n, z = f.z + (dz * i) / n, at = floors(f.space, x, z, y + b.step + 0.1, y - b.drop - 0.1, b.tall * 0.9, skip)[0]
    if (at === undefined || !open(f.space, o.x, y, o.z, x, at, z, b, skip)) return o
    y = at; o.x = x; o.y = y; o.z = z; o.far = (d * i) / n
  }
  o.clear = Math.abs(g.y - y) < Math.max(1, b.tall * 0.7)
  return o
}
// a leap: over a gap or up a ledge, its arc clear
export function leap(from, to, body) {
  const b = bodyOf(body), f = feetOf(from, b), g = feetOf(to, b), d = Math.hypot(g.x - f.x, g.z - f.z), up = b.jump || 1.2, skip = (t) => t === f.thing || t === g.thing || mover(t), y = Math.max(f.y, g.y) + 0.3
  const can = f.space === g.space && g.y - f.y <= up && d <= up * 4
  return { clear: can && !raycast([f.space, f.x, y, f.z], [g.x - f.x, 0, g.z - f.z], d || 0.01, skip), far: d, x: g.x, y: g.y, z: g.z }
}

const maps = new Map() // the goal's cell and the body's size -> its map
const cell = (v) => Math.round(v / CELL)
// the floor plan one size of body walks on: the floors of each cell and which steps between them are clear, looked at
// once and kept a while (a door may open), so that a goal that moves is only counted out again, not looked for again
const plans = new Map(), KEEP = 6
const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
const EDGE = 1.37 // where the bands of height meet: not at 0 or 3, where floors are
class Plan {
  constructor(space, b, skip) { this.space = space; this.b = b; this.skip = skip; this.cells = new Map(); this.used = time.now }
  // the floors at a cell from a step's reach over y to as far under it: nodes, each with its steps
  cell(ix, iz, y) {
    const k = ix * 65536 + iz, all = this.cells.get(k), band = Math.floor((y + EDGE) / 3)
    let c = all?.get(band)
    if (c && time.now - c.when < c.good && time.now >= c.when) return c.nodes
    const { b } = this, x = ix * CELL, z = iz * CELL, lo = band * 3 - EDGE, nodes = floors(this.space, x, z, lo + 3 + 0.05, lo - 0.001, b.tall * 0.9, this.skip).filter((h) => { if (h < lo || h >= lo + 3) return false; const from = b.step + 0.06, tall = Math.max(0.1, b.tall * 0.9 - from); return !blocked(this.space, x, h + from + tall / 2, z, Math.max(0.15, b.wide * 0.35), tall, this.skip) }).map((h) => c?.nodes.find((n) => Math.abs(n.y - h) < 0.02) || { ix, iz, x, y: h, z, steps: null, when: 0 })
    c = { nodes, when: time.now, good: KEEP + ((ix * 7 + iz * 13) & 7) * 0.5 }
    if (all) all.set(band, c); else this.cells.set(k, new Map([[band, c]]))
    return nodes
  }
  near(ix, iz, lo, hi) { const o = []; for (let band = Math.floor((lo + EDGE) / 3); band <= Math.floor((hi + EDGE) / 3); band++) for (const n of this.cell(ix, iz, band * 3 - EDGE + 1)) if (n.y >= lo && n.y <= hi) o.push(n); return o }
  // who could come onto a node in one step: [node, meters or more, whether by a jump]
  onto(n) {
    if (n.steps && time.now - n.when < KEEP && time.now >= n.when) return n.steps
    const { b } = this, rise = Math.max(b.step, b.jump), o = [], beside = []
    // straight on, then across a corner where both cells beside it can be stood in too
    for (const [dx, dz] of AROUND) {
      if (dx && dz && !(beside[dx + 1] && beside[dz + 5])) continue
      for (const m of this.near(n.ix + dx, n.iz + dz, n.y - rise - 0.01, n.y + b.drop + 0.01)) {
        // (each cell was looked at as wide as the body: between two of them only what is thin could stand)
        if (!(dx && dz)) { const y = Math.max(m.y, n.y) + b.step + 0.05; if (raycast([this.space, m.x, y, m.z], [n.x - m.x, 0, n.z - m.z], CELL, this.skip)) continue; beside[dx ? dx + 1 : dz + 5] = true }
        const jump = n.y - m.y > b.step + 0.01, len = dx && dz ? CELL * Math.SQRT2 : CELL
        o.push([m, len * (b.cost ? Math.max(0.1, +b.cost(m.x, m.y, m.z, this.space) || 1) : 1) + (jump ? 2 : 0), jump])
      }
    }
    n.steps = o; n.when = time.now
    return o
  }
}
function planOf(space, b, size) { const k = space + ':' + size; let p = plans.get(k); if (!p) plans.set(k, (p = new Plan(space, b, mover))); p.used = time.now; return p }
class Laid {
  constructor(g, b, plan) {
    this.g = g; this.b = b; this.plan = plan; this.at = new Map(); this.heap = []; this.count = 0; this.born = time.now
    // from the cell the goal stands in, or the one beside it that can be stood in
    let best = null, d = Infinity
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const n of plan.near(cell(g.x) + dx, cell(g.z) + dz, g.y - 3, g.y + b.step + 0.3)) { const e = Math.hypot(n.x - g.x, n.z - g.z) + Math.abs(n.y - g.y) * 2; if (e < d) { d = e; best = n } }
    if (best) this.put(best, 0, null, false)
  }
  put(n, cost, next, jump) { const was = this.at.get(n); if (was) { if (was.done || was.cost <= cost) return; was.cost = cost; was.next = next; was.jump = jump; this.push(was); return } const e = { n, x: n.x, y: n.y, z: n.z, cost, next, jump, done: false }; this.at.set(n, e); this.count++; this.push(e) }
  push(n) { const h = this.heap, e = { n, c: n.cost }; let i = h.push(e) - 1; while (i) { const p = (i - 1) >> 1; if (h[p].c <= e.c) break; h[i] = h[p]; i = p } h[i] = e }
  pop() { const h = this.heap, top = h[0], e = h.pop(); if (h.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= h.length) break; if (c + 1 < h.length && h[c + 1].c < h[c].c) c++; if (h[c].c >= e.c) break; h[i] = h[c]; i = c } h[i] = e } return top }
  get over() { return !this.heap.length || this.count > MOST }
  lay() { const { n, c } = this.pop(); if (n.done || c > n.cost) return; n.done = true; for (const [m, len, jump] of this.plan.onto(n.n)) this.put(m, n.cost + len, n, jump) }
  under(f) {
    const ix = cell(f.x), iz = cell(f.z)
    let best = null, d = Infinity
    for (let r = 0; r < 2 && !best; r++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
      const all = this.plan.cells.get((ix + dx) * 65536 + iz + dz); if (!all) continue
      for (const c of all.values()) for (const q of c.nodes) { if (Math.abs(q.y - f.y) > 1) continue; const n = this.at.get(q); if (!n?.done) continue; const e = n.cost + Math.hypot(n.x - f.x, n.z - f.z); if (e < d) { best = n; d = e } }
    }
    return best
  }
}
let tick = -1, left = 0, turns = 0
const sizeOf = (b) => [b.wide, b.tall, b.step, b.drop, b.jump].map((v) => Math.round(v * 5)).join('/') + (b.cost ? 'c' : '')
const ids = new WeakMap(), idOf = (t) => { let i = ids.get(t); if (!i) ids.set(t, (i = ++idN)); return i }
let idN = 0
const kept = new WeakMap() // a traveller's answer, good for a moment
export function way(from, to, body) {
  const b = bodyOf(body), f = feetOf(from, b), g = feetOf(to, b), dx = g.x - f.x, dy = g.y - f.y, dz = g.z - f.z, d = Math.hypot(dx, dz)
  const straight = (found) => ({ x: d > 1e-3 ? dx / d : 0, y: b.flies ? dy / (d || 1) : 0, z: d > 1e-3 ? dz / d : 0, jump: false, to: { x: g.x, y: g.y, z: g.z }, ground: f.y, far: d, clear: found, found, none: false })
  if (f.space !== g.space) return { ...straight(false), none: true }
  if (d < CELL * 1.5 && Math.abs(dy) < 1) return straight(true)
  if (b.flies) return straight(!raycast([f.space, f.x, f.y + b.tall / 2, f.z], [dx, dy, dz], Math.hypot(d, dy), (t) => t === f.thing || t === g.thing || mover(t)))
  if (time.now !== tick) { tick = time.now; left = LONG; for (const [k, m] of maps) if (time.now - m.used > 3 || time.now < m.used) maps.delete(k); for (const [k, p] of plans) if (time.now - p.used > 20 || time.now < p.used) plans.delete(k) }
  // a goal has the map it is reached by, and while that one is of where the goal was, the next one being laid. The next
  // is finished before another begins, or the map of a goal that runs would never reach anybody.
  const size = sizeOf(b), G = g.thing, place = cell(g.x / 2) + ':' + Math.round(g.y) + ':' + cell(g.z / 2), key = (G ? '#' + idOf(G) : place) + ':' + g.space + ':' + size
  let slot = maps.get(key)
  const far = (m) => Math.hypot(m.g.x - g.x, m.g.z - g.z) > 12 || Math.abs(m.g.y - g.y) > 6 // carried off, not walked
  if (!slot || far(slot.next || slot.cur)) maps.set(key, (slot = { cur: null, next: null, used: 0 }))
  slot.used = time.now
  const lay = () => { const m = new Laid(g, b, planOf(g.space, b, size)); m.place = place; m.wanted = time.now; return m }
  if (slot.next && (slot.next.over || time.now - slot.next.wanted > 0.1)) { slot.cur = slot.next; slot.next = null }
  if (!slot.next && (!slot.cur || slot.cur.place !== place || time.now - slot.cur.born > 4)) slot.next = lay()
  const m = slot.next || slot.cur
  let n = m.under(f)
  if (!n && !m.over) {
    if (left > 0) {
      const t0 = clock()
      while (!n && !m.over && clock() - t0 < left) { m.lay(); if (m.over || !(++turns & 7)) n = m.under(f) }
      if (!n) n = m.under(f)
      left -= clock() - t0
    }
    m.wanted = time.now
  }
  const none = !n && m.over
  if (!n && !none && slot.cur) n = slot.cur.under(f)
  if (!n) return { ...straight(false), none }
  // round the corner as soon as it is clear, not from cell to cell
  const k = f.thing && kept.get(f.thing)
  let aim = k && k.m === m && time.now - k.when < 0.2 && time.now >= k.when ? k.aim : null
  if (!aim || Math.hypot(aim.x - f.x, aim.z - f.z) < 0.3) {
    const line = [n]; for (let q = n; q.next && line.length < 8 && !q.jump; ) line.push((q = q.next))
    aim = line[1] || n
    for (const i of [7, 4, 2]) if (line[i] && walk([f.space, f.x, f.y, f.z], [f.space, line[i].x, line[i].y, line[i].z], { ...b, feet: 0 }).clear) { aim = line[i]; break }
    if (f.thing) kept.set(f.thing, { m, aim, when: time.now })
  }
  const ax = aim.x - f.x, az = aim.z - f.z, l = Math.hypot(ax, az)
  return { x: l > 1e-3 ? ax / l : 0, y: 0, z: l > 1e-3 ? az / l : 0, jump: !!n.jump, to: { x: aim.x, y: aim.y, z: aim.z }, ground: n.y, far: n.cost, clear: true, found: true, none: false }
}

// way/walks: { to or after, pace, near }: it goes by itself
export const properties = { 'way/walks': { schema: { to: 'any', after: 'any', pace: 'f32', near: 'f32', far: 'f32', found: 'bool', none: 'bool' }, starts: { pace: 1.5, near: 0 } } }
export function step(dt) {
  for (const t of having('way/walks', 'at')) {
    const w = t['way/walks'], goal = w.after?.at ? w.after : w.to
    if (!goal || !(w.pace > 0)) continue
    const s = way(t, goal, t['way/body'])
    if (w.far !== s.far) w.far = s.far
    if (w.found !== s.found) w.found = s.found
    if (w.none !== s.none) w.none = s.none
    if (!s.found || s.far <= Math.max(w.near || 0, 0.05)) continue
    const go = Math.min(w.pace * dt, s.far), up = (t.size?.[1] ?? 0) / 2, x = t.at[1] + s.x * go, z = t.at[3] + s.z * go
    const y = floors(t.at[0], x, z, t.at[2] - up + 0.6, t.at[2] - up - 3, 0.5, (q) => q === t || mover(q))[0]
    t.at[1] = x; t.at[3] = z
    if (y !== undefined) t.at[2] = y + up
    if (t.rotation) t.rotation.y = Math.atan2(-s.x, -s.z)
  }
}
