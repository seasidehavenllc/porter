// Models of the store (.glb): read, laid in a box one tall standing on nought and facing -z, with their bones and
// clips as a skeleton of rigs.js. The app fetches those its game names before it starts (loadModels); one that is
// not here has no corners, no bones and no clips.
import { rig, RIGS } from './rigs.js'

const models = new Map() // path -> model
const KINDS = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }
const WIDE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 }
const LEAST = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535, 5125: 4294967295 }
const CAN = new Set(['KHR_mesh_quantization', 'KHR_materials_unlit', 'KHR_materials_emissive_strength', 'KHR_texture_transform', 'EXT_texture_webp', 'KHR_materials_ior', 'KHR_materials_specular', 'KHR_materials_clearcoat', 'KHR_materials_transmission', 'KHR_materials_volume', 'KHR_materials_sheen'])

export function readGlb(buffer) {
  const b = buffer instanceof ArrayBuffer ? buffer : buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength), v = new DataView(b)
  if (v.getUint32(0, true) !== 0x46546c67) throw new Error('not a .glb')
  let json = null, bin = null
  for (let o = 12; o + 8 <= b.byteLength;) { const n = v.getUint32(o, true), k = v.getUint32(o + 4, true); if (k === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(b, o + 8, n))); else if (k === 0x004e4942) bin = [o + 8, n]; o += 8 + n }
  return { json, buffer: b, bin }
}
const cannot = (j) => (j.extensionsRequired || []).filter((e) => !CAN.has(e))

// an accessor's numbers, as floats when they are fractions told in whole numbers
function numbers(G, i, whole) {
  const j = G.json, a = j.accessors[i], w = WIDE[a.type], K = KINDS[a.componentType], out = new (whole ? Uint32Array : Float32Array)(a.count * w)
  const put = (view, off, n, to) => {
    const bv = j.bufferViews[view], at = G.bin[0] + (bv.byteOffset || 0) + (off || 0), z = K.BYTES_PER_ELEMENT, step = bv.byteStride || w * z, dv = new DataView(G.buffer)
    const get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType], k = a.normalized && !whole ? 1 / LEAST[a.componentType] : 1
    for (let r = 0; r < n; r++) for (let c = 0; c < w; c++) out[to(r) * w + c] = Math.max(whole ? 0 : -Infinity, dv[get](at + r * step + c * z, true) * k)
  }
  if (a.bufferView !== undefined) put(a.bufferView, a.byteOffset, a.count, (r) => r)
  if (a.sparse) { const s = a.sparse, ib = j.bufferViews[s.indices.bufferView], idx = new KINDS[s.indices.componentType](G.buffer.slice(G.bin[0] + (ib.byteOffset || 0) + (s.indices.byteOffset || 0), G.bin[0] + (ib.byteOffset || 0) + (s.indices.byteOffset || 0) + s.count * KINDS[s.indices.componentType].BYTES_PER_ELEMENT)); put(s.values.bufferView, s.values.byteOffset, s.count, (r) => idx[r]) }
  return out
}

// ---- turns and places (row-major 3x4)
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]
const mul = (a, b) => { const o = new Array(12); for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) o[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0); return o }
const on = (m, x, y, z) => [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]]
const trs = (t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) => { const [x, y, z, w] = q; return [(1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y - z * w) * s[1], 2 * (x * z + y * w) * s[2], t[0], 2 * (x * y + z * w) * s[0], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z - x * w) * s[2], t[1], 2 * (x * z - y * w) * s[0], 2 * (y * z + x * w) * s[1], (1 - 2 * (x * x + y * y)) * s[2], t[2]] }
const ofNode = (n) => (n.matrix ? [0, 1, 2].flatMap((r) => [0, 1, 2, 3].map((c) => n.matrix[c * 4 + r])) : trs(n.translation, n.rotation, n.scale))
// the turn in a place whose axes may be stretched
function turnOf(m) {
  const col = [0, 1, 2].map((c) => { const v = [m[c], m[4 + c], m[8 + c]], l = Math.hypot(...v) || 1; return v.map((x) => x / l) }), [X, Y, Z] = col, t = X[0] + Y[1] + Z[2]
  let q
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(Y[2] - Z[1]) / s, (Z[0] - X[2]) / s, (X[1] - Y[0]) / s, s / 4] }
  else if (X[0] > Y[1] && X[0] > Z[2]) { const s = Math.sqrt(1 + X[0] - Y[1] - Z[2]) * 2; q = [s / 4, (Y[0] + X[1]) / s, (Z[0] + X[2]) / s, (Y[2] - Z[1]) / s] }
  else if (Y[1] > Z[2]) { const s = Math.sqrt(1 + Y[1] - X[0] - Z[2]) * 2; q = [(Y[0] + X[1]) / s, s / 4, (Z[1] + Y[2]) / s, (Z[0] - X[2]) / s] }
  else { const s = Math.sqrt(1 + Z[2] - X[0] - Y[1]) * 2; q = [(Z[0] + X[2]) / s, (Z[1] + Y[2]) / s, s / 4, (X[1] - Y[0]) / s] }
  const l = Math.hypot(...q) || 1
  return q.map((x) => x / l)
}

