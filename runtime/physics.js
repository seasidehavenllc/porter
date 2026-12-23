// Physics: the built-in `physics/body` property, walking with `motion/move`, and `raycast`,
// on Rapier (an open-source physics engine). One physics world per place (space): places never touch.
//   physics/body: { shape: box | capsule | sphere | mesh, fixed, kinematic, upright, layer, mask }
//   a body's size is its thing's size; its pose is the thing's at and rotation (euler YXZ).
import RAPIER_MOD from '@dimforge/rapier3d-compat'
import { having, noted, thoseWith, world as W } from './things.js'
import { useLand, N as CELLS } from './land.js'

const RAPIER = RAPIER_MOD.default || RAPIER_MOD
export const GRAVITY = 9.81
let ready = false
let land = null // a game's land/ground.js: column(x, z, space) -> the ground's height there
let deep = null // the same land asked in three dimensions (./land.js); for a plain one the columns below serve
let floored = true // no lib/land and no ground of its own: nothing underfoot (a flat game, a place in the sky)
export function setLand(mod, asked = true) {
  floored = asked || !!mod
  land = mod && typeof mod.column === 'function' ? mod : null
  deep = useLand(mod)
  deep?.onChange((space, lo, hi) => { // a dig or a build: the pieces it touches are made again when next stood on
    const p = places.get(space)
    if (!p?.pieces) return
    const M = CELLS * deep.cell
    for (let x = Math.floor(lo[0] / M); x <= Math.floor(hi[0] / M); x++) for (let y = Math.floor(lo[1] / M); y <= Math.floor(hi[1] / M); y++) for (let z = Math.floor(lo[2] / M); z <= Math.floor(hi[2] / M); z++) {
      const k = x + ',' + y + ',' + z, c = p.pieces.get(k)
      if (c === undefined) continue
      if (c.collider) { p.ground.delete(c.collider.handle); p.world.removeCollider(c.collider, true) }
      p.pieces.delete(k)
    }
  })
}
const solidLand = () => deep && !deep.plain
// Land of three dimensions as colliders: its skin, a piece at a time, where a body is; a piece no one has been
// near for a while is let go.
function landUnder(p, x, y, z, r) {
  const M = CELLS * deep.cell
  for (let i = Math.floor((x - r) / M); i <= Math.floor((x + r) / M); i++) for (let j = Math.floor((y - r) / M); j <= Math.floor((y + r) / M); j++) for (let k = Math.floor((z - r) / M); k <= Math.floor((z + r) / M); k++) {
    const key = i + ',' + j + ',' + k
    let c = p.pieces.get(key)
    if (!c) {
      c = { collider: null, used: frame }
      try {
        const m = deep.mesh(p.space, i * M, j * M, k * M, deep.cell, 0)
        if (m) { const d = RAPIER.ColliderDesc.trimesh(new Float32Array(m.at), new Uint32Array(m.index), RAPIER.TriMeshFlags?.FIX_INTERNAL_EDGES); c.collider = p.world.createCollider(d); p.ground.add(c.collider.handle) }
      } catch (e) { if (!landUnder.told) { landUnder.told = true; console.warn('porter: land: ' + (e?.message || e)) } }
      p.pieces.set(key, c)
    }
    c.used = frame
  }
}
// The land as colliders: the flat floor under everything one slab at the lowest column's top, and
// 1 m cubes only where columns stand above it (only their faces: a column's cubes go down to its lowest
// neighbour). Out to LAND_HALF m each way: past it the hills are out of reach. A phone holds this for
// each place a thing moves in, so it is kept small.
const LAND_HALF = 128
function landColliders(world, space) {
  const n = 2 * LAND_HALF, H = new Int32Array(n * n)
  let base = Infinity
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    let h = 0
    try { h = Math.floor(land.column(i - LAND_HALF + 0.5, j - LAND_HALF + 0.5, space)) } catch { h = 0 }
    h = Number.isFinite(h) ? Math.max(-1000, Math.min(1000, h)) : 0
    H[i * n + j] = h
    if (h < base) base = h
  }
  const at = (i, j) => (i < 0 || j < 0 || i >= n || j >= n ? base : H[i * n + j])
  const out = []
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const h = H[i * n + j]
    if (h <= base) continue
    const low = Math.max(base, h - 64, Math.min(h, at(i + 1, j), at(i - 1, j), at(i, j + 1), at(i, j - 1)) - 1)
    for (let y = low; y < h; y++) out.push(i - LAND_HALF, y, j - LAND_HALF)
  }
  const made = [world.createCollider(RAPIER.ColliderDesc.cuboid(2000, 50, 2000).setTranslation(0, base - 50, 0))]
  if (out.length) made.push(world.createCollider(RAPIER.ColliderDesc.voxels(new Int32Array(out), { x: 1, y: 1, z: 1 })))
  return made
}
export async function initPhysics() { if (!ready) { await RAPIER.init(); ready = true } }

