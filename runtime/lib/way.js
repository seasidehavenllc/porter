// lib/way, the porter's own: the way over the floors from one place to another, round walls and through doors.
// Everyone after the same goal shares one map of it: laid outward from the goal over cells half a meter wide, a
// little each step, so a crowd costs what one does. It minds what stands still and nobody who walks.
import { time, having } from '../things.js'
import { raycast } from '../physics.js'
const CELL = 0.5, MOST = 6000, LONG = 1.2 // milliseconds of laying in one step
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
class Laid {
  constructor(g, b, skip) { this.g = g; this.b = b; this.skip = skip; this.at = new Map(); this.heap = []; this.count = 0; this.born = time.now; this.used = time.now; const y = floors(g.space, g.x, g.z, g.y + b.step + 0.3, g.y - 6, 0.5, skip)[0] ?? g.y; this.add({ x: g.x, y, z: g.z, cost: 0, next: null, jump: false, done: false }) }
  find(ix, iz, y, near) { for (const n of this.at.get(ix + ',' + iz) || []) if (Math.abs(n.y - y) < near) return n; return null }
  add(n) { const k = cell(n.x) + ',' + cell(n.z), l = this.at.get(k); if (l) l.push(n); else this.at.set(k, [n]); this.count++; this.push(n) }
  push(n) { const h = this.heap, e = { n, c: n.cost }; let i = h.push(e) - 1; while (i) { const p = (i - 1) >> 1; if (h[p].c <= e.c) break; h[i] = h[p]; i = p } h[i] = e }
  pop() { const h = this.heap, top = h[0], e = h.pop(); if (h.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= h.length) break; if (c + 1 < h.length && h[c + 1].c < h[c].c) c++; if (h[c].c >= e.c) break; h[i] = h[c]; i = c } h[i] = e } return top }
  get over() { return !this.heap.length || this.count > MOST }
  // one cell more: who could step from beside it onto it
  lay() {
    const { n, c } = this.pop()
    if (n.done || c > n.cost) return
    n.done = true
    const { b, g, skip } = this, ix = cell(n.x), iz = cell(n.z), rise = Math.max(b.step, b.jump)
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      if (!dx && !dz) continue
      const x = (ix + dx) * CELL, z = (iz + dz) * CELL
      for (const y of floors(g.space, x, z, n.y + b.drop + 0.1, n.y - rise - 0.1, b.tall * 0.9, skip)) {
        const up = n.y - y
        if (up > rise + 0.01 || -up > b.drop + 0.01) continue
        const jump = up > b.step + 0.01, len = Math.hypot(n.x - x, n.z - z), cost = n.cost + len * (b.cost ? Math.max(0.1, +b.cost(x, y, z, g.space) || 1) : 1) + (jump ? 2 : 0)
        const was = this.find(ix + dx, iz + dz, y, 0.3)
        if (was && (was.done || was.cost <= cost)) continue
        if (!open(g.space, x, y, z, n.x, n.y, n.z, b, skip)) continue
        if (was) { was.cost = cost; was.next = n; was.jump = jump; this.push(was) } else this.add({ x, y, z, cost, next: n, jump, done: false })
      }
    }
  }
  under(f) { const ix = cell(f.x), iz = cell(f.z); let best = null, d = Infinity; for (let r = 0; r < 2 && !best; r++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) { const n = this.find(ix + dx, iz + dz, f.y, 1); if (n?.done && n.cost + Math.hypot(n.x - f.x, n.z - f.z) < d) { best = n; d = n.cost + Math.hypot(n.x - f.x, n.z - f.z) } } return best }
}
let tick = -1, left = 0
const sizeOf = (b) => [b.wide, b.tall, b.step, b.drop, b.jump].map((v) => Math.round(v * 5)).join('/') + (b.cost ? 'c' : '')
const last = new WeakMap() // a goal's thing -> the map laid for where it was, used until the new one reaches
const kept = new WeakMap() // a traveller's answer, good for a moment
export function way(from, to, body) {
  const b = bodyOf(body), f = feetOf(from, b), g = feetOf(to, b), dx = g.x - f.x, dy = g.y - f.y, dz = g.z - f.z, d = Math.hypot(dx, dz)
  const straight = (found) => ({ x: d > 1e-3 ? dx / d : 0, y: b.flies ? dy / (d || 1) : 0, z: d > 1e-3 ? dz / d : 0, jump: false, to: { x: g.x, y: g.y, z: g.z }, ground: f.y, far: d, clear: found, found, none: false })
  if (f.space !== g.space) return { ...straight(false), none: true }
  if (d < CELL * 1.5 && Math.abs(dy) < 1) return straight(true)
  if (b.flies) return straight(!raycast([f.space, f.x, f.y + b.tall / 2, f.z], [dx, dy, dz], Math.hypot(d, dy), (t) => t === f.thing || t === g.thing || mover(t)))
  if (time.now !== tick) { tick = time.now; left = LONG; for (const [k, m] of maps) if (time.now - m.used > 3 || time.now < m.used) maps.delete(k) }
  const size = sizeOf(b), key = [g.space, cell(g.x / 2), Math.round(g.y), cell(g.z / 2), size].join(':')
  let m = maps.get(key)
  if (!m || time.now - m.born > 8) { const old = m; maps.set(key, (m = new Laid(g, b, mover))); m.old = old || null }
  m.used = time.now
  let n = m.under(f)
  if (!n && !m.over && left > 0) {
    const t0 = clock()
    while (!n && !m.over && clock() - t0 < left) { for (let i = 0; i < 8 && !m.over; i++) m.lay(); n = m.under(f) }
    left -= clock() - t0
  }
  const none = !n && m.over
  const G = g.thing
  if (n) { m.old = null; if (G) { const l = last.get(G) || {}; l[size] = m; last.set(G, l) } } else if (!none) { const l = m.old || (G && last.get(G)?.[size]); if (l && l.g.space === g.space) n = l.under(f) }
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