export function makeModel(path, buffer) {
  const G = readGlb(buffer), j = G.json, no = cannot(j)
  if (no.length) throw new Error('a model needs ' + no.join(', '))
  const nodes = j.nodes || [], up = nodes.map(() => -1)
  nodes.forEach((n, i) => (n.children || []).forEach((c) => { up[c] = i }))
  const world = []
  const placed = (i) => (world[i] ||= up[i] >= 0 ? mul(placed(up[i]), ofNode(nodes[i])) : ofNode(nodes[i]))
  const reach = new Set(), visit = (i) => { reach.add(i); (nodes[i].children || []).forEach(visit) }
  ;(j.scenes?.[j.scene || 0]?.nodes || nodes.map((_, i) => i).filter((i) => up[i] < 0)).forEach(visit)
  // its bones: every joint of its skins, and in a model that has none but whose clips move its parts, those parts
  const joints = []
  for (const s of j.skins || []) for (const n of s.joints) if (!joints.includes(n)) joints.push(n)
  const moved = new Set((j.animations || []).flatMap((a) => a.channels.map((c) => c.target.node)))
  if (!joints.length) for (const i of moved) if (i !== undefined && reach.has(i)) joints.push(i)
  if (joints.length > 255) joints.length = 255
  const over = (i) => { for (let p = up[i]; p >= 0; p = up[p]) if (joints.includes(p)) return joints.indexOf(p); return -1 }
  const parts = []
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (const i of reach) {
    const n = nodes[i]
    if (n.mesh === undefined) continue
    const skin = n.skin !== undefined ? j.skins[n.skin] : null, W = placed(i)
    let binds = null
    if (skin) { const inv = skin.inverseBindMatrices !== undefined ? numbers(G, skin.inverseBindMatrices) : null; binds = skin.joints.map((jn, q) => { const m = inv ? [0, 1, 2].flatMap((r) => [0, 1, 2, 3].map((c) => inv[q * 16 + c * 4 + r])) : I; return mul(placed(jn), m) }) }
    const rides = joints.includes(i) ? joints.indexOf(i) : over(i)
    for (const p of j.meshes[n.mesh].primitives) {
      if ((p.mode ?? 4) !== 4 || p.attributes.POSITION === undefined) continue
      const A = p.attributes, P = numbers(G, A.POSITION), count = P.length / 3, N = A.NORMAL !== undefined ? numbers(G, A.NORMAL) : null, uv = A.TEXCOORD_0 !== undefined ? numbers(G, A.TEXCOORD_0) : null
      const cw = A.COLOR_0 !== undefined ? WIDE[j.accessors[A.COLOR_0].type] : 0, C = cw ? numbers(G, A.COLOR_0) : null
      const JN = skin && A.JOINTS_0 !== undefined ? numbers(G, A.JOINTS_0, true) : null, WT = JN ? numbers(G, A.WEIGHTS_0) : null
      const at = new Float32Array(count * 3), nn = new Float32Array(count * 3), bones = new Uint8Array(count * 4), weights = new Float32Array(count * 4)
      for (let c = 0; c < count; c++) {
        let m = W
        if (JN) { m = new Array(12).fill(0); let sum = 0; for (let q = 0; q < 4; q++) { const w = WT[c * 4 + q]; if (!(w > 0)) continue; sum += w; const B = binds[JN[c * 4 + q]]; for (let e = 0; e < 12; e++) m[e] += B[e] * w; bones[c * 4 + q] = Math.max(0, joints.indexOf(skin.joints[JN[c * 4 + q]])); weights[c * 4 + q] = w } if (sum > 0) { m = m.map((e) => e / sum); for (let q = 0; q < 4; q++) weights[c * 4 + q] /= sum } else m = W }
        else { bones[c * 4] = Math.max(0, rides); weights[c * 4] = 1 }
        const w = on(m, P[c * 3], P[c * 3 + 1], P[c * 3 + 2])
        for (let e = 0; e < 3; e++) { at[c * 3 + e] = w[e]; if (w[e] < lo[e]) lo[e] = w[e]; if (w[e] > hi[e]) hi[e] = w[e] }
        if (N) { const o = on(m, 0, 0, 0), t = on(m, N[c * 3], N[c * 3 + 1], N[c * 3 + 2]), d = [t[0] - o[0], t[1] - o[1], t[2] - o[2]], l = Math.hypot(...d) || 1; nn[c * 3] = d[0] / l; nn[c * 3 + 1] = d[1] / l; nn[c * 3 + 2] = d[2] / l }
      }
      const index = p.indices !== undefined ? numbers(G, p.indices, true) : Uint32Array.from({ length: count }, (_, q) => q)
      if (!N) for (let q = 0; q + 2 < index.length; q += 3) { const [a, b, c] = [index[q] * 3, index[q + 1] * 3, index[q + 2] * 3], u = [at[b] - at[a], at[b + 1] - at[a + 1], at[b + 2] - at[a + 2]], v = [at[c] - at[a], at[c + 1] - at[a + 1], at[c + 2] - at[a + 2]], f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; for (const e of [a, b, c]) for (let k = 0; k < 3; k++) nn[e + k] += f[k] }
      parts.push({ at, normal: nn, uv, color: C, colorWide: cw, bones, weights, index, slot: p.material ?? 0 })
    }
  }
  // one tall, standing on nought, its middle over it; a file faces +z, a thing -z
  const tall = hi[1] - lo[1] > 1e-6 ? hi[1] - lo[1] : 1, k = 1 / tall, cx = (lo[0] + hi[0]) / 2, cz = (lo[2] + hi[2]) / 2
  const lay = (x, y, z) => [-(x - cx) * k, (y - lo[1]) * k, -(z - cz) * k]
  for (const p of parts) for (let c = 0; c < p.at.length; c += 3) { const w = lay(p.at[c], p.at[c + 1], p.at[c + 2]); p.at.set(w, c); p.normal[c] *= -1; p.normal[c + 2] *= -1 }
  const materials = (j.materials?.length ? j.materials : [{}]).map((m) => {
    const b = m.pbrMetallicRoughness || {}, img = (t) => { if (!t) return -1; const x = j.textures?.[t.index]; return x?.source ?? x?.extensions?.EXT_texture_webp?.source ?? -1 }, s = m.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1
    return { color: b.baseColorFactor || [1, 1, 1, 1], metal: b.metallicFactor ?? 1, rough: b.roughnessFactor ?? 1, emissive: (m.emissiveFactor || [0, 0, 0]).map((x) => x * s), image: img(b.baseColorTexture), glow: img(m.emissiveTexture), finish: img(b.metallicRoughnessTexture), alpha: m.alphaMode || 'OPAQUE', cutoff: m.alphaCutoff ?? 0.5 }
  })
  const images = (j.images || []).map((m) => { if (m.bufferView === undefined) return null; const bv = j.bufferViews[m.bufferView]; return { type: m.mimeType || 'image/png', bytes: new Uint8Array(G.buffer, G.bin[0] + (bv.byteOffset || 0), bv.byteLength) } })
  const M = { path, parts, materials, images, tall, bones: {}, clips: [], rig: null }
  if (joints.length) {
    const names = [], used = new Set()
    joints.forEach((n, i) => { let s = nodes[n].name || 'bone' + i; while (used.has(s)) s += '_'; used.add(s); names.push(s) })
    const def = {}
    joints.forEach((n, i) => { const w = on(placed(n), 0, 0, 0), p = over(n); def[names[i]] = { ...(p >= 0 ? { parent: names[p] } : {}), at: lay(...w) } })
    const R = rig('model:' + path, def, legsOf(names, joints.map((n) => over(n))))
    R.model = path; R.upright = true
    // (a file's turns are in its own frame, which stands half round from a thing's)
    const half = [0, 1, 0, 0], qm = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]], conj = (q) => [-q[0], -q[1], -q[2], q[3]]
    const rest = joints.map((n) => turnOf(placed(n))), stem = joints.map((n) => (up[n] >= 0 ? placed(up[n]) : I)), stemTurn = stem.map(turnOf)
    M.bones = R.bones
    for (const a of j.animations || []) {
      const tracks = []
      let seconds = 0
      for (const c of a.channels) {
        const b = joints.indexOf(c.target.node), s = a.samplers[c.sampler]
        if (b < 0 || !/^(rotation|translation)$/.test(c.target.path)) continue
        const t = numbers(G, s.input), w = c.target.path === 'rotation' ? 4 : 3, raw = numbers(G, s.output), cubic = s.interpolation === 'CUBICSPLINE', out = cubic ? new Float32Array(t.length * w) : raw
        if (cubic) for (let i = 0; i < t.length; i++) for (let e = 0; e < w; e++) out[i * w + e] = raw[(i * 3 + 1) * w + e]
        seconds = Math.max(seconds, t[t.length - 1] || 0)
        tracks.push({ bone: names[b], b, turn: w === 4, t, out, step: s.interpolation === 'STEP', first: nodes[c.target.node].translation || [0, 0, 0] })
      }
      const at = (tr, x) => { const { t, out } = tr, w = tr.turn ? 4 : 3; let i = 0, h = t.length - 1; if (x >= t[h]) return Array.from(out.subarray(h * w, h * w + w)); while (h - i > 1) { const m = (i + h) >> 1; if (t[m] <= x) i = m; else h = m } if (x <= t[0]) return Array.from(out.subarray(0, w)); const u = tr.step ? 0 : (x - t[i]) / (t[h] - t[i] || 1), a = out.subarray(i * w, i * w + w), b = out.subarray(h * w, h * w + w); let s = 1; if (tr.turn && a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0) s = -1; const o = Array.from(a, (v, e) => v + (b[e] * s - v) * u); if (tr.turn) { const l = Math.hypot(...o) || 1; return o.map((v) => v / l) } return o }
      M.clips.push({ name: a.name || 'clip' + M.clips.length, seconds: seconds || 1, pose(p, x) {
        for (const tr of tracks) {
          const v = at(tr, x)
          // from rest, as the body stands: what its parent's frame, its own turn now and its rest come to
          if (tr.turn) p.swing(tr.bone, qm(qm(half, qm(qm(stemTurn[tr.b], v), conj(rest[tr.b]))), conj(half)))
          else { const m = stem[tr.b], d = [v[0] - tr.first[0], v[1] - tr.first[1], v[2] - tr.first[2]]; p.move(tr.bone, -(m[0] * d[0] + m[1] * d[1] + m[2] * d[2]) * k, (m[4] * d[0] + m[5] * d[1] + m[6] * d[2]) * k, -(m[8] * d[0] + m[9] * d[1] + m[10] * d[2]) * k) }
        }
      } })
    }
    M.rig = R
  }
  return M
}
// the legs of a person's or a beast's bones, by what their maker called them: [thigh, shin, foot]
function legsOf(names, parent) {
  const legs = [], foot = /(foot|ankle|hoof|paw)(?!.*(toe|end|ik|ctrl))/i
  names.forEach((n, i) => { if (!foot.test(n)) return; const m = parent[i], u = m >= 0 ? parent[m] : -1; if (u >= 0 && /leg|thigh|calf|shin|knee|limb/i.test(names[m] + names[u])) legs.push([names[u], names[m], n]) })
  return legs.length ? { legs } : {}
}

const NONE = { parts: [], materials: [], images: [], tall: 1, bones: {}, clips: [], rig: null }
export const modelOf = (path) => models.get(String(path)) || NONE
export const loadedModels = () => [...models.values()]
export const hasModel = (path) => models.has(String(path))
export function addModel(path, buffer) { const m = makeModel(path, buffer); models.set(path, m); return m }
export async function loadModels(paths, onError = () => {}) {
  await Promise.all([...new Set(paths)].filter((p) => !models.has(p)).map(async (p) => { try { const r = await fetch(encodeURI(p)); if (!r.ok) throw new Error(String(r.status)); addModel(p, await r.arrayBuffer()) } catch (e) { onError(p + ': ' + e.message) } }))
}
export { RIGS }
