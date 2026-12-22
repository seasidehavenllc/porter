// a small .glb of the tests' own: a tower of two boxes on two bones, the upper one swinging, half red half green
import fs from 'node:fs'
import zlib from 'node:zlib'
const crc = (b) => { let c, r = -1; for (const x of b) { c = (r ^ x) & 255; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; r = (r >>> 8) ^ c } return (r ^ -1) >>> 0 }
const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]) }
const ih = Buffer.alloc(13); ih.writeUInt32BE(2, 0); ih.writeUInt32BE(1, 4); ih[8] = 8; ih[9] = 2
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(Buffer.from([0, 230, 40, 30, 40, 200, 60]))), chunk('IEND', Buffer.alloc(0))])
const P = [], N = [], U = [], J = [], W = []
const box = (y0, y1, r, bone, u) => { for (const [a, s] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) { const b = (a + 1) % 3, c = (a + 2) % 3, q = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]; for (const [i, j] of s > 0 ? q : q.map(([i, j]) => [j, i])) { const v = [0, 0, 0]; v[a] = s; v[b] = i; v[c] = j; P.push(v[0] * r, v[1] > 0 ? y1 : y0, v[2] * r); const n = [0, 0, 0]; n[a] = s; N.push(...n); U.push(u, 0.5); J.push(bone, 0, 0, 0); W.push(1, 0, 0, 0) } } }
box(0, 1, 0.5, 0, 0.25); box(1, 2, 0.3, 1, 0.75)
// a nose on the front, so which way it faces shows (the file faces +z: its back is to a thing's front)
{ const s = P.length; box(1.4, 1.6, 0.1, 1, 0.25); for (let i = s + 2; i < P.length; i += 3) P[i] += 0.35 }
const S = Math.SQRT1_2, inv = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -1, 0, 1]
const bufs = [Buffer.from(new Float32Array(P).buffer), Buffer.from(new Float32Array(N).buffer), Buffer.from(new Float32Array(U).buffer), Buffer.from(new Uint8Array(J).buffer), Buffer.from(new Float32Array(W).buffer), Buffer.from(new Float32Array(inv).buffer), Buffer.from(new Float32Array([0, 1, 2]).buffer), Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, S, S, 0, 0, 0, 1]).buffer), png]
let at = 0
const views = bufs.map((b) => { const v = { buffer: 0, byteOffset: at, byteLength: b.length }; at += Math.ceil(b.length / 4) * 4; return v }), bin = Buffer.concat(bufs.map((b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)])))
const n = P.length / 3, acc = (bufferView, componentType, type, count) => ({ bufferView, componentType, type, count })
const j = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0, 1] }], nodes: [{ mesh: 0, skin: 0 }, { name: 'Base', children: [2] }, { name: 'Top', translation: [0, 1, 0] }], meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2, JOINTS_0: 3, WEIGHTS_0: 4 }, material: 0 }] }], skins: [{ joints: [1, 2], inverseBindMatrices: 5 }], materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0 } }], textures: [{ source: 0 }], images: [{ bufferView: 8, mimeType: 'image/png' }], animations: [{ name: 'Lean', channels: [{ sampler: 0, target: { node: 2, path: 'rotation' } }], samplers: [{ input: 6, output: 7 }] }], accessors: [acc(0, 5126, 'VEC3', n), acc(1, 5126, 'VEC3', n), acc(2, 5126, 'VEC2', n), acc(3, 5121, 'VEC4', n), acc(4, 5126, 'VEC4', n), acc(5, 5126, 'MAT4', 2), acc(6, 5126, 'SCALAR', 3), acc(7, 5126, 'VEC4', 3)], bufferViews: views, buffers: [{ byteLength: bin.length }] }
let js = Buffer.from(JSON.stringify(j)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)])
const h = Buffer.alloc(20); h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + js.length + bin.length, 8); h.writeUInt32LE(js.length, 12); h.writeUInt32LE(0x4e4f534a, 16)
const h2 = Buffer.alloc(8); h2.writeUInt32LE(bin.length, 0); h2.writeUInt32LE(0x004e4942, 4)
fs.writeFileSync(process.argv[2], Buffer.concat([h, js, h2, bin]))