// Drawn solids: a thing is solid by its own drawn shape, with no physics/body. The renderer says
// which properties draw (setSolids) and gives a thing's shape: triangles in its unit box, or null
// for its box.
let solidKinds = [], solidShape = null, frame = 0, solidFrame = -1
export function setSolids(kinds, shape, spread = false) { solidKinds = kinds || []; solidShape = shape || null; solidFrame = -1; solidSpread = spread }
const solids = new Map() // thing -> { space, collider, key, versions }
const notSolid = new WeakMap() // thing -> the versions it was last found not solid at

const places = new Map() // space -> { world, controller, ground }
const bodies = new Map() // thing -> { space, body, collider, key }
const byHandle = new Map() // collider handle (per place) -> thing

function place(space) {
  let p = places.get(space)
  if (!p) {
    const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 })
    // (each step it looks through every body and collider for some it was not told of; all here are made and removed through it)
    world.mapNewSoftBodies = () => {}
    // The land: the game's land/ground.js heights (cubes stand to the floor of a column), else
    // flat ground at nought.
    const controller = world.createCharacterController(0.01)
    controller.setSlideEnabled(true)
    controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180)
    controller.setMinSlopeSlideAngle((60 * Math.PI) / 180)
    controller.enableSnapToGround(0.3)
    controller.setApplyImpulsesToDynamicBodies(true)
    p = { world, controller, space, ground: null, handles: new Map() }
    places.set(space, p)
  }
  return p
}

// The land of a place is made when something there first needs it: a thing that walks or falls, or a
// ray. The places a match never visits hold none.
function withLand(p) {
  if (solidLand()) {
    if (p.pieces) return p
    if (p.ground) for (const h of p.ground) { const c = p.world.getCollider(h); if (c) p.world.removeCollider(c, true) }
    p.ground = new Set(); p.pieces = new Map()
    return p
  }
  if (p.ground) return p
  const made = !floored ? [] : land ? landColliders(p.world, p.space) : [p.world.createCollider(RAPIER.ColliderDesc.cuboid(2000, 0.5, 2000).setTranslation(0, -0.5, 0))]
  p.ground = new Set(made.map((c) => c.handle))
  return p
}

// Euler YXZ (y turns left, 0 faces -z) to a quaternion.
export function quatYXZ(x, y, z) {
  const cx = Math.cos(x / 2), sx = Math.sin(x / 2), cy = Math.cos(y / 2), sy = Math.sin(y / 2), cz = Math.cos(z / 2), sz = Math.sin(z / 2)
  return {
    x: sx * cy * cz + cx * sy * sz,
    y: cx * sy * cz - sx * cy * sz,
    z: cx * cy * sz - sx * sy * cz,
    w: cx * cy * cz + sx * sy * sz,
  }
}

function groups(spec) {
  // Spawn layers are bits of 32; Rapier has 16. A layer folds onto its bit mod 16.
  const layer = Number(spec.layer ?? 0)
  const member = 1 << (layer % 16)
  let mask = spec.mask === undefined ? 0xffff : 0
  if (spec.mask !== undefined) for (let i = 0; i < 32; i++) if (Number(spec.mask) & (2 ** i)) mask |= 1 << (i % 16)
  return (member << 16) | mask
}

function shapeDesc(spec, size) {
  const sx = Math.max(0.001, Math.abs(size.x) / 2), sy = Math.max(0.001, Math.abs(size.y) / 2), sz = Math.max(0.001, Math.abs(size.z) / 2)
  if (spec.shape === 'capsule') { const r = Math.min(sx, sz); return RAPIER.ColliderDesc.capsule(Math.max(0.001, sy - r), r) }
  if (spec.shape === 'sphere' || spec.shape === 'ball') return RAPIER.ColliderDesc.ball(Math.max(sx, sy, sz))
  return RAPIER.ColliderDesc.cuboid(sx, sy, sz) // box, and for now mesh
}

