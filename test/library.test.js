import test from 'node:test'
import assert from 'node:assert'
import { puts } from '../runtime/puts.js'
import * as T from '../runtime/things.js'
import { rig, motion, play, pose } from '../runtime/lib/motion.js'
import { bonesOfRig, rigFloats } from '../runtime/web/render/bones.js'
import { contacts, applyImpulse, velocityAt } from '../runtime/lib/physics.js'
import { initPhysics, stepPhysics, resetPhysics } from '../runtime/physics.js'
import { curve, point, nearest } from '../runtime/lib/curve.js'
import { MATTER, FI } from '../runtime/lib/avatar/person.js'

test('a write into a folder a thing has nothing in yet', () => {
  globalThis.__putIn = T.putIn
  const t = T.spawn({ at: [0, 0, 0, 0] })
  const o = { shape: { box: 1 } }
  new Function('o', puts('const x = 2; o.shape.box = o.shape.box = x + 1'))(o)
  assert.equal(o.shape.box, 3)
  assert.equal(puts('if (o.shape.box == 2) y = 1'), null)
  { new Function('t', puts('t.shape.box = true'))(t); assert.ok(t['shape/box'] !== undefined) }
})
const near = (a, b, e = 1e-3) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`)
test('a skeleton of a game\'s own: rest, a turn carried down, a reach', () => {
  const R = rig('arm', { base: { at: [0, -0.5, 0] }, up: { parent: 'base', at: [0, 0, 0] }, tip: { parent: 'up', at: [0, 0.5, 0] } })
  assert.equal(R.bones.tip, 2)
  const t = { at: [0, 10, 5, 0], size: [1, 2, 1], rotation: [0, 0, 0] }, out = new Float32Array(rigFloats(R))
  bonesOfRig(t, R, 1, out, 0)
  assert.equal(out[3], -3); near(out[1], 4); near(out[9], 5); near(out[17], 6)
  pose(t, 'base', 0, 0, Math.PI / 2)
  bonesOfRig(t, R, 1, out, 0)
  near(out[16], 8); near(out[17], 4)
  pose(t, 'base', 0, 0, 0, 0)
  const go = motion(R, 'reach', 1, (p) => p.ik('tip', 0.7, -0.25, 0), { loop: true })
  play(t, go, { fade: 0 })
  bonesOfRig(t, R, 1, out, 0)
  near(out[16], 10.7, 0.01); near(out[17], 4.5, 0.01)
})
test('curve', () => { const c = curve([[0, 0, 0], [10, 0, 0]]); near(c.length, 10, 0.01); near(point(c, 5).x, 5, 0.01); near(nearest(c, 3, 4, 0).far, 4, 0.01) })
test('names a shader reads are always numbers', () => { assert.equal(typeof MATTER.eye, 'number'); assert.equal(typeof MATTER.whatever, 'number'); assert.equal(typeof FI.worn0, 'number') })
test('what touched what, a push, a hinge', async () => {
  await initPhysics(); resetPhysics(); T.reset?.()
  const ball = T.spawn({ at: [0, 0, 3, 0], size: [1, 1, 1], rotation: [0, 0, 0], velocity: [0, 0, 0], 'physics/body': { shape: 'ball', mass: 2 } })
  const hits = []
  for (let i = 0; i < 90; i++) { stepPhysics(1 / 60); hits.push(...contacts) }
  assert.equal(hits.length > 0, true); assert.equal(hits[0].a, null); assert.equal(hits[0].b, ball); assert.ok(hits[0].speed > 5, 'speed ' + hits[0].speed); assert.ok(hits[0].ny > 0.9, 'from the land up: ' + hits[0].ny)
  applyImpulse(ball, [4, 0, 0]); near(velocityAt(ball)[0], 2, 0.2)
  const door = T.spawn({ at: [0, 20.5, 2, 0], size: [1, 2, 0.1], rotation: [0, 0, 0], velocity: [0, 0, 0], 'physics/body': { shape: 'box' } })
  T.spawn({ at: [0, 20, 2, 0], 'physics/joint': { kind: 'hinge', a: door, b: null, axis: [0, 1, 0] } })
  for (let i = 0; i < 60; i++) stepPhysics(1 / 60)
  near(door.at[2], 2, 0.05); near(Math.hypot(door.at[1] - 20, door.at[3]), 0.5, 0.05)
})
