import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, defineProperty, reset } from '../runtime/things.js'
import { properties, level, submerged, current } from '../runtime/lib/water.js'
import { step } from '../runtime/lib/portal.js'
test('water stands where its box does', () => {
  reset(); for (const [n, d] of Object.entries(properties)) defineProperty(n, d)
  spawn({ 'water/body': { waves: [0, 0] }, at: [1, 10, 0, 0], size: [4, 2, 4] })
  assert.equal(level(1, 10, 0), 1); assert.equal(level(1, 20, 0), -Infinity); assert.equal(submerged(1, 11, -0.5, 1), 1.5); assert.equal(submerged(1, 11, 2, 1), 0); assert.equal(current(1, 10, 0).x, 0)
})
test('a doorway takes what goes through it to where it leads, turned', () => {
  reset(); spawn({ 'portal/to': [2, 50, 1, 50], 'portal/turn': Math.PI / 2, at: [1, 0, 1, 0], size: [2, 2, 0.2] })
  const t = spawn({ 'physics/body': {}, at: [1, 0.5, 1, 0.3], velocity: [0, 0, -1] })
  step(); assert.equal(t.at[0], 1); t.at[3] = -0.1; step()
  assert.equal(t.at[0], 2); assert.ok(Math.abs(t.at[1] - 49.9) < 1e-6 && Math.abs(t.at[3] - 49.5) < 1e-6); assert.ok(Math.abs(t.velocity[0] + 1) < 1e-6)
})