// a thing's versions of what its body is made from: unchanged, and the body needs nothing this step
const same = (rec, v) => rec.va === (v.at || 0) && rec.vs === (v.size || 0) && rec.vr === (v.rotation || 0) && rec.vb === (v['physics/body'] || 0)
function mark(rec, v) { rec.va = v.at || 0; rec.vs = v.size || 0; rec.vr = v.rotation || 0; rec.vb = v['physics/body'] || 0 }
let syncs = 0

function remove(t, rec) {
  const p = places.get(rec.space)
  if (p) { p.handles.delete(rec.collider.handle); p.world.removeRigidBody(rec.body) }
  bodies.delete(t)
}

// Bodies follow their things: made, reshaped, moved or taken away as the things are.
let lastStamp = ''
export function syncBodies() {
  syncSolids()
  // (nothing written, come or gone since the last look: a thousand rays in one step look once)
  const stamp = W.version + ':' + W.nextId + ':' + W.things.size + ':' + bodies.size
  if (stamp === lastStamp) return
  const now = ++syncs
  for (const t of having('physics/body', 'at')) {
    let rec = bodies.get(t)
    const v = t.__raw.__v
    if (rec) { rec.seen = now; if (same(rec, v)) continue } // unchanged since last step: nothing to read
    const spec = t['physics/body'] || {}
    const a = t.at, s = t.size || { x: 1, y: 1, z: 1 }, r = t.rotation || { x: 0, y: 0, z: 0 }
    const shapeKey = `${spec.shape}/${s.x}/${s.y}/${s.z}/${spec.fixed}/${spec.kinematic}/${spec.layer}/${spec.mask}/${a.space}`
    if (rec && rec.shapeKey !== shapeKey) { remove(t, rec); rec = null }
    const q = spec.upright ? { x: 0, y: 0, z: 0, w: 1 } : quatYXZ(r.x, r.y, r.z)
    if (!rec) {
      const p = place(a.space)
      if (!spec.fixed) withLand(p) // it can fall or walk: the land under it
      const desc = spec.fixed ? RAPIER.RigidBodyDesc.fixed() : spec.kinematic || t['motion/move'] !== undefined ? RAPIER.RigidBodyDesc.kinematicPositionBased() : RAPIER.RigidBodyDesc.dynamic()
      desc.setTranslation(a.x, a.y, a.z).setRotation(q)
      if (spec.upright) desc.lockRotations()
      const body = p.world.createRigidBody(desc)
      const v = t.velocity
      if (v && !spec.fixed && !spec.kinematic) body.setLinvel({ x: v.x, y: v.y, z: v.z }, true)
      const cd = shapeDesc(spec, s).setCollisionGroups(groups(spec))
      // what a game says of its stuff; what it does not say stays as it was
      if (spec.mass > 0) cd.setMass(Number(spec.mass))
      if (spec.friction >= 0) cd.setFriction(Number(spec.friction))
      if (spec.restitution >= 0) cd.setRestitution(Number(spec.restitution))
      if (spec.linearDamping >= 0) body.setLinearDamping(Number(spec.linearDamping))
      if (spec.angularDamping >= 0) body.setAngularDamping(Number(spec.angularDamping))
      const collider = p.world.createCollider(cd, body)
      if (spec.asleep) body.sleep()
      p.handles.set(collider.handle, t)
      rec = { space: a.space, body, collider, shapeKey, dynamic: !spec.fixed && !spec.kinematic && t['motion/move'] === undefined }
      bodies.set(t, rec)
      rec.seen = now
    } else if (rec.body.isKinematic()) {
      rec.body.setNextKinematicTranslation({ x: a.x, y: a.y, z: a.z }); rec.body.setNextKinematicRotation(q)
    } else { rec.body.setTranslation({ x: a.x, y: a.y, z: a.z }, true); rec.body.setRotation(q, true) }
    mark(rec, v)
  }
  for (const [t, rec] of bodies) if (rec.seen !== now || !t.__alive) remove(t, rec)
  lastStamp = W.version + ':' + W.nextId + ':' + W.things.size + ':' + bodies.size
}

