// A store model as it is served is packed two ways a page can't read by itself: its corners squeezed
// (EXT_meshopt_compression) and its pictures as KTX2 (KHR_texture_basisu). Unpacked here, once, as a game's files
// are fetched: plain corners, PNG pictures of at most 1024 a side.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { createRequire } from 'node:module'
import { MeshoptDecoder } from 'meshoptimizer'
import { readGlb } from '../runtime/models.js'

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1; return n >>> 0 })
const crc = (b) => { let r = 0xffffffff; for (const x of b) r = (r >>> 8) ^ TABLE[(r ^ x) & 255]; return (r ^ 0xffffffff) >>> 0 }
export function png(w, h, rgba) {
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]) }
  let solid = true; for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) { solid = false; break }
  const n = solid ? 3 : 4, raw = Buffer.alloc(h * (w * n + 1))
  // each row told as its difference from the one above, which packs far smaller
  for (let y = 0; y < h; y++) { const o = y * (w * n + 1); raw[o] = 2; for (let x = 0; x < w; x++) for (let c = 0; c < n; c++) raw[o + 1 + x * n + c] = rgba[(y * w + x) * 4 + c] - (y ? rgba[((y - 1) * w + x) * 4 + c] : 0) }
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = solid ? 2 : 6
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))])
}

let basis = null
function transcoder() {
  return (basis ||= (async () => {
    const dir = path.dirname(createRequire(import.meta.url).resolve('three/examples/jsm/libs/basis/basis_transcoder.js'))
    const make = new Function('require', '__dirname', '__filename', fs.readFileSync(path.join(dir, 'basis_transcoder.js'), 'utf8') + '\nreturn BASIS')(createRequire(import.meta.url), dir, path.join(dir, 'basis_transcoder.js'))
    const m = await make({ wasmBinary: fs.readFileSync(path.join(dir, 'basis_transcoder.wasm')) })
    m.initializeBasis()
    return m
  })())
}
export async function ktx2ToPng(bytes, most = 1024) {
  const m = await transcoder(), f = new m.KTX2File(new Uint8Array(bytes))
  try {
    if (!f.isValid() || !f.startTranscoding()) throw new Error('a picture that does not read')
    const W = f.getWidth(), H = f.getHeight(), levels = f.getLevels()
    let l = 0; while (l + 1 < levels && Math.max(W >> l, H >> l) > most) l++
    const w = Math.max(1, W >> l), h = Math.max(1, H >> l), RGBA32 = 13
    const out = new Uint8Array(f.getImageTranscodedSizeInBytes(l, 0, 0, RGBA32))
    if (!f.transcodeImage(out, l, 0, 0, RGBA32, 0, -1, -1)) throw new Error('a picture that does not unpack')
    return png(w, h, out)
  } finally { f.close(); f.delete() }
}

export async function plainGlb(bytes) {
  const { json: j, buffer, bin } = readGlb(bytes), uses = new Set([...(j.extensionsUsed || []), ...(j.extensionsRequired || [])])
  if (!uses.has('EXT_meshopt_compression') && !uses.has('KHR_texture_basisu')) return null
  await MeshoptDecoder.ready
  const all = new Uint8Array(buffer, bin[0], bin[1]), parts = []
  for (const v of j.bufferViews || []) {
    const e = v.extensions?.EXT_meshopt_compression
    if (e) { const o = new Uint8Array(e.count * e.byteStride); MeshoptDecoder.decodeGltfBuffer(o, e.count, e.byteStride, all.subarray(e.byteOffset || 0, (e.byteOffset || 0) + e.byteLength), e.mode, e.filter || 'NONE'); parts.push(o) } else parts.push(all.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength))
  }
  for (const i of j.images || []) if (i.mimeType === 'image/ktx2' && i.bufferView !== undefined) { parts[i.bufferView] = await ktx2ToPng(parts[i.bufferView]); i.mimeType = 'image/png' }
  for (const t of j.textures || []) { const s = t.extensions?.KHR_texture_basisu?.source; if (s !== undefined) { t.source = s; delete t.extensions } }
  let at = 0
  const body = []
  j.bufferViews.forEach((v, i) => { const b = Buffer.from(parts[i]), pad = (4 - (b.length % 4)) % 4; delete v.extensions; v.buffer = 0; v.byteOffset = at; v.byteLength = b.length; body.push(b, Buffer.alloc(pad)); at += b.length + pad })
  j.buffers = [{ byteLength: at }]
  for (const k of ['extensionsUsed', 'extensionsRequired']) if (j[k]) { j[k] = j[k].filter((x) => x !== 'EXT_meshopt_compression' && x !== 'KHR_texture_basisu'); if (!j[k].length) delete j[k] }
  let text = Buffer.from(JSON.stringify(j)); text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)])
  const h = Buffer.alloc(20), h2 = Buffer.alloc(8)
  h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + text.length + at, 8); h.writeUInt32LE(text.length, 12); h.writeUInt32LE(0x4e4f534a, 16); h2.writeUInt32LE(at, 0); h2.writeUInt32LE(0x004e4942, 4)
  return Buffer.concat([h, text, h2, ...body])
}
