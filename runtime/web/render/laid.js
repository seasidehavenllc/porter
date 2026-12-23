// How a shape lies in the graphics card's memory, of which a phone has little: each corner that is the same as
// another kept once, and a corner in 52 bytes for the 80 it is made in.
import { STRIDE } from './geometry.js'
import { shared } from './people.js'
export const SMALL = 52
// where each of lib/mesh's own values lies in a small corner, in the order they are declared
export const SMALL_AT = [['float32x3', 0], ['snorm16x4', 12], ['float16x4', 20], ['float16x4', 28], ['float16x4', 36], ['float32x2', 44]]
const F = new Float32Array(1), U = new Uint32Array(F.buffer)
export function half(v) {
  F[0] = v; const x = U[0], s = (x >>> 16) & 0x8000, e = ((x >>> 23) & 255) - 112, m = x & 0x7fffff
  if (e >= 31) return v !== v ? s | 0x7e00 : s | 0x7bff // (as large as it can say, for what is larger)
  if (e > 0) { const r = (e << 10) + (m >>> 13) + ((m >>> 12) & 1); return s | Math.min(r, 0x7bff) }
  return e < -10 ? s : s | (((m | 0x800000) >>> (13 - e)) + 1 >>> 1)
}
const part = (v) => Math.round(Math.max(-1, Math.min(1, v || 0)) * 32767)
export function small(a) {
  const n = Math.floor(a.length / STRIDE), out = new ArrayBuffer(n * SMALL), f = new Float32Array(out), h = new Uint16Array(out), i16 = new Int16Array(out)
  for (let v = 0; v < n; v++) {
    const s = v * STRIDE, o = v * 13, w = v * 26
    f[o] = a[s]; f[o + 1] = a[s + 1]; f[o + 2] = a[s + 2]
    i16[w + 6] = part(a[s + 3]); i16[w + 7] = part(a[s + 4]); i16[w + 8] = part(a[s + 5])
    for (let q = 0; q < 12; q++) h[w + 10 + q] = half(a[s + 6 + q])
    f[o + 11] = a[s + 18]; f[o + 12] = a[s + 19]
  }
  return new Uint8Array(out)
}
// a shape's corners as they go to the card: { verts, index } (index null where its corners are asked for by number)
export function lying(arr, stride, std, once = true) {
  if (once) { const s = shared(arr, stride); if (s.verts.byteLength + s.index.byteLength < arr.byteLength) return { verts: std ? small(new Float32Array(s.verts.buffer)) : s.verts, index: s.index } }
  return { verts: std ? small(arr instanceof Float32Array ? arr : new Float32Array(arr.buffer, arr.byteOffset, arr.byteLength >> 2)) : arr, index: null }
}
// two numbers that tell one shape's bytes from another's
export function markOf(arr) {
  const u = new Uint32Array(arr.buffer, arr.byteOffset, arr.byteLength >> 2); let a = 1, b = 2
  for (let i = 0; i < u.length; i++) { a = Math.imul(a ^ u[i], 2654435761); a ^= a >>> 15; b = Math.imul(b + u[i], 1597334677); b ^= b >>> 13 }
  return u.length + '.' + (a >>> 0) + '.' + (b >>> 0)
}