// a thing's collider: its drawn triangles; its box when its shape can't be told; null when it draws nothing
function solidDesc(t, s, key) {
  const tri = solidShape && key !== null ? solidShape(t, key) : null
  if (tri && tri.length < 9) return null
  if (tri) {
    const v = new Float32Array(tri.length)
    for (let i = 0; i < tri.length; i += 3) { v[i] = tri[i] * s.x; v[i + 1] = tri[i + 1] * s.y; v[i + 2] = tri[i + 2] * s.z }
    const idx = new Uint32Array(v.length / 3)
    for (let i = 0; i < idx.length; i++) idx[i] = i
    try { return RAPIER.ColliderDesc.trimesh(v, idx) } catch { /* a box, then */ }
  }
  return RAPIER.ColliderDesc.cuboid(Math.max(0.001, Math.abs(s.x) / 2), Math.max(0.001, Math.abs(s.y) / 2), Math.max(0.001, Math.abs(s.z) / 2))
}
function dropSolid(t, rec) {
  const p = places.get(rec.space)
  if (p) { p.handles.delete(rec.collider.handle); p.world.removeCollider(rec.collider, false) }
  solids.delete(t)
}
// once a frame: drawn things that stand still are fixed solids of their shape
// (only those that have moved since, a ninetieth of the rest for a wall broken in place, and all when some came or went)
let solidLists = [], solidWay = new Map() // bare thing -> [its kind's keyOf, name, the thing]
function syncSolids() {
  if (solidFrame === frame || !solidKinds.length) return
  const first = solidFrame < 0
  solidFrame = frame
  let changed = first || solidLists.length !== solidKinds.length
  solidKinds.forEach(([name], i) => { const { list } = thoseWith([name, 'at']); if (solidLists[i] !== list) { solidLists[i] = list; changed = true } })
  if (changed) {
    solidWay = new Map()
    for (const [name, keyOf] of solidKinds) { const { list, raws } = thoseWith([name, 'at']); for (let i = 0; i < raws.length; i++) if (raws[i].__alive && !solidWay.has(raws[i])) solidWay.set(raws[i], [keyOf, name, list[i]]) }
    solidTurns = [...solidWay.keys()]
    for (const [raw, rec] of solids) if (!raw.__alive || !solidWay.has(raw)) dropSolid(raw, rec)
    const todo = first ? solidTurns : solidTurns.filter((raw) => !solids.has(raw) && !notSolid.has(raw) && !waiting.has(raw))
    if (first) waiting.clear()
    if (!solidSpread || todo.length < 40) for (const raw of todo) syncSolid(raw, true)
    else {
      // many at once (a game's start): those near whoever walks are solid now, the rest over the next steps, nearest first
      const by = [...having('motion/move', 'at')].map((t) => t.at), far = (raw) => { const a = raw.at, r = raw.size ? Math.hypot(raw.size[0], raw.size[2]) / 2 : 1; let d = Infinity; for (const b of by) if (b[0] === a[0]) d = Math.min(d, Math.hypot(a[1] - b[1], a[3] - b[3]) - r); return d }
      const rest = []
      for (const raw of todo) { const d = typeof raw.at?.[0] === 'object' ? 0 : far(raw); if (d < 16) syncSolid(raw, true); else rest.push([d, raw]) }
      for (const w of waiting) rest.push([0, w])
      waiting = new Set(rest.sort((a, b) => a[0] - b[0]).map((x) => x[1]))
    }
  }
  if (waiting.size) { const until = performance.now() + 4; for (const raw of waiting) { waiting.delete(raw); if (solidWay.has(raw)) syncSolid(raw, true); if (performance.now() > until) break } }
  for (const raw of W.moved) if (solidWay.has(raw) && !waiting.has(raw)) syncSolid(raw, false)
  W.moved.clear()
  for (let i = frame % 90; i < solidTurns.length; i += 90) if (!waiting.has(solidTurns[i])) syncSolid(solidTurns[i], true)
}
let solidTurns = [], solidSpread = false, waiting = new Set()
function syncSolid(raw, look) {
  if (!raw.__alive) return
  const [keyOf, name, t] = solidWay.get(raw), v = raw.__v
  let rec = solids.get(raw)
  if (rec && !look && rec.va === (v.at || 0) && rec.vs === (v.size || 0) && rec.vr === (v.rotation || 0) && rec.vp === (v.passable || 0)) { if (t['physics/body'] === undefined && t['motion/move'] === undefined && t.ends === undefined) return }
  const not = notSolid.get(raw)
  if (!rec && !look && not !== undefined && not === (v.at || 0) + '/' + (v.passable || 0)) return
  const a = t.at
  if (!a || typeof a[0] === 'object' || t.passable === true || t['physics/body'] !== undefined || t['motion/move'] !== undefined || t.ends !== undefined) {
    if (rec) dropSolid(raw, rec)
    notSolid.set(raw, (v.at || 0) + '/' + (v.passable || 0))
    return
  }
  const s = t.size || { x: 1, y: 1, z: 1 }, r = t.rotation || { x: 0, y: 0, z: 0 }
  const moved = !rec || rec.va !== (v.at || 0) || rec.vs !== (v.size || 0) || rec.vr !== (v.rotation || 0)
  // the shape's key is read when the thing changed, and now and then besides (a wall broken in place)
  let key = rec ? rec.key : undefined
  if (!rec || moved || look) key = keyOf ? keyOf(t) : name
  if (rec && (rec.key !== key || rec.space !== a.space || rec.sx !== s.x || rec.sy !== s.y || rec.sz !== s.z)) { dropSolid(raw, rec); rec = null }
  if (!rec) {
    const p = place(a.space)
    let desc = solidDesc(t, s, key)
    if (!desc) { notSolid.set(raw, (v.at || 0) + '/' + (v.passable || 0)); return }
    desc = desc.setTranslation(a.x, a.y, a.z).setRotation(quatYXZ(r.x, r.y, r.z))
    const collider = p.world.createCollider(desc)
    p.handles.set(collider.handle, t)
    rec = { space: a.space, collider, key, sx: s.x, sy: s.y, sz: s.z, box: key === null || !solidShape || !(solidShape(t, key)?.length >= 9) }
    solids.set(raw, rec)
  } else if (moved) { rec.collider.setTranslation({ x: a.x, y: a.y, z: a.z }); rec.collider.setRotation(quatYXZ(r.x, r.y, r.z)) }
  rec.va = v.at || 0; rec.vs = v.size || 0; rec.vr = v.rotation || 0; rec.vp = v.passable || 0
}

