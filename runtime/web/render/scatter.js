// What stands on the land (geometry/scatter.js): each layer's mesh set down over and over, `spacing` meters from
// one to the next, where the layer's `where` says. Patches near the eye are full; further off fewer of a patch's
// own stand, each a little larger, till they are too small to see. Drawn instanced: a place is two vec4s.
import { land } from '../../land.js'

// ground: the land's color as light, none for one of pictures. tall: meters over which a layer's root takes it
export const scatterText = (ground, tall) => `
const scatterGround_ = vec3f(${(ground || [0, 0, 0]).map((x) => (Number(x) || 0).toFixed(4)).join(', ')}); const scatterTall_ = ${ground ? tall.toFixed(3) : '0.'};
struct VertexOutput { at: vec3f, normal: vec3f, color: vec4f, emissive: vec3f, material: vec4f }
fn vertex(v: VertexInput, k: Thing) -> VertexOutput {
  var c: VertexOutput;
  let yaw = place1_.x; let s = sin(yaw); let o = cos(yaw); let size = place0_.w;
  let p = v.at * size; let up = place2_.xyz; let sway = place2_.w;
  var q = vec3f(p.x * o + p.z * s, p.y, -p.x * s + p.z * o);
  var n = vec3f(v.normal.x * o + v.normal.z * s, v.normal.y, -v.normal.x * s + v.normal.z * o);
  // on a slope it may lean as the ground does
  q = vec3f(q.x + up.x * q.y, q.y * max(up.y, .3) - dot(up.xz, q.xz) * select(0., 1., up.y < .9999), q.z + up.z * q.y);
  let w = camera.time * 6.283 / max(place1_.w, .2) + place0_.x * .35 + place0_.z * .21;
  let bend = sway * p.y * (sin(w) * .6 + sin(w * 2.3 + 1.) * .3) * clamp(p.y / max(size, .05), 0., 1.);
  c.at = place0_.xyz + q + vec3f(bend, 0., bend * .6);
  c.normal = n;
  // turned about the grays by its hue, lighter or darker by its light
  let a = place1_.y; let t = srgbIn_(v.color.rgb); let g = vec3f(.57735);
  c.color = vec4f(max(t * cos(a) + cross(g, t) * sin(a) + g * dot(g, t) * (1. - cos(a)), vec3f(0.)) * place1_.z, v.color.a);
  // the ground's own color at the root
  c.color = vec4f(mix(scatterGround_, c.color.rgb, select(1., smoothstep(-.1, 1., v.at.y / max(scatterTall_, .01)), scatterTall_ > 0.)), c.color.a);
  c.emissive = v.emissive.rgb; c.material = v.material;
  return c;
}
fn fragment(c: VertexOutput) -> Painted_ {
  // what grows is lit as the ground it stands on is, not leaf by leaf: a field, no glitter
  let n = normalize(mix(faceView_(c.normal, c.at), vec3f(0., 1., 0.), .9));
  return Painted_(c.color.rgb, c.at, n, c.material.x, c.material.y, c.emissive, c.color.a, true);
}`

const PLACE = 12 // floats a place: at, size | yaw, hue, light, period | up, sway
const rnd = (a, b, c) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; h = Math.imul(h, 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296 }
const ranged = (v, r, d) => (Array.isArray(v) ? v[0] + (v[1] - v[0]) * r : typeof v === 'number' ? v : d)

