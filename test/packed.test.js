// A person packed and unpacked again: the same person
import test from 'node:test'
import assert from 'node:assert/strict'
import { packPerson, unpackPerson } from '../runtime/web/render/people-packed.js'
import { packing } from '../runtime/web/render/people.js'

const pk = packing([{ name: 'normal', format: 'snorm8x4' }, { name: 'uv', format: 'float32x2' }, { name: 'bones', format: 'uint8x4' }, { name: 'cast', format: 'snorm16x4' }])
const some = (n, m, seed) => {
  let r = seed; const next = () => (r = (r * 16807) % 2147483647) / 2147483647
  const verts = new Uint8Array(n * pk.stride), dv = new DataView(verts.buffer)
  for (let v = 0; v < n; v++) {
    const o = v * pk.stride
    for (let q = 0; q < 3; q++) dv.setFloat32(o + q * 4, next() * 4 - 2, true)
    for (const a of pk.at) for (let q = 0; q < a.n; q++) if (a.kind === 'f32') dv.setFloat32(o + a.off + q * 4, next() * 1e6 - 5e5, true); else if (a.kind === 'snorm16') dv.setInt16(o + a.off + q * 2, next() * 65534 - 32767, true); else dv.setUint8(o + a.off + q, next() * 256)
  }
  const index = new (n < 65536 ? Uint16Array : Uint32Array)(m)
  for (let i = 0; i < m; i++) index[i] = i < n ? i : next() * n
  return { verts, index }
}
test('a person comes out of their file as they went in', () => {
  const made = { fine: some(70000, 90000, 7), coarse: [some(300, 900, 11)], who: true, reads: ['avatar\u0000drawn'] }
  const how = unpackPerson(packPerson(made, pk), pk); let r, steps = 0, early = null
  do { r = how.next(); steps++; if (!r.done && r.value) early = r.value } while (!r.done)
  assert.equal(early.coarse.length, 1)
  assert.ok(steps > 20)
  assert.equal(r.value.who, true); assert.deepEqual(r.value.reads, made.reads)
  ;[[made.fine, r.value.fine], [made.coarse[0], r.value.coarse[0]]].forEach(([a, b]) => {
    assert.deepEqual(b.index, a.index); assert.equal(b.verts.length, a.verts.length)
    const x = new DataView(a.verts.buffer), y = new DataView(b.verts.buffer)
    for (let o = 0; o < a.verts.length; o += pk.stride) {
      for (let q = 0; q < 3; q++) assert.ok(Math.abs(x.getFloat32(o + q * 4, true) - y.getFloat32(o + q * 4, true)) <= 1 / 32768 + 1e-6)
      for (const e of pk.at) for (let q = 0; q < e.n; q++) if (e.kind === 'f32') assert.equal(y.getUint32(o + e.off + q * 4, true), x.getUint32(o + e.off + q * 4, true)); else if (e.kind === 'snorm16') assert.ok(Math.abs(x.getInt16(o + e.off + q * 2, true) - y.getInt16(o + e.off + q * 2, true)) <= 8); else assert.equal(y.getUint8(o + e.off + q), x.getUint8(o + e.off + q))
    }
  })
})