// After the game's step: dynamic bodies fall and tumble; their things follow.
export function stepPhysics(dt) {
  frame++
  syncBodies()
  if (solidLand()) {
    for (const [t, rec] of bodies) if (rec.dynamic && !rec.body.isSleeping()) { const p = withLand(place(rec.space)), s = t.size; landUnder(p, t.at[1], t.at[2], t.at[3], (s ? Math.hypot(s[0], s[1], s[2]) / 2 : 1) + 1) }
    if (frame % 300 === 0) for (const p of places.values()) if (p.pieces) for (const [k, c] of p.pieces) if (frame - c.used > 600) { if (c.collider) { p.ground.delete(c.collider.handle); p.world.removeCollider(c.collider, true) } p.pieces.delete(k) }
  }
  syncJoints()
  if (telling) for (const rec of bodies.values()) if (rec.dynamic) { const v = rec.body.linvel(); (rec.was ||= [0, 0, 0]).splice(0, 3, v.x, v.y, v.z) }
  for (const p of places.values()) { p.world.timestep = dt; p.world.step() }
  if (telling) tell()
  for (const [t, rec] of bodies) {
    if (!rec.dynamic) continue
    const p = rec.body.translation(), q = rec.body.rotation(), v = rec.body.linvel()
    const a = t.at
    a[1] = p.x; a[2] = p.y; a[3] = p.z
    if (t.velocity) { t.velocity[0] = v.x; t.velocity[1] = v.y; t.velocity[2] = v.z }
    // quaternion back to euler YXZ
    const r = t.rotation
    if (r) {
      const sinx = 2 * (q.w * q.x - q.y * q.z)
      r[0] = Math.asin(Math.max(-1, Math.min(1, sinx)))
      r[1] = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.x * q.x + q.y * q.y))
      r[2] = Math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.x * q.x + q.z * q.z))
    }
    mark(rec, t.__raw.__v)
  }
}