// layers: [{ name, spec, meshes: [{ buf, count, reach, tris }] }], made by the renderer
export function createScatter({ device, layers, hides = () => false }) {
  const patches = new Map()
  let frameNo = 0
  for (const l of layers) {
    l.spacing = Math.max(0.12, Number(l.spec.spacing) || 1)
    l.reach = Math.max(...l.meshes.map((m) => m.reach), 0.05)
    // a patch holds some 500 places; seen to where the thing is some three pixels tall
    l.patch = Math.max(4, Math.min(128, l.spacing * 22))
    l.tris = Math.max(...l.meshes.map((m) => m.count / 3))
    l.far = Math.min(1600, Math.max(24, l.reach * 170))
    l.near = Math.min(l.far, Math.max(6, l.reach * 14)) // to here every one stands
  }
  const up3 = [0, 1, 0]
  function make(l, space, px, pz) {
    const S = l.patch, n = Math.ceil(S / l.spacing), step = S / n, lists = l.meshes.map(() => []), names = land.names, w8 = new Float32Array(8), lies = {}
    let lo = Infinity, hi = -Infinity
    for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) {
      const a = px * 4096 + i, b = pz * 4096 + k, r1 = rnd(a, b, 1), r2 = rnd(a, b, 2), r3 = rnd(a, b, 3)
      const x = px * S + (i + r1) * step, z = pz * S + (k + r2) * step
      const y = land.height(space, x, z)
      if (!Number.isFinite(y)) continue
      const e = 0.5, hx = land.height(space, x + e, z), hz = land.height(space, x, z + e)
      const nx = -(hx - y) / e, nz = -(hz - y) / e, nl = Math.hypot(nx, 1, nz) || 1, up = 1 / nl
      land.shares(space, x, y, z, up, w8)
      for (let q = 0; q < names.length; q++) lies[names[q]] = q < 8 ? w8[q] : 0
      let say = 1
      if (typeof l.spec.where === 'function') { try { say = l.spec.where(x, y, z, up, lies, 0, space) } catch (err) { if (!l.told) { l.told = true; console.warn('porter: scatter ' + l.name + ': ' + (err?.message || err)) } return null } }
      if (say === true) say = 1
      const o = say && typeof say === 'object' ? say : null, density = o ? o.density ?? 1 : Number(say) || 0
      if (!(r3 < density)) continue
      if (hides(space, x, y, z)) continue
      const size = ranged(l.spec.size, rnd(a, b, 4), 1) * (o?.size ?? 1), light = ranged(l.spec.light, rnd(a, b, 5), 1) * (o?.light ?? 1)
      // a hue is a share of a turn, or degrees when it is large
      let hue = ranged(l.spec.hue, rnd(a, b, 6), 0) + (o?.hue ?? 0); hue *= Math.abs(hue) <= 1 ? 6.2832 : 0.01745
      const which = o?.mesh != null ? Math.min(l.meshes.length - 1, Math.max(0, Math.floor(o.mesh))) : Math.floor(rnd(a, b, 7) * l.meshes.length)
      const al = Number(l.spec.align === true ? 1 : l.spec.align) || 0, U = al ? [nx / nl * al, 1 - (1 - up) * al, nz / nl * al] : up3
      const yy = y + (o?.y ?? 0) - 0.02
      lists[which].push([rnd(a, b, 8), [x, yy, z, size, o?.rotation ?? rnd(a, b, 9) * 6.2832, hue, light, Number(l.spec.period) || 2.4, U[0], U[1], U[2], (Number(l.spec.sway) || 0) * 0.5]])
      if (yy < lo) lo = yy; if (yy > hi) hi = yy
    }
    const made = []
    lists.forEach((list, i) => {
      if (!list.length) return
      list.sort((p, q) => p[0] - q[0]) // by lot, so the first few of a patch are spread over it
      const f = new Float32Array(list.length * PLACE)
      list.forEach(([, v], j) => f.set(v, j * PLACE))
      const buf = device.createBuffer({ size: f.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
      device.queue.writeBuffer(buf, 0, f)
      made.push({ mesh: l.meshes[i], buf, n: list.length })
    })
    return { made, lo, hi }
  }
  land?.onChange((space, a, b) => { for (const [k, p] of patches) if (p.space === space && p.x < b[0] && p.x + p.s > a[0] && p.z < b[2] && p.z + p.s > a[2]) { for (const m of p.made?.made || []) m.buf.destroy(); patches.delete(k) } })
  return {
    // -> [[mesh, places, how many]...] for this eye
    gather(space, eye, sides, fw, share) {
      frameNo++
      const out = [], want = []
      for (const l of layers) {
        const S = l.patch, R = l.far * Math.sqrt(share), x0 = Math.floor((eye[0] - R) / S), x1 = Math.floor((eye[0] + R) / S), z0 = Math.floor((eye[2] - R) / S), z1 = Math.floor((eye[2] + R) / S)
        for (let i = x0; i <= x1; i++) for (let k = z0; k <= z1; k++) {
          const d = Math.hypot(Math.max(i * S - eye[0], 0, eye[0] - (i + 1) * S), Math.max(k * S - eye[2], 0, eye[2] - (k + 1) * S))
          if (d > R) continue
          const key = l.name + ',' + space + ',' + i + ',' + k
          let p = patches.get(key)
          if (!p) { want.push([d, key, l, i, k]); continue }
          p.used = frameNo
          if (!p.made?.made.length) continue
          const r = S * 0.71 + l.reach, dx = (i + 0.5) * S - eye[0], dy = (p.made.lo + p.made.hi) / 2 - eye[1], dz = (k + 0.5) * S - eye[2], rr = Math.hypot(r, (p.made.hi - p.made.lo) / 2)
          if (dx * fw[0] + dy * fw[1] + dz * fw[2] < -rr || sides.some((n) => dx * n[0] + dy * n[1] + dz * n[2] > rr)) continue
          const m = d + S * 0.35, f = share * (m <= l.near ? 1 : (l.near / m) ** 1.8) * Math.min(1, Math.max(0, (R - d) / (R * 0.2)))
          for (const g of p.made.made) { const n = Math.ceil(g.n * Math.min(1, f)); if (n > 0) out.push([g.mesh, g.buf, n]) }
        }
      }
      if (want.length) {
        want.sort((a, b) => a[0] - b[0])
        const until = performance.now() + (frameNo < 90 ? 16 : 2.5)
        for (const [, key, l, i, k] of want) { patches.set(key, { space, x: i * l.patch, z: k * l.patch, s: l.patch, made: make(l, space, i, k), used: frameNo }); if (performance.now() > until) break }
      }
      if (frameNo % 240 === 0) for (const [k, p] of patches) if (frameNo - p.used > 600) { for (const m of p.made?.made || []) m.buf.destroy(); patches.delete(k) }
      return out
    },
    get count() { return patches.size },
  }
}
