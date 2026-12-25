// Making a person: the game's own art asked for their corners, those laid out as the shader reads them, and the
// coarser makings of them for the far. Apart from the renderer, as it is done on a thread of its own where it can be
// (web/people-worker.js), so the game plays on while someone new is made.
import { buildMesh, STRIDE } from './geometry.js'
import { formatComponents } from './wgsl.js'
import { rigOf, bodyOfArt, describe } from '../../lib/avatar/person.js'
import { figure } from '../../lib/avatar/figure.js'
import * as voxelLib from '../../lib/avatar/blocks.js'

// every attribute is sent as 32-bit numbers, whatever size the game named: a shader sees the same values
export const wide = (f) => { const m = /^(unorm|snorm|float|uint|sint)\d+(x\d)?$/.exec(f); return m ? (m[1] === 'uint' ? 'uint32' : m[1] === 'sint' ? 'sint32' : 'float32') + (m[2] || '') : f }
// A vertex as the game declared it: each attribute in its own small format where the GPU takes it (an 8 or
// 16 bit pair or four, a 32 bit any), every one on a 4 byte boundary; others widened to 32 bits. A person of
// half a million corners is then some 50 bytes a corner, not 160, on a phone whose GPU shares its memory.
const SMALL = /^(unorm|snorm|uint|sint)(8|16)x(2|4)$/
export function packing(layout) {
  let off = 12
  const at = layout.map((a) => {
    const n = formatComponents(a.format), m = SMALL.exec(a.format)
    const fmt = m ? a.format : wide(a.format)
    const kind = m ? m[1] + m[2] : /^uint/.test(fmt) ? 'u32' : /^sint/.test(fmt) ? 's32' : 'f32'
    const size = m ? (+m[2] / 8) * n : 4 * n
    const r = { name: a.name, format: fmt, n, kind, off }
    off += Math.ceil(size / 4) * 4
    return r
  })
  return { at, stride: off }
}
const STD_OFFSETS = { normal: 3, color: 6, emissive: 10, material: 14, uv: 18 }
export const put = {
  f32: (dv, o, v) => dv.setFloat32(o, v, true), u32: (dv, o, v) => dv.setUint32(o, v >>> 0, true), s32: (dv, o, v) => dv.setInt32(o, v | 0, true),
  unorm8: (dv, o, v) => dv.setUint8(o, Math.round(Math.min(1, Math.max(0, v)) * 255)), snorm8: (dv, o, v) => dv.setInt8(o, Math.round(Math.min(1, Math.max(-1, v)) * 127)),
  uint8: (dv, o, v) => dv.setUint8(o, v & 255), sint8: (dv, o, v) => dv.setInt8(o, v | 0),
  unorm16: (dv, o, v) => dv.setUint16(o, Math.round(Math.min(1, Math.max(0, v)) * 65535), true), snorm16: (dv, o, v) => dv.setInt16(o, Math.round(Math.min(1, Math.max(-1, v)) * 32767), true),
  uint16: (dv, o, v) => dv.setUint16(o, v & 65535, true), sint16: (dv, o, v) => dv.setInt16(o, v | 0, true),
}
export const bytesOf = { unorm8: 1, snorm8: 1, uint8: 1, sint8: 1, unorm16: 2, snorm16: 2, uint16: 2, sint16: 2, f32: 4, u32: 4, s32: 4 }
// A person made coarser for the far: corners within a cell of each other, on the same bone and of the
// same matter (a holster and the pistol in it part when it is drawn), become the first of them, and a triangle whose corners meet is left out (cells in the box's units, a person some 1.8 m to 1)
export const PERSON_CELL = [0, 0.03 / 1.8, 0.06 / 1.8, 0.12 / 1.8]
export function coarser(arr, pk, cell) {
  const stride = pk.stride, n = arr.byteLength / stride, f = new Float32Array(arr.buffer, arr.byteOffset, arr.byteLength / 4)
  const bones = pk.at.find((a) => a.name === 'bones'), bo = bones && /^(uint|sint)8/.test(bones.kind) ? bones.off : -1
  const tone = pk.at.find((a) => a.name === 'tone'), mo = tone && tone.n === 4 && tone.kind === 'unorm8' ? tone.off + 3 : -1
  const rep = new Int32Array(n), s4 = stride / 4, u = new Uint32Array(arr.buffer, arr.byteOffset, arr.byteLength / 4), cells = new Int32Array(n * 4)
  let bits = 4; while (1 << bits < n * 1.5) bits++
  const table = new Int32Array(1 << bits).fill(-1), mask = (1 << bits) - 1
  for (let v = 0; v < n; v++) {
    const q = v * 4, x = (cells[q] = Math.round(f[v * s4] / cell)), y = (cells[q + 1] = Math.round(f[v * s4 + 1] / cell)), z = (cells[q + 2] = Math.round(f[v * s4 + 2] / cell)), b = (cells[q + 3] = (bo >= 0 ? arr[v * stride + bo] : 0) | (mo >= 0 ? arr[v * stride + mo] << 8 : 0))
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791) ^ Math.imul(b, 2654435761)) & mask, r
    while ((r = table[h]) >= 0 && (cells[r * 4] !== x || cells[r * 4 + 1] !== y || cells[r * 4 + 2] !== z || cells[r * 4 + 3] !== b)) h = (h + 1) & mask
    rep[v] = r < 0 ? (table[h] = v) : r
  }
  const out = new Uint32Array(Math.max(n, 3) * s4); let o = 0
  for (let t = 0; t + 2 < n; t += 3) {
    const a = rep[t], b = rep[t + 1], c = rep[t + 2]
    if (a === b || b === c || a === c) continue
    for (let q = 0; q < s4; q++) { out[o + q] = u[a * s4 + q]; out[o + s4 + q] = u[b * s4 + q]; out[o + 2 * s4 + q] = u[c * s4 + q] }
    o += 3 * s4
  }
  return new Uint8Array(out.slice(0, Math.max(o, 3 * s4)).buffer)
}
const noTable = () => null, noDye = () => {}
export const cornered = (art) => art && typeof art.mesh === 'function' && art.attributes && 'bones' in art.attributes && 'tone' in art.attributes && 'weights' in art.attributes
function cornerArt(art, person) {
  try { bodyOfArt(typeof art.body === 'function' ? art.body() : art.body, person) } catch { bodyOfArt(null) }
  let at = 3
  const fields = {}
  for (const [n, f] of Object.entries(art.attributes)) { const c = formatComponents(f); fields[n] = at; at += c }
  return {
    ...voxelLib,
    mesh(m, lod, t) {
      const raw = []
      const cap = { vertex: (...a) => { raw.push(a) }, table: noTable, dye: noDye, instance() {}, builder: null }
      try { art.mesh(cap, lod, t) } catch (e) { if (!cornerArt.told) { cornerArt.told = true; console.warn('porter: avatar/art: ' + (e?.message || e)) } return }
      if (!raw.length) return
      const r = rigOf(t), k = r.box || 1, J = r.J, H = 1.8
      const N = fields.normal, T = fields.tone, T2 = fields.tone2, B = fields.bones, W = fields.weights
      const vert = (a) => {
        let bone = a[B] | 0, w = a[W] ?? 1
        for (let i = 1; i < 4; i++) if ((a[W + i] ?? 0) > w) { w = a[W + i]; bone = a[B + i] | 0 }
        if (!(bone >= 0 && bone < J.length)) bone = 1
        const j = J[bone]
        const p = [a[0] * H - j[0] / k, (a[1] + 0.5) * H - j[1] / k, a[2] * H - j[2] / k]
        const n = [a[N] || 0, a[N + 1] || 0, a[N + 2] || 0], shade = 1 - 0.35 * (a[N + 3] || 0)
        return [p[0], p[1], p[2], n[0], n[1], n[2], (a[T] ?? 0.5) * shade, (a[T + 1] ?? 0.5) * shade, (a[T + 2] ?? 0.5) * shade, 1, bone, 0, 0, 0]
      }
      for (let i = 0; i + 2 < raw.length; i += 3) {
        const tri = [raw[i], raw[i + 1], raw[i + 2]]
        if (tri.some((a) => Math.round((a[T2 + 3] || 0) * 255) >= 32)) continue
        for (const a of tri) m.vertex(...vert(a))
      }
      m.who = true
    },
  }
}

