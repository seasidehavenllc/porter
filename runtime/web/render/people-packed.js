// A made person as small as they go in a file, and back. Corners of a person lie by their neighbours, so each number is
// kept as how it differs from the last corner's, all first bytes together, then all second ones: what zips well.
// [how long the note is, u32][the note, JSON][for each making: its corners' numbers, then which corner each triangle's is]
const WIDE = { u8: 1, s16: 2, f32: 4 }
const kindOf = (a) => (/^(unorm|snorm|uint|sint)8/.test(a.format) ? 'u8' : /16/.test(a.format) ? 's16' : 'f32')
// every number of a corner: where it is and how wide
const lanesOf = (pk) => [0, 4, 8].map((off) => ({ off, wide: 4, place: true })).concat(pk.at.flatMap((a) => { const k = kindOf(a); return Array.from({ length: a.n }, (_, i) => ({ off: a.off + i * WIDE[k], wide: WIDE[k] })) }))
const PLACE = 16384, STEP = 16 // a place to a tenth of a millimetre; a 16 bit number to one part in two thousand

export function packPerson(made, pk) {
  const lanes = lanesOf(pk), S = pk.stride, out = []
  const note = { who: made.who, reads: made.reads, parts: [] }
  for (const { verts, index } of [...(made.coarse || []), made.fine]) {
    const n = verts.byteLength / S, dv = new DataView(verts.buffer, verts.byteOffset, verts.byteLength), fl = new Float32Array(1), as = new Int32Array(fl.buffer)
    for (const l of lanes) {
      const b = new Uint8Array(n * l.wide); let last = 0
      for (let v = 0; v < n; v++) {
        const at = v * S + l.off
        let x = l.wide === 1 ? dv.getUint8(at) : l.wide === 2 ? Math.max(-32767, Math.min(32767, Math.round(dv.getInt16(at, true) / STEP) * STEP)) : l.place ? Math.round(dv.getFloat32(at, true) * PLACE) : ((fl[0] = dv.getFloat32(at, true)), as[0])
        let d = (x - last) | 0; last = x
        d = l.wide === 1 ? (d << 24) >> 24 : l.wide === 2 ? (d << 16) >> 16 : d
        d = (d << 1) ^ (d >> 31) // (small either way is a small number)
        for (let q = 0; q < l.wide; q++) b[q * n + v] = (d >>> (8 * q)) & 255
      }
      out.push(b)
    }
    const m = index.length, b = new Uint8Array(m * 3); let top = 0
    for (let i = 0; i < m; i++) { const d = top - index[i]; b[i] = d & 255; b[m + i] = (d >> 8) & 255; b[2 * m + i] = d >> 16; if (index[i] === top) top++ }
    out.push(b); note.parts.push([n, m])
  }
  const text = new TextEncoder().encode(JSON.stringify(note)), all = new Uint8Array(4 + text.length + out.reduce((k, b) => k + b.length, 0))
  new DataView(all.buffer).setUint32(0, text.length, true); all.set(text, 4)
  let o = 4 + text.length; for (const b of out) { all.set(b, o); o += b.length }
  return all
}

// back, some of it at a time: each step is a small part of the work, so a picture can be drawn between (its last value: the person)
export function* unpackPerson(all, pk) {
  const lanes = lanesOf(pk), S = pk.stride, h = new DataView(all.buffer, all.byteOffset).getUint32(0, true), note = JSON.parse(new TextDecoder().decode(all.subarray(4, 4 + h)))
  let o = 4 + h
  const parts = []
  for (const [n, m] of note.parts) {
    // (the coarser makings come first, and are soon there: someone can be seen by them till the finest is)
    if (parts.length && parts.length === note.parts.length - 1) yield { coarse: parts.slice(), who: note.who, reads: note.reads }
    const buf = new ArrayBuffer(n * S), u8 = new Uint8Array(buf), i16 = new Int16Array(buf, 0, buf.byteLength >> 1), i32 = new Int32Array(buf), f32 = new Float32Array(buf)
    for (const { off, wide, place } of lanes) {
      const a = all.subarray(o, o + n * wide); o += n * wide
      let x = 0
      if (wide === 1) for (let v = 0, at = off; v < n; v++, at += S) { const d = a[v]; x = (x + ((d >> 1) ^ -(d & 1))) | 0; u8[at] = x }
      else if (wide === 2) for (let v = 0, at = off >> 1, s = S >> 1; v < n; v++, at += s) { const d = a[v] | (a[n + v] << 8); x = (x + ((d >>> 1) ^ -(d & 1))) | 0; i16[at] = x }
      else for (let v = 0, at = off >> 2, s = S >> 2; v < n; v++, at += s) { const d = a[v] | (a[n + v] << 8) | (a[2 * n + v] << 16) | (a[3 * n + v] << 24); x = (x + ((d >>> 1) ^ -(d & 1))) | 0; if (place) f32[at] = x / PLACE; else i32[at] = x }
      yield
    }
    const a = all.subarray(o, o + 3 * m), index = n < 65536 ? new Uint16Array(m) : new Uint32Array(m); o += 3 * m
    let top = 0
    for (let i = 0; i < m; i++) { const x = top - (a[i] | (a[m + i] << 8) | (a[2 * m + i] << 16)); index[i] = x; if (x === top) top++ }
    parts.push({ verts: u8, index }); yield
  }
  return { fine: parts.at(-1), coarse: parts.slice(0, -1), who: note.who, reads: note.reads }
}
