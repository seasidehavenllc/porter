import test from 'node:test'
import assert from 'node:assert/strict'
import { coarser } from '../runtime/web/render/people.js'

test('a person made coarser never joins two different things', () => {
  // two small sheets at nearly one place and on one bone, of different matter (a gun in its holster)
  const pk = { stride: 20, at: [{ name: 'bones', off: 12, n: 4, kind: 'uint8' }, { name: 'tone', off: 16, n: 4, kind: 'unorm8' }] }
  const tris = []
  for (const matter of [3, 9]) for (let i = 0; i < 8; i++) for (const [x, y] of [[0, 0], [0.05, 0], [0, 0.05]]) tris.push([i * 0.05 + x + matter * 1e-4, y, 0, matter])
  const buf = new ArrayBuffer(tris.length * 20), f = new Float32Array(buf), b = new Uint8Array(buf)
  tris.forEach(([x, y, z, m], i) => { f.set([x, y, z], i * 5); b[i * 20 + 12] = 4; b.set([10, 10, 10, m], i * 20 + 16) })
  const out = coarser(new Uint8Array(buf), pk, 0.04), seen = new Set()
  assert.ok(out.byteLength > 0 && out.byteLength % 60 === 0)
  for (let t = 0; t < out.byteLength; t += 60) { const m = [19, 39, 59].map((o) => out[t + o]); assert.equal(new Set(m).size, 1); seen.add(m[0]) }
  assert.deepEqual([...seen].sort(), [3, 9])
})
