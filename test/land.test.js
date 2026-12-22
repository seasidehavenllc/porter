import test from 'node:test'
import assert from 'node:assert/strict'
import { createLand, N } from '../runtime/land.js'
const hills = { land: (x, y, z, c) => (c - y) * 0.8, column: (x, z) => 4 * Math.sin(x / 9) + 3 * Math.cos(z / 7), surfaces: { grass: 'a', rock: 'b' }, lies: (x, y, z, up) => [up, 1 - up] }
const tri = (m, f) => { for (let i = 0; i < m.index.length; i += 3) f([0, 1, 2].map((k) => m.at.slice(m.index[i + k] * 3, m.index[i + k] * 3 + 3)), m.index[i]) }
test('smooth land: its skin lies on it, faces out, and its chunks meet', () => {
  const L = createLand(hills)
  assert.equal(L.plain, false)
  const m = L.mesh(0, 0, -8, 0, 1), m2 = L.mesh(0, 16, -8, 0, 1)
  assert.ok(m.index.length > 600)
  for (let i = 0; i < m.at.length; i += 3) assert.ok(Math.abs(hills.column(m.at[i], m.at[i + 2]) - m.at[i + 1]) < 0.25)
  let up = 0, down = 0
  tri(m, ([a, b, c], v) => { const u = b.map((x, i) => x - a[i]), w = c.map((x, i) => x - a[i]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; n[1] > 0 ? up++ : down++; assert.ok(m.normal[v * 3 + 1] > 0) })
  assert.ok(up > 0 && down === 0, `${up} up ${down} down`)
  const keys = new Set(); for (let i = 0; i < m2.at.length; i += 3) keys.add(m2.at.slice(i, i + 3).map((v) => v.toFixed(4)).join())
  let shared = 0; for (let i = 0; i < m.at.length; i += 3) if (keys.has(m.at.slice(i, i + 3).map((v) => v.toFixed(4)).join())) shared++
  assert.ok(shared >= N, 'corners shared at the seam: ' + shared)
  assert.ok(Math.abs(L.height(0, 5, 5) - hills.column(5, 5)) < 0.01)
  const r = L.ray(0, 5, 40, 5, 0, -1, 0, 100); assert.ok(Math.abs(r.y - hills.column(5, 5)) < 0.05 && r.ny > 0.7)
})
test('a dig opens the ground, a build fills the air', () => {
  const L = createLand(hills), h = L.height(0, 20, 20)
  L.edit({ space: 0, at: [20, h, 20], half: [3, 3, 3], made: null, round: true })
  assert.ok(Math.abs(L.height(0, 20, 20) - (h - 3)) < 0.1)
  L.edit({ space: 0, at: [20, h + 10, 20], half: [1, 1, 1], made: 'rock', round: false })
  assert.equal(L.solid(0, 20, h + 10, 20), true); assert.equal(L.what(0, 20, h + 10.9, 20), 'rock')
  assert.ok(L.mesh(0, 16, Math.floor(h) - 8, 16, 1).index.length > 0)
})
test('blocks: caves and arches, joined faces, rays', () => {
  const V = { voxel: (x, y, z) => (y < 4 && !(y > 1 && y < 3 && Math.abs(z - 8) < 2) ? (y > 3 ? 'top' : 'dirt') : null), surfaces: { top: '1', dirt: '2' } }, L = createLand(V)
  assert.equal(L.plain, false)
  const m = L.mesh(0, 0, 0, 0, 1)
  let area = 0; tri(m, ([a, b, c], v) => { const u = b.map((x, i) => x - a[i]), w = c.map((x, i) => x - a[i]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; area += Math.hypot(...n) / 2; assert.ok(n[0] * m.normal[v * 3] + n[1] * m.normal[v * 3 + 1] + n[2] * m.normal[v * 3 + 2] > 0) })
  assert.ok(area > 256 + 2 * 16 * 4 && m.index.length < 200)
  const r = L.ray(0, 8.5, 20, 8.5, 0, -1, 0, 50); assert.equal(r.y, 4); assert.equal(r.ny, 1)
  assert.equal(L.ray(0, -5, 2.5, 8.5, 1, 0, 0, 30), null) // through the tunnel
  assert.equal(L.what(0, 8.5, 3.5, 8.5), 'top')
})
test('plain columns stay on the plain path', () => {
  const c = (x) => Math.floor(Math.abs(x) / 50) + 0.4
  assert.equal(createLand({ column: c, voxel: (x, y, z, col) => (y > Math.floor(col) - 0.5 ? null : 'a'), surfaces: { a: '' } }).plain, true)
})