// The same art drawn by its own shader: its corners as it laid them, its motionSkin the porter's. Where its
// shader asks for what only Spawn's frame has, the art is drawn as cornerArt does instead.
// (person: the game's own lib/avatar/person, where it has one: its people's joints)
export function ownArt(art, person = null) {
  const names = Object.keys(art.attributes), sizes = names.map((n) => formatComponents(art.attributes[n]))
  const offset = {}; { let o = 3; names.forEach((n, i) => { offset[n] = o; o += sizes[i] }) }
  return {
    ...art,
    instead: cornerArt(art, person),
    mesh(m, lod, t) {
      // the game's own art makes the person, from their description: where the thing names a file of the
      // game's (people/x.json), its text is handed over, as the game's own host does. Only what a game's art
      // cannot make at all is the porter's figure of their description
      // (made once, out here: a game may keep what it is handed, and these must hold no person's corners)
      m.table = noTable; m.dye = noDye
      const av = t?.avatar, text = describe(av?.drawn)
      // (seen through, not copied: a mesh is kept by what of its thing it reads, and a copy reads it all)
      const seen = text && av && typeof av === 'object' ? new Proxy(t, { get: (o, k) => (k === 'avatar' ? new Proxy(av, { get: (a, q) => (q === 'drawn' ? text : a[q]) }) : o[k]) }) : t
      try { art.mesh(m, lod, seen) } catch (e) { m.redo(); if (!ownArt.told) { ownArt.told = true; console.warn('porter: avatar/art: ' + (e?.message || e)) } }
      let P = null
      if (m.corners() < 300) try { P = JSON.parse(text || 'null') } catch { P = null }
      if (P) {
        m.redo()
        const r = rigOf(t), k = r.box || 1, J = r.J.map((p) => p.map((x) => x / k))
        for (const c of figure(P, J)) {
          const f = { normal: [...c.normal, 1], tone: [...c.tone, c.matter / 255], tone2: [...c.tone, 0], uv: c.uv, bones: c.bones, weights: c.weights, more: [0, 0, 0, 0], cast: [0, 0, 0, 0], polish: [...c.smooth, 0], fit: [0, 0, 0, 0] }
          const rest = []
          names.forEach((n, i) => { const v = f[n] || []; for (let q = 0; q < sizes[i]; q++) rest.push(v[q] ?? 0) })
          m.vertex(c.at[0] / 1.8, c.at[1] / 1.8 - 0.5, c.at[2] / 1.8, ...rest)
        }
      }
      m.who = true
    },
  }
}
export function pack(m, part) {
  if (part.isStd) return m.std
  const { at, stride } = part.pk, n = m.std.length / STRIDE
  const buf = new ArrayBuffer(n * stride), dv = new DataView(buf), f = new Float32Array(buf)
  // (a mesh all of raw corners, as a person is: each value goes straight from their buffer to its place)
  if (m.extra && m.extra.from === 0 && m.extra.width >= at.reduce((k, a) => k + a.n, 0)) {
    const E = m.extra.vals, W = m.extra.width, S = m.std, b8 = new Uint8Array(buf), i8 = new Int8Array(buf), slots = []
    let ei = 0
    for (const a of at) for (let q = 0; q < a.n; q++) slots.push([a.kind === 'unorm8' ? 0 : a.kind === 'uint8' ? 1 : a.kind === 'snorm8' ? 2 : a.kind === 'f32' ? 3 : 4, a.off + q * bytesOf[a.kind], ei++, put[a.kind]])
    for (let v = 0; v < n; v++) { const s = v * STRIDE, o = v * stride; f[o >> 2] = S[s]; f[(o >> 2) + 1] = S[s + 1]; f[(o >> 2) + 2] = S[s + 2] }
    for (const [how, off, e, w] of slots) for (let v = 0, o = off, k = e; v < n; v++, o += stride, k += W) {
      const x = E[k]
      if (how === 0) b8[o] = x <= 0 ? 0 : x >= 1 ? 255 : Math.round(x * 255)
      else if (how === 1) b8[o] = x & 255
      else if (how === 2) i8[o] = Math.round((x < -1 ? -1 : x > 1 ? 1 : x) * 127)
      else if (how === 3) f[o >> 2] = x
      else w(dv, o, x || 0)
    }
    return new Uint8Array(buf)
  }
  for (let v = 0; v < n; v++) {
    const s = v * STRIDE, o = v * stride
    f[o >> 2] = m.std[s]; f[(o >> 2) + 1] = m.std[s + 1]; f[(o >> 2) + 2] = m.std[s + 2]
    const ex = m.extra ? m.extra.at(v) : null
    let ei = 0
    for (const a of at) {
      const w = put[a.kind], b = bytesOf[a.kind]
      for (let q = 0; q < a.n; q++) {
        const val = ex ? Number(ex[ei++] ?? 0) : STD_OFFSETS[a.name] !== undefined ? m.std[s + STD_OFFSETS[a.name] + q] : 0
        w(dv, o + a.off + q * b, val || 0)
      }
    }
  }
  m.extra = null
  return new Uint8Array(buf)
}