// ---- lib/physics: what touched what, pushes, joints
let telling = false
export const contacts = [], broken = [], ground = { friction: 0.5 }
export function wantContacts() { telling = true }
const STILL = [0, 0, 0]
const by = new Map()
function tell() {
  contacts.length = 0; broken.length = 0
  by.clear()
  for (const [t, rec] of bodies) by.set(rec.space + '/' + rec.collider.handle, rec)
  for (const [t, rec] of bodies) {
    if (!rec.dynamic || rec.body.isSleeping()) continue
    const p = places.get(rec.space), was = rec.touch, now = (rec.touch = new Set())
    p.world.contactPairsWith(rec.collider, (other) => {
      const o = by.get(rec.space + '/' + other.handle)
      if (o?.dynamic && o.collider.handle < rec.collider.handle && !o.body.isSleeping()) return // the other tells it
      p.world.contactPair(rec.collider, other, (m, flipped) => {
        if (!m.numSolverContacts() && !m.numContacts()) return
        now.add(other.handle)
        if (was?.has(other.handle)) return
        const at = m.numSolverContacts() ? m.solverContactPoint(0) : rec.body.translation(), n = m.normal(), s = flipped ? 1 : -1 // from a to b
        let impulse = 0
        for (let i = 0; i < m.numContacts(); i++) impulse += m.contactImpulse(i) || 0
        const va = o?.was || STILL, vb = rec.was || STILL
        contacts.push({ a: p.handles.get(other.handle) || null, b: t, x: at.x, y: at.y, z: at.z, nx: n.x * s, ny: n.y * s, nz: n.z * s, impulse, speed: Math.abs((vb[0] - va[0]) * n.x + (vb[1] - va[1]) * n.y + (vb[2] - va[2]) * n.z) })
      })
    })
  }
}
const recOf = (t) => { if (!t) return undefined; let r = bodies.get(t); if (!r) { syncBodies(); r = bodies.get(t) } return r }
const P3 = (v) => (v.length > 3 ? { x: v[1], y: v[2], z: v[3] } : { x: v[0], y: v[1], z: v[2] })
export function applyImpulse(t, push, at) {
  const r = recOf(t)
  if (!r?.dynamic) return
  const v = { x: Number(push[0]) || 0, y: Number(push[1]) || 0, z: Number(push[2]) || 0 }
  if (at) r.body.applyImpulseAtPoint(v, P3(at), true); else r.body.applyImpulse(v, true)
  if (t.velocity) { const l = r.body.linvel(), w = t.__raw.__v.velocity; t.velocity[0] = l.x; t.velocity[1] = l.y; t.velocity[2] = l.z; void w }
}
export function velocityAt(t, at, out = [0, 0, 0]) {
  const r = recOf(t)
  if (!r) { const v = t?.velocity; for (let i = 0; i < 3; i++) out[i] = v ? v[i] : 0; return out }
  const v = r.body.linvel(), w = r.body.angvel(), c = r.body.translation(), p = at ? P3(at) : c, d = [p.x - c.x, p.y - c.y, p.z - c.z]
  out[0] = v.x + w.y * d[2] - w.z * d[1]; out[1] = v.y + w.z * d[0] - w.x * d[2]; out[2] = v.z + w.x * d[1] - w.y * d[0]
  return out
}
// breaking a thing into pieces of its own shape is not made yet: it stays whole
export function shatter() { return [] }

