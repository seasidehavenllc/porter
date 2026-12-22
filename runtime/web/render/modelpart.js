// A model of the store as a part like any other: its corners with their bones, its pictures, and a shader that a
// game's own text may take over in part (vertex, fragment, painted, keep).
import { modelOf } from '../../models.js'

let made = 0
export const modelPath = (m) => (typeof m === 'string' ? m : typeof m?.path === 'string' ? m.path : typeof m?.model === 'string' ? m.model : '')

// its pictures as the browser draws them; the small ones kept as numbers too, for a model placed inside a mesh
export async function modelPictures(M) {
  if (M.pictures) return M.pictures
  M.pictures = await Promise.all(M.images.map(async (i) => { if (!i) return null; try { return await createImageBitmap(new Blob([i.bytes], { type: i.type }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }) } catch { return null } }))
  M.small = M.pictures.map((p) => { if (!p) return null; const w = Math.min(128, p.width), h = Math.min(128, p.height), c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true }); c.drawImage(p, 0, 0, w, h); return { w, h, data: c.getImageData(0, 0, w, h).data } })
  return M.pictures
}

export async function modelPart(mod, file) {
  const path = modelPath(mod.model), M = modelOf(path)
  await modelPictures(M)
  const id = ++made, own = typeof mod.shader === 'string' ? mod.shader : '', has = (n) => new RegExp('\\bfn\\s+' + n + '\\s*\\(').test(own)
  const shown = [...new Set(M.materials.flatMap((m) => [m.image, m.glow, m.finish]))].filter((i) => i >= 0 && M.pictures[i]), layer = (i) => shown.indexOf(i)
  const pic = `modelPicture${id}_`
  const vo = own.includes('struct VertexOutput') ? '' : 'struct VertexOutput { at: vec3f, normal: vec3f, color: vec4f, uv: vec2f, slot: f32, finish: vec4f, glow: vec4f }'
  const look = (l) => (shown.length ? `textureSample(${pic}, repeatSampler, c.uv, u32(max(${l}, 0.)))` : 'vec4f(1.)')
  const shader = `${vo}
${has('vertex') ? '' : `fn vertex(v: VertexInput, k: Thing) -> VertexOutput {
  var o: VertexOutput;
  let base = boneBase_(k); let tall = size_y(k);
  var at = vec3f(0.); var n = vec3f(0.); var sum = 0.;
  if (base >= 0) {
    for (var i = 0u; i < 4u; i++) {
      let w = v.weights[i]; if (w <= 0.) { continue; }
      let b = min(v.bones[i], boneCount_(k) - 1u); let q = boneTurnWorld_(k, b);
      at += w * (boneAt(k, b) + motionTurns(q, (v.at - boneRest_(k, b)) * tall));
      n += w * motionTurns(q, v.normal); sum += w;
    }
  }
  if (sum > 0.) { at = at / sum; } else { at = vec3f(at_x(k), at_y(k), at_z(k)) + rotate(v.at * tall, k); n = rotate(v.normal, k); }
  o.at = at; o.normal = normalize(n + vec3f(1e-9)); o.color = v.color; o.uv = v.uv; o.slot = v.slot; o.finish = v.finish; o.glow = v.glow;
  return o;
}`}
fn modelColor${id}_(c: VertexOutput) -> vec4f { ${vo ? `let p = ${look('c.glow.w')}; let shown = select(vec4f(1.), vec4f(srgbIn_(p.rgb), p.a), c.glow.w >= 0.); return vec4f(c.color.rgb, 1.) * vec4f(shown.rgb, shown.a * c.color.a);` : 'return vec4f(1.);'} }
${has('painted') ? '' : `fn painted(c: VertexOutput) -> vec4f { return modelColor${id}_(c); }`}
${has('fragment') ? '' : `fn fragment(c: VertexOutput) -> Painted_ {
  let base = modelColor${id}_(c);
  var color = base.rgb;
  ${has('painted') ? 'color = painted(c);' : ''}
  let finish = ${shown.length ? `select(vec4f(1.), ${look('c.finish.w')}, c.finish.w >= 0.)` : 'vec4f(1.)'};
  return Painted_(color, c.at, faceView_(c.normal, c.at), clamp(c.finish.x * finish.g, .04, 1.), c.finish.y * finish.b, c.glow.rgb, 1., true);
}`}
${has('keep') || !vo ? '' : `fn keep(c: VertexOutput) -> bool { return modelColor${id}_(c).a >= c.finish.z; }`}
${has('vertex') || vo ? own : own}`
  return {
    ...mod, shader,
    attributes: { normal: 'float32x3', color: 'float32x4', uv: 'float32x2', slot: 'float32', finish: 'float32x4', glow: 'float32x4', bones: 'uint8x4', weights: 'unorm8x4' },
    textures: { ...(mod.textures || {}), ...(shown.length ? { [pic]: { source: shown.map((i) => M.pictures[i]), layers: true, mips: true } } : {}) },
    modelRig: M.rig || true,
    solid: solidOf(M),
    mesh(m) {
      for (const p of M.parts) {
        const mat = M.materials[p.slot] || M.materials[0], c = mat.color, cut = mat.alpha === 'MASK' ? mat.cutoff : mat.alpha === 'BLEND' ? 0.4 : -1
        for (let i = 0; i + 2 < p.index.length; i += 3) for (let q = 0; q < 3; q++) {
          const v = p.index[i + q], w = p.colorWide, C = p.color
          m.vertex(p.at[v * 3], p.at[v * 3 + 1], p.at[v * 3 + 2], p.normal[v * 3], p.normal[v * 3 + 1], p.normal[v * 3 + 2],
            c[0] * (C ? C[v * w] : 1), c[1] * (C ? C[v * w + 1] : 1), c[2] * (C ? C[v * w + 2] : 1), c[3] * (C && w > 3 ? C[v * w + 3] : 1),
            p.uv ? p.uv[v * 2] : 0, p.uv ? p.uv[v * 2 + 1] : 0, p.slot, mat.rough, mat.metal, cut, layer(mat.finish), mat.emissive[0], mat.emissive[1], mat.emissive[2], layer(mat.image),
            p.bones[v * 4], p.bones[v * 4 + 1], p.bones[v * 4 + 2], p.bones[v * 4 + 3], p.weights[v * 4], p.weights[v * 4 + 1], p.weights[v * 4 + 2], p.weights[v * 4 + 3])
        }
      }
    },
  }
}
// its triangles one tall from its foot, for physics
export function solidOf(M) {
  let n = 0
  for (const p of M.parts) n += p.index.length
  const o = new Float32Array(n * 3)
  let q = 0
  for (const p of M.parts) for (const i of p.index) { o[q++] = p.at[i * 3]; o[q++] = p.at[i * 3 + 1]; o[q++] = p.at[i * 3 + 2] }
  return o
}
// a model placed inside another mesh: its corners in the builder's own terms (20 floats each), its pictures as the color of each corner
export function modelCorners(path, push) {
  const M = modelOf(path), g = (x) => Math.max(0, x) ** (1 / 2.2)
  for (const p of M.parts) {
    const mat = M.materials[p.slot] || M.materials[0], pic = mat.image >= 0 ? M.small?.[mat.image] : null, glow = mat.emissive.some((x) => x > 0)
    for (const v of p.index) {
      let c = [g(mat.color[0]), g(mat.color[1]), g(mat.color[2])]
      if (p.color) c = c.map((x, i) => x * g(p.color[v * p.colorWide + i]))
      if (pic && p.uv) { const f = (x) => x - Math.floor(x), o = (Math.min(pic.h - 1, Math.floor(f(p.uv[v * 2 + 1]) * pic.h)) * pic.w + Math.min(pic.w - 1, Math.floor(f(p.uv[v * 2]) * pic.w))) * 4; c = c.map((x, i) => x * pic.data[o + i] / 255) }
      push([p.at[v * 3], p.at[v * 3 + 1], p.at[v * 3 + 2], p.normal[v * 3], p.normal[v * 3 + 1], p.normal[v * 3 + 2], c[0], c[1], c[2], 1, ...mat.emissive, glow ? 1 : 0, mat.rough, mat.metal, 0, glow ? 1 : 0, p.uv ? p.uv[v * 2] : 0, p.uv ? p.uv[v * 2 + 1] : 0])
    }
  }
}