// a thing as a mesh reads it: which of its fields were read is noted (an avatar's mesh is kept by them)
export function recordProxy(t, reads) {
  return new Proxy(t, {
    get(o, k) {
      const v = o[k]
      if (typeof k !== 'string') return v
      if (v && typeof v === 'object' && !Array.isArray(v)) return new Proxy(v, { get(oo, f) { if (typeof f === 'string') reads.add(k + '\u0000' + f); return oo[f] } })
      reads.add(k)
      return v
    },
  })
}
// The same shape with each corner kept once: { verts: bytes, index: which corner each of the triangles' is }
export function shared(arr, stride) {
  const s4 = stride / 4, u = new Uint32Array(arr.buffer, arr.byteOffset, arr.byteLength / 4), n = Math.floor(u.length / s4), index = new Uint32Array(n)
  let bits = 4; while (1 << bits < n * 1.5) bits++
  const table = new Int32Array(1 << bits).fill(-1), mask = (1 << bits) - 1, out = new Uint32Array(n * s4)
  let many = 0
  for (let v = 0; v < n; v++) {
    const a = v * s4
    let h = 0; for (let q = 0; q < s4; q++) { h = Math.imul(h ^ u[a + q], 2654435761); h ^= h >>> 15 }
    h &= mask
    let r
    for (; (r = table[h]) >= 0; h = (h + 1) & mask) { const b = r * s4; let q = 0; while (q < s4 && out[b + q] === u[a + q]) q++; if (q === s4) break }
    if (r < 0) { r = table[h] = many++; for (let q = 0; q < s4; q++) out[r * s4 + q] = u[a + q] }
    index[v] = r
  }
  return { verts: new Uint8Array(out.slice(0, many * s4).buffer), index: many < 65536 ? new Uint16Array(index) : index }
}
// the whole of a person's making: { fine: { verts, index }, coarse: [the same, ...], who, reads }, or null for nobody
export function makePerson(art, t, part) {
  const reads = new Set(), built = buildMesh(art.mesh, recordProxy(t, reads), 0)
  if (!built) return { reads: [...reads] }
  const fine = pack(built, part), coarse = part.isStd ? [] : [1, 2, 3].map((L) => coarser(fine, part.pk, PERSON_CELL[L]))
  const of = (a) => shared(a, part.isStd ? STRIDE * 4 : part.pk.stride)
  return { fine: of(fine), coarse: coarse.map(of), who: built.who, reads: [...reads] }
}