const joints = new Map() // thing with physics/joint -> { space, joint, key, a, b }
function syncJoints() {
  let any = false
  for (const t of having('physics/joint', 'at')) {
    any = true
    const j = t['physics/joint'], A = j.a?.__alive ? j.a : null, B = j.b?.__alive ? j.b : null
    const ra = A && bodies.get(A), rb = B && bodies.get(B), key = [j.kind, j.min, j.max, j.speed, j.force, j.stiffness, j.damping, ra?.body.handle, rb?.body.handle].join('/')
    const had = joints.get(t)
    if (had) { had.seen = frame; if (had.key === key) continue; drop(t, had) }
    if (!ra && !rb) continue
    const p = place(t.at.space), at = { x: t.at[1], y: t.at[2], z: t.at[3] }
    const still = () => (p.still ||= p.world.createRigidBody(RAPIER.RigidBodyDesc.fixed()))
    const b1 = ra?.body || still(), b2 = rb?.body || still(), l1 = into(b1, at), l2 = into(b2, at), k = j.kind || 'ball'
    const ax = j.axis ? { x: j.axis[0] ?? j.axis.x ?? 0, y: j.axis[1] ?? j.axis.y ?? 0, z: j.axis[2] ?? j.axis.z ?? 0 } : { x: 0, y: 1, z: 0 }, J = RAPIER.JointData
    let d
    if (k === 'hinge' || k === 'wheel') d = J.revolute(l1, l2, ax)
    else if (k === 'slider') d = J.prismatic(l1, l2, ax)
    else if (k === 'fixed') { const q1 = b1.rotation(), q2 = b2.rotation(); d = J.fixed(l1, { x: -q1.x, y: -q1.y, z: -q1.z, w: q1.w }, l2, { x: -q2.x, y: -q2.y, z: -q2.z, w: q2.w }) }
    else if (k === 'rope' || k === 'spring') { const c1 = b1.translation(), c2 = b2.translation(), long = Number(j.max) || Math.hypot(c1.x - c2.x, c1.y - c2.y, c1.z - c2.z); d = k === 'rope' ? J.rope(long, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }) : J.spring(long, Number(j.stiffness) || 50, Number(j.damping) || 2, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }) }
    else d = J.spherical(l1, l2)
    const joint = p.world.createImpulseJoint(d, b1, b2, true)
    if ((k === 'hinge' || k === 'slider') && (j.min !== undefined || j.max !== undefined)) joint.setLimits?.(Number(j.min ?? -1e6), Number(j.max ?? 1e6))
    if (j.speed !== undefined && joint.configureMotorVelocity) joint.configureMotorVelocity(Number(j.speed), Number(j.force) || 10)
    joints.set(t, { space: p.space, joint, key, seen: frame })
  }
  if (any || joints.size) for (const [t, r] of joints) if (r.seen !== frame || !t.__alive) drop(t, r)
}
function drop(t, r) { const p = places.get(r.space); if (p?.world.impulseJoints.contains(r.joint.handle)) p.world.removeImpulseJoint(r.joint, true); joints.delete(t) }
function into(body, p) { const c = body.translation(), q = body.rotation(), v = [p.x - c.x, p.y - c.y, p.z - c.z], x = -q.x, y = -q.y, z = -q.z, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]); return { x: v[0] + q.w * tx + y * tz - z * ty, y: v[1] + q.w * ty + z * tx - x * tz, z: v[2] + q.w * tz + x * ty - y * tx } }

// lib/motion/move's mover: the thing goes at (x, z) m/s and vy m/s up, over what stops it.
// at.y is its middle, half its height over its floor.
export function moveThing(t, dt) {
  const m = t['motion/move']
  const a = t.at
  if (!m || !a || !(dt > 0)) return
  syncBodies()
  const rec = bodies.get(t)
  const s = t.size || { y: 1.8 }
  m.vy -= GRAVITY * dt
  const want = { x: (m.x || 0) * dt, y: (m.vy + (m.y || 0)) * dt, z: (m.z || 0) * dt }
  if (!rec) {
    // No body: it goes where it wants over flat ground.
    a[1] += want.x; a[3] += want.z
    // (the land's height here when it is one with hills and hollows; else the flat at nought)
    let floor = 0
    if (solidLand()) { const feet = a.y - s.y / 2, under = deep.depth(a.space, a.x, feet + 0.3, a.z, 8); floor = under > 0 ? feet + 0.3 + Math.min(under, 1) : feet + want.y < feet + 0.3 + under ? feet + 0.3 + under : -Infinity }
    a[2] = Math.max(floor + s.y / 2, a.y + want.y)
    const ground = a.y <= floor + s.y / 2 + 1e-4
    if (ground && m.vy < 0) m.vy = 0
    m.airborne = !ground; m.stands = ground
    return
  }
  const p = withLand(place(rec.space))
  if (p.pieces) landUnder(p, a.x, a.y, a.z, s.y / 2 + 1)
  const step = m.step > 0 ? m.step : s.y / 4
  p.controller.enableAutostep(step, Math.max(0.05, (t.size?.x || 0.6) / 4), false)
  p.controller.computeColliderMovement(rec.collider, want, undefined, undefined, (c) => c.handle !== rec.collider.handle)
  const mv = p.controller.computedMovement()
  const grounded = p.controller.computedGrounded()
  a[1] += mv.x; a[2] += mv.y; a[3] += mv.z
  noted(t.__raw, 'at')
  if (grounded && m.vy < 0) m.vy = 0
  if (want.y > 0 && mv.y < want.y * 0.5) m.vy = Math.min(m.vy, 0) // a ceiling
  m.airborne = !grounded
  m.stands = grounded
  rec.body.setNextKinematicTranslation({ x: a.x, y: a.y, z: a.z })
  mark(rec, t.__raw.__v)
}

