import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from '../runtime/things.js'
import { initPhysics, resetPhysics, stepPhysics } from '../runtime/physics.js'
import { way, walk, step, properties } from '../runtime/lib/way.js'
const block = (x, y, z, sx, sy, sz) => T.spawn({ at: [1, x, y, z], size: [sx, sy, sz], rotation: [0, 0, 0], 'physics/body': { shape: 'box', fixed: true } })
const go = (from, to, body, most = 1500) => { let far = 0; stepPhysics(1 / 60); for (let i = 0; i < most; i++) { T.time.now += 1 / 60; const s = way(from, to, body); if (s.found) { from.at[1] += s.x * 0.05; from.at[3] += s.z * 0.05; far += 0.05 } if (Math.hypot(from.at[1] - to.at[1], from.at[3] - to.at[3]) < 0.4) return far } return Infinity }
test('round a wall, through its door, and never into a sealed room', async () => {
  await initPhysics(); resetPhysics(); T.reset()
  block(0, -0.5, 0, 40, 1, 40)
  block(-3, 1.5, 0, 14, 3, 0.4); block(12.5, 1.5, 0, 15, 3, 0.4) // a gap from 4 to 5
  const a = T.spawn({ at: [1, 0, 0.9, -5], size: [0.6, 1.8, 0.6], 'motion/move': {} }), b = T.spawn({ at: [1, 0, 0.9, 5], size: [0.6, 1.8, 0.6], 'motion/move': {} })
  stepPhysics(1 / 60); assert.equal(walk(a, b).clear, false)
  const far = go(a, b)
  assert.ok(far > 12 && far < 15.5, 'walked ' + far)
  assert.equal(walk(a, b).clear, true)
  block(4.5, 1.5, 0, 1, 3, 0.4); block(-10.2, 1.5, 0, 0.4, 3, 40); block(19.9, 1.5, 0, 0.4, 3, 40); block(5, 1.5, 19.9, 30, 3, 0.4); block(5, 1.5, -19.9, 30, 3, 0.4)
  const c = T.spawn({ at: [1, 0, 0.9, -5], size: [0.6, 1.8, 0.6], 'motion/move': {} })
  T.time.now += 10
  stepPhysics(1 / 60); let s; for (let i = 0; i < 4000 && !s?.none; i++) { T.time.now += 1 / 600; s = way(c, b) }
  assert.equal(s.none, true); assert.equal(s.found, false)
})
test('up steps, and by itself', async () => {
  await initPhysics(); resetPhysics(); T.reset(); T.defineProperty('way/walks', properties['way/walks'])
  block(0, -0.5, 0, 30, 1, 30); for (let i = 0; i < 5; i++) block(3 + i, 0.15 + i * 0.15, 0, 1, 0.3 + i * 0.3, 3)
  const t = T.spawn({ at: [1, 0, 0.9, 0], size: [0.6, 1.8, 0.6], rotation: [0, 0, 0], 'way/walks': { to: [1, 7, 1.5, 0], pace: 2 } })
  stepPhysics(1 / 60)
  for (let i = 0; i < 400; i++) { T.time.now += 1 / 60; step(1 / 60) }
  assert.ok(Math.abs(t.at[1] - 7) < 0.3 && Math.abs(t.at[2] - 2.4) < 0.1, [...t.at].join())
})
test('a crowd far off finds a goal that runs', async () => {
  await initPhysics(); resetPhysics(); T.reset()
  block(0, -0.5, 0, 80, 1, 80); block(0, 1.5, 12, 30, 3, 1); block(0, 1.5, -12, 30, 3, 1)
  const goal = T.spawn({ at: [1, 0, 0.9, 0], size: [0.6, 1.8, 0.6], 'motion/move': {} }), all = []
  for (let i = 0; i < 12; i++) all.push(T.spawn({ at: [1, Math.sin(i) * 32, 0.9, Math.cos(i) * 32], size: [0.6, 1.8, 0.6], 'motion/move': {} }))
  stepPhysics(1 / 60)
  // (the map is laid by the clock, so on a busy machine it takes more steps: until all have come, or far too long)
  const near = (z) => Math.hypot(z.at[1] - goal.at[1], z.at[3]) < 6
  let found = 0, k = 0
  for (; k < 9000 && !(k > 60 && all.every(near)); k++) { T.time.now += 1 / 60; goal.at[1] = Math.sin(k / 60) * 6; found = 0; for (const z of all) { const s = way(z, goal); if (s.found) { found++; if (!near(z)) { z.at[1] += s.x * 0.06; z.at[3] += s.z * 0.06 } } } }
  assert.equal(found, 12)
  assert.ok(all.every(near), 'not all came in ' + k)
})