// raycast([space, x, y, z], [dx, dy, dz], far, skip(thing) -> true to pass through)
//   -> { thing, x, y, z, distance, nx, ny, nz } or null
export function raycast(from, dir, far = 1000, skip) {
  syncBodies()
  const [space, x, y, z] = from
  const p = withLand(places.get(space) || place(space))
  const len = Math.hypot(dir[0], dir[1], dir[2]) || 1
  const d = { x: dir[0] / len, y: dir[1] / len, z: dir[2] / len }
  const ray = new RAPIER.Ray({ x, y, z }, d)
  const hit = p.world.castRayAndGetNormal(ray, far, true, undefined, undefined, undefined, undefined, (c) => {
    if (p.ground.has(c.handle)) return !p.pieces
    const t = p.handles.get(c.handle)
    if (!t) return true
    if (t.passable === true && t['physics/body'] === undefined) return false
    return !(skip && skip(t))
  })
  // land of three dimensions is asked itself, however far: its colliders stand only where bodies are
  if (p.pieces) { const g = deep.ray(space, x, y, z, d.x, d.y, d.z, hit ? hit.timeOfImpact ?? hit.toi : far); if (g) return { thing: null, ...g } }
  if (!hit) return null
  const dist = hit.timeOfImpact ?? hit.toi
  return { thing: p.handles.get(hit.collider.handle) || null, x: x + d.x * dist, y: y + d.y * dist, z: z + d.z * dist, distance: dist, nx: hit.normal.x, ny: hit.normal.y, nz: hit.normal.z }
}

export function physicsStats() { let n = 0; for (const p of places.values()) n += p.world.colliders.len(); return { places: places.size, lands: [...places.values()].filter((p) => p.ground).map((p) => p.space), bodies: bodies.size, solids: solids.size, colliders: n } }
// whether an upright post (its middle, its radius, its height) stands in anything solid
export function blocked(space, x, y, z, radius, height, skip) {
  syncBodies()
  const p = withLand(places.get(space) || place(space))
  const hit = p.world.intersectionWithShape({ x, y, z }, { x: 0, y: 0, z: 0, w: 1 }, new RAPIER.Cylinder(Math.max(0.01, height / 2), radius), undefined, undefined, undefined, undefined, (c) => {
    if (p.ground.has(c.handle)) return !p.pieces
    const t = p.handles.get(c.handle)
    if (!t) return true
    if (t.passable === true && t['physics/body'] === undefined) return false
    return !(skip && skip(t))
  })
  if (hit) return true
  return !!p.pieces && (!!deep.ray(space, x - radius, y, z, 1, 0, 0, radius * 2) || !!deep.ray(space, x, y, z - radius, 0, 0, 1, radius * 2))
}
export function resetPhysics() { lastStamp = ''; solidFrame = -1; solidLists = []; for (const p of places.values()) p.world.free(); places.clear(); bodies.clear(); solids.clear(); joints.clear(); contacts.length = 0 }
// for looking into: each drawn solid, what it is and where its box is
export function solidList() { const o = []; for (const [t, r] of solids) { const k = Object.keys(t).filter((n) => !n.startsWith('__') && n !== 'at' && n !== 'size' && n !== 'rotation'); o.push({ id: t.__id, kinds: k.slice(0, 8).join(','), key: String(r.key).slice(0, 60), box: !!r.box, space: r.space, at: [t.at.x, t.at.y, t.at.z].map((v) => +v.toFixed(2)), size: [r.sx, r.sy, r.sz].map((v) => +(+v).toFixed(2)) }) } return o }
