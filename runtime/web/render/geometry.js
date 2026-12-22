import { finishes } from '../../finishes.js'
import { modelCorners } from './modelpart.js'
// The lib/mesh builder `g`, written from the reference's "modeling" section, plus the raw m.vertex path.
// Every vertex is 20 floats: position 3, normal 3, color 4 (linear rgb, alpha), emissive 4 (linear rgb,
// 1 when set), material 4 (roughness, metalness, uses-thing-color, has-emissive), uv 2.
// Our own implementation; no Spawn code.

export const STRIDE = 20

// OKLCH (l 0..1, c, h degrees) to linear sRGB.
export function oklch(l, c, h) {
  const a = c * Math.cos((h * Math.PI) / 180), b = c * Math.sin((h * Math.PI) / 180)
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b
  const s_ = l - 0.0894841775 * a - 1.291485548 * b
  const L = l_ ** 3, M = m_ ** 3, S = s_ ** 3
  return [
    Math.max(0, 4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S),
    Math.max(0, -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S),
    Math.max(0, -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S),
  ]
}

// 3x4 affine matrices as 12-number arrays, row-major: [r00 r01 r02 tx, r10 r11 r12 ty, r20 r21 r22 tz]
const I = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]
function mul(a, b) {
  const o = new Array(12)
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) o[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c]
    o[r * 4 + 3] = a[r * 4] * b[3] + a[r * 4 + 1] * b[7] + a[r * 4 + 2] * b[11] + a[r * 4 + 3]
  }
  return o
}
// Euler rotation, YXZ order (y turns left, x tilts up), as the reference's rotation.
export function rotYXZ(x, y, z) {
  const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z)
  // Ry * Rx * Rz
  return [
    cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx, 0,
    cx * sz, cx * cz, -sx, 0,
    -sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx, 0,
  ]
}
const apply = (m, p) => [m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3], m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7], m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11]]
function applyN(m, n) {
  // normals by the inverse transpose; for the scales used in models a per-axis divide is enough
  const sx = Math.hypot(m[0], m[4], m[8]) || 1, sy = Math.hypot(m[1], m[5], m[9]) || 1, sz = Math.hypot(m[2], m[6], m[10]) || 1
  const q = [n[0] / (sx * sx), n[1] / (sy * sy), n[2] / (sz * sz)]
  const o = [m[0] * q[0] + m[1] * q[1] + m[2] * q[2], m[4] * q[0] + m[5] * q[1] + m[6] * q[2], m[8] * q[0] + m[9] * q[1] + m[10] * q[2]]
  const l = Math.hypot(...o) || 1
  return [o[0] / l, o[1] / l, o[2] / l]
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }

// A growing float list.
export class Floats {
  constructor(n = 4096) { this.a = new Float32Array(n); this.n = 0 }
  push20(v) {
    if (this.n + STRIDE > this.a.length) { const b = new Float32Array(this.a.length * 2); b.set(this.a); this.a = b }
    this.a.set(v, this.n); this.n += STRIDE
  }
  get vertices() { return this.n / STRIDE }
  get array() { return this.a.subarray(0, this.n) }
}

function colorOf(args) {
  if (args.length === 0 || args[0] == null) return null
  const v = Array.isArray(args[0]) ? args[0] : args
  return oklch(Number(v[0]) || 0, Number(v[1]) || 0, Number(v[2]) || 0)
}

export function createBuilder(out) {
  const st = { m: I(), color: null, alpha: 1, rough: 1, metal: 0, emis: null, smooth: 0.52, surf: -1, across: 2, pic: -1 }
  const stack = []
  const vert = (p, n, uv) => {
    const w = apply(st.m, p), wn = applyN(st.m, n)
    const c = st.color ? st.color.map((x) => x ** (1 / 2.2)) : [1, 1, 1], e = st.emis || [0, 0, 0]
    out.push20([w[0], w[1], w[2], wn[0], wn[1], wn[2], c[0], c[1], c[2], st.alpha, e[0], e[1], e[2], st.emis ? 1 : 0, st.surf >= 0 ? 2 + st.surf : st.rough, st.surf >= 0 ? st.across : st.metal, st.color ? 0 : 1, (st.emis ? 1 : 0) + (st.pic >= 0 ? 2 + 2 * st.pic : 0), uv?.[0] ?? p[3] ?? 0, uv?.[1] ?? p[4] ?? 0])
  }
  const tri = (a, b, c) => { const n = norm(cross(sub(b, a), sub(c, a))); vert(a, n); vert(b, n); vert(c, n) }
  const triN = (a, b, c, na, nb, nc) => { vert(a, na); vert(b, nb); vert(c, nc) }
  const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d) }
  const seg = (s) => Math.max(3, Math.round(s ?? 24))

  // a frame of two axes perpendicular to d
  const basis = (d) => { const n = norm(d); const t = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]; const u = norm(cross(n, t)); return [n, u, cross(u, n)] }
  // revolve a profile [[r, along], ...] around an axis from point o along d, with smooth normals
  function revolve(o, d, prof, s) {
    const [n, u, v] = basis(d); s = seg(s)
    const P = (r, h, a) => [o[0] + n[0] * h + (u[0] * Math.cos(a) + v[0] * Math.sin(a)) * r, o[1] + n[1] * h + (u[1] * Math.cos(a) + v[1] * Math.sin(a)) * r, o[2] + n[2] * h + (u[2] * Math.cos(a) + v[2] * Math.sin(a)) * r]
    for (let i = 0; i + 1 < prof.length; i++) {
      const [r0, h0] = prof[i], [r1, h1] = prof[i + 1]
      const dr = r1 - r0, dh = h1 - h0
      for (let k = 0; k < s; k++) {
        const a0 = (k / s) * Math.PI * 2, a1 = ((k + 1) / s) * Math.PI * 2
        const N = (a) => norm([dh * (u[0] * Math.cos(a) + v[0] * Math.sin(a)) - dr * n[0], dh * (u[1] * Math.cos(a) + v[1] * Math.sin(a)) - dr * n[1], dh * (u[2] * Math.cos(a) + v[2] * Math.sin(a)) - dr * n[2]])
        const p00 = P(r0, h0, a0), p01 = P(r0, h0, a1), p10 = P(r1, h1, a0), p11 = P(r1, h1, a1)
        triN(p00, p10, p11, N(a0), N(a0), N(a1)); triN(p00, p11, p01, N(a0), N(a1), N(a1))
      }
    }
  }
  function disc(o, d, r, s, flip) {
    const [n, u, v] = basis(d); s = seg(s)
    const nn = flip ? n.map((x) => -x) : n
    for (let k = 0; k < s; k++) {
      const a0 = (k / s) * Math.PI * 2, a1 = ((k + 1) / s) * Math.PI * 2
      const p = (a) => [o[0] + (u[0] * Math.cos(a) + v[0] * Math.sin(a)) * r, o[1] + (u[1] * Math.cos(a) + v[1] * Math.sin(a)) * r, o[2] + (u[2] * Math.cos(a) + v[2] * Math.sin(a)) * r]
      triN(o, p(a0), p(a1), nn, nn, nn)
    }
  }
  // ear clipping for extrude
  function triangulate(pts) {
    const idx = pts.map((_, i) => i), out = []
    let area = 0
    for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1] }
    if (area < 0) idx.reverse()
    let guard = 0
    while (idx.length > 3 && guard++ < 10000) {
      let cut = false
      for (let i = 0; i < idx.length; i++) {
        const a = pts[idx[(i + idx.length - 1) % idx.length]], b = pts[idx[i]], c = pts[idx[(i + 1) % idx.length]]
        if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) <= 0) continue
        let inside = false
        for (const j of idx) {
          const p = pts[j]; if (p === a || p === b || p === c) continue
          const s1 = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]), s2 = (c[0] - b[0]) * (p[1] - b[1]) - (c[1] - b[1]) * (p[0] - b[0]), s3 = (a[0] - c[0]) * (p[1] - c[1]) - (a[1] - c[1]) * (p[0] - c[0])
          if (s1 > 0 && s2 > 0 && s3 > 0) { inside = true; break }
        }
        if (inside) continue
        out.push([idx[(i + idx.length - 1) % idx.length], idx[i], idx[(i + 1) % idx.length]]); idx.splice(i, 1); cut = true; break
      }
      if (!cut) break
    }
    if (idx.length === 3) out.push([idx[0], idx[1], idx[2]])
    return out
  }

  const g = {
    color: (...a) => { st.color = colorOf(a) },
    opacity: (a = 1) => { st.alpha = a },
    roughness: (r = 1) => { st.rough = r },
    metalness: (m = 0) => { st.metal = m },
    emissive: (...a) => {
      if (a.length === 0 || a[0] == null) { st.emis = null; return }
      let c, s
      if (Array.isArray(a[0])) { c = a[0]; s = a[1] ?? 1 } else { c = a.slice(0, 3); s = a[3] ?? 1 }
      const rgb = oklch(c[0], c[1], c[2]); st.emis = rgb.map((x) => x * s)
    },
    surface(name, meters = 2) { st.surf = finishes.surfaceId.get(name) ?? -1; st.across = Number(meters) || 2 }, texture(name) { st.pic = finishes.textureId.get(name) ?? -1 }, smooth(a) { st.smooth = a }, flat() { st.smooth = 0 },
    save: () => stack.push({ ...st, m: st.m.slice() }),
    restore: () => { const s = stack.pop(); if (s) Object.assign(st, s) },
    translate: (x = 0, y = 0, z = 0) => { st.m = mul(st.m, [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z]) },
    rotate: (x = 0, y = 0, z = 0) => { st.m = mul(st.m, rotYXZ(x, y, z)) },
    scale: (x = 1, y = x, z = x) => { st.m = mul(st.m, [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0]) },
    tri: (a, b, c) => tri(a, b, c),
    quad: (a, b, c, d) => quad(a, b, c, d),
    box(min, max) {
      const [x0, y0, z0] = min, [x1, y1, z1] = max
      const p = (x, y, z) => [x ? x1 : x0, y ? y1 : y0, z ? z1 : z0]
      quad(p(0, 1, 0), p(0, 1, 1), p(1, 1, 1), p(1, 1, 0)) // top
      quad(p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1)) // bottom
      quad(p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1)) // +z
      quad(p(1, 0, 0), p(0, 0, 0), p(0, 1, 0), p(1, 1, 0)) // -z
      quad(p(1, 0, 1), p(1, 0, 0), p(1, 1, 0), p(1, 1, 1)) // +x
      quad(p(0, 0, 0), p(0, 0, 1), p(0, 1, 1), p(0, 1, 0)) // -x
    },
    sphere(c, r, s) {
      const R = Array.isArray(r) ? r : [r, r, r]; s = seg(s); const st2 = Math.max(2, s >> 1)
      const P = (i, j) => { const th = (i / st2) * Math.PI, ph = (j / s) * Math.PI * 2; const n = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)]; return [[c[0] + n[0] * R[0], c[1] + n[1] * R[1], c[2] + n[2] * R[2]], n] }
      for (let i = 0; i < st2; i++) for (let j = 0; j < s; j++) {
        const [a, na] = P(i, j), [b, nb] = P(i + 1, j), [cc, nc] = P(i + 1, j + 1), [d, nd] = P(i, j + 1)
        triN(a, d, cc, na, nd, nc); triN(a, cc, b, na, nc, nb)
      }
    },
    cylinder(from, to, r = 0.5, r2 = r, s) {
      const d = sub(to, from), h = Math.hypot(...d)
      revolve(from, d, [[r, 0], [r2, h]], s)
      if (r > 0) disc(from, d, r, s, true)
      if (r2 > 0) disc(to, d, r2, s, false)
    },
    capsule(from, to, r = 0.25, s) {
      const d = sub(to, from), h = Math.hypot(...d); s = seg(s)
      const prof = []; const k = Math.max(3, s >> 2)
      for (let i = 0; i <= k; i++) { const a = -Math.PI / 2 + (i / k) * (Math.PI / 2); prof.push([Math.cos(a) * r, Math.sin(a) * r]) }
      for (let i = 0; i <= k; i++) { const a = (i / k) * (Math.PI / 2); prof.push([Math.cos(a) * r, h + Math.sin(a) * r]) }
      revolve(from, d, prof, s)
    },
    torus(c, axis = [0, 1, 0], R = 0.4, tube = 0.1, s) {
      s = seg(s); const [n, u, v] = basis(axis); const t = Math.max(6, s >> 1)
      const P = (i, j) => {
        const a = (i / s) * Math.PI * 2, b = (j / t) * Math.PI * 2
        const ring = [u[0] * Math.cos(a) + v[0] * Math.sin(a), u[1] * Math.cos(a) + v[1] * Math.sin(a), u[2] * Math.cos(a) + v[2] * Math.sin(a)]
        const nn = [ring[0] * Math.cos(b) + n[0] * Math.sin(b), ring[1] * Math.cos(b) + n[1] * Math.sin(b), ring[2] * Math.cos(b) + n[2] * Math.sin(b)]
        return [[c[0] + ring[0] * R + nn[0] * tube, c[1] + ring[1] * R + nn[1] * tube, c[2] + ring[2] * R + nn[2] * tube], nn]
      }
      for (let i = 0; i < s; i++) for (let j = 0; j < t; j++) {
        const [a, na] = P(i, j), [b, nb] = P(i + 1, j), [cc, nc] = P(i + 1, j + 1), [d, nd] = P(i, j + 1)
        triN(a, b, cc, na, nb, nc); triN(a, cc, d, na, nc, nd)
      }
    },
    lathe(prof, s) { revolve([0, 0, 0], [0, 1, 0], prof, s) },
    extrude(pts, depth = 0.1, bevel, holes) {
      const z0 = -depth / 2, z1 = depth / 2, area = (r) => { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1] } return a }
      const out = area(pts) < 0 ? [...pts].reverse() : pts.slice(), inn = (Array.isArray(holes) ? holes : []).filter((h) => h?.length > 2).map((h) => (area(h) > 0 ? [...h].reverse() : h.slice()))
      const b = Math.max(0, Math.min(typeof bevel === 'number' ? bevel : bevel?.size ?? 0, depth / 2))
      // a ring drawn in by b along its corners' halves
      const inset = (r, by) => (by > 0 ? r.map((p, i) => { const a = r[(i + r.length - 1) % r.length], c = r[(i + 1) % r.length], u = norm([p[0] - a[0], p[1] - a[1], 0]), v = norm([c[0] - p[0], c[1] - p[1], 0]), n = [-(u[1] + v[1]), u[0] + v[0]], l = Math.hypot(n[0], n[1]) || 1, k = Math.min(3, 1 / Math.max(0.2, (n[0] * -u[1] + n[1] * u[0]) / l)); return [p[0] + (n[0] / l) * by * k, p[1] + (n[1] / l) * by * k] }) : r)
      const face = [out, ...inn].map((r) => inset(r, b))
      // holes are cut in by a seam from each to the outline
      let ring = face[0]
      for (const h of face.slice(1).sort((p, q) => Math.max(...q.map((v) => v[0])) - Math.max(...p.map((v) => v[0])))) { let best = Infinity, bi = 0, bj = 0; for (let i = 0; i < ring.length; i++) for (let j = 0; j < h.length; j++) { const d = (ring[i][0] - h[j][0]) ** 2 + (ring[i][1] - h[j][1]) ** 2; if (d < best) { best = d; bi = i; bj = j } } ring = [...ring.slice(0, bi + 1), ...h.slice(bj), ...h.slice(0, bj + 1), ...ring.slice(bi)] }
      for (const [a, c, d] of triangulate(ring)) { const p = (i, z) => [ring[i][0], ring[i][1], z]; tri(p(a, z1), p(c, z1), p(d, z1)); tri(p(a, z0), p(d, z0), p(c, z0)) }
      ;[out, ...inn].forEach((r, n) => {
        const f = face[n]
        for (let i = 0; i < r.length; i++) {
          const j = (i + 1) % r.length, a = r[i], c = r[j]
          quad([a[0], a[1], z0 + b], [c[0], c[1], z0 + b], [c[0], c[1], z1 - b], [a[0], a[1], z1 - b])
          if (b > 0) { quad([a[0], a[1], z1 - b], [c[0], c[1], z1 - b], [f[j][0], f[j][1], z1], [f[i][0], f[i][1], z1]); quad([f[i][0], f[i][1], z0], [f[j][0], f[j][1], z0], [c[0], c[1], z0 + b], [a[0], a[1], z0 + b]) }
        }
      })
    },
    tube(path, r = 0.05, s, closed) {
      s = seg(s ?? 12)
      for (let i = 0; i + 1 < path.length; i++) {
        const a = path[i], b = path[i + 1]; const rr = typeof r === 'number' ? r : 0.05
        revolve(a, sub(b, a), [[rr, 0], [rr, Math.hypot(...sub(b, a))]], s)
      }
    },
    parametric(f, sl = 16, sk = 16) {
      for (let i = 0; i < sl; i++) for (let j = 0; j < sk; j++) {
        const a = f(i / sl, j / sk), b = f((i + 1) / sl, j / sk), c = f((i + 1) / sl, (j + 1) / sk), d = f(i / sl, (j + 1) / sk)
        quad(a, b, c, d)
      }
    },
    hull(points) { for (const [a, b, c] of hullOf(points)) tri(a, b, c) },
  }
  return g
}

// The skin round points: one tetrahedron grown out by the farthest point it does not hold, the faces that point
// sees replaced by ones to it. Triangles, facing out.
export function hullOf(points) {
  const P = []
  for (const p of points) if (p && isFinite(p[0] + p[1] + p[2]) && !P.some((q) => Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) + Math.abs(q[2] - p[2]) < 1e-7)) P.push([p[0], p[1], p[2]])
  if (P.length < 3) return []
  let far = (f) => { let b = 0, v = -1; P.forEach((p, i) => { const d = f(p); if (d > v) { v = d; b = i } }); return [b, v] }
  const len = (v) => Math.hypot(v[0], v[1], v[2])
  const a = far((p) => -p[0])[0], [b] = far((p) => len(sub(p, P[a]))), d = norm(sub(P[b], P[a])), [c, wide] = far((p) => len(cross(sub(p, P[a]), d)))
  if (wide < 1e-7) return []
  const n = norm(cross(sub(P[b], P[a]), sub(P[c], P[a]))), away = (p) => (p[0] - P[a][0]) * n[0] + (p[1] - P[a][1]) * n[1] + (p[2] - P[a][2]) * n[2], [e, deep] = far((p) => Math.abs(away(p)))
  if (deep < 1e-6) { // all in one plane: its outline, both ways
    const u = norm(sub(P[b], P[a])), v = cross(n, u), Q = P.map((p) => { const s = sub(p, P[a]); return [s[0] * u[0] + s[1] * u[1] + s[2] * u[2], s[0] * v[0] + s[1] * v[1] + s[2] * v[2], p] }).sort((x, y) => x[0] - y[0] || x[1] - y[1]), half = (L) => { const o = []; for (const q of L) { while (o.length > 1 && (o[o.length - 1][0] - o[o.length - 2][0]) * (q[1] - o[o.length - 2][1]) - (o[o.length - 1][1] - o[o.length - 2][1]) * (q[0] - o[o.length - 2][0]) <= 0) o.pop(); o.push(q) } o.pop(); return o }
    const R = [...half(Q), ...half([...Q].reverse())], T = []
    for (let i = 1; i + 1 < R.length; i++) T.push([R[0][2], R[i][2], R[i + 1][2]], [R[0][2], R[i + 1][2], R[i][2]])
    return T
  }
  const mid = [0, 1, 2].map((i) => (P[a][i] + P[b][i] + P[c][i] + P[e][i]) / 4)
  const face = (i, j, k) => { let m = norm(cross(sub(P[j], P[i]), sub(P[k], P[i]))), o = m[0] * P[i][0] + m[1] * P[i][1] + m[2] * P[i][2]; if (m[0] * mid[0] + m[1] * mid[1] + m[2] * mid[2] > o) return face(i, k, j); return { i, j, k, m, o } }
  let F = [face(a, b, c), face(a, b, e), face(a, c, e), face(b, c, e)]
  P.forEach((p, x) => {
    if (x === a || x === b || x === c || x === e) return
    const seen = F.filter((f) => f.m[0] * p[0] + f.m[1] * p[1] + f.m[2] * p[2] > f.o + 1e-7)
    if (!seen.length) return
    const edges = new Map()
    for (const f of seen) for (const [i, j] of [[f.i, f.j], [f.j, f.k], [f.k, f.i]]) { const back = j + ',' + i; if (edges.has(back)) edges.delete(back); else edges.set(i + ',' + j, [i, j]) }
    F = F.filter((f) => !seen.includes(f))
    for (const [i, j] of edges.values()) { const m = cross(sub(P[j], P[i]), sub(p, P[i])); if (len(m) > 1e-14) F.push(face(i, j, x)) }
  })
  return F.map((f) => [P[f.i], P[f.j], P[f.k]])
}

// Build one mesh from a property file's mesh(m, lod, thing). Returns Float32Array or null.
export function buildMesh(fn, thing, lod = 0) {
  const out = new Floats()
  // raw m.vertex corners, made into triangles with flat normals: their places, and their own attribute values
  // beside them, each in one flat buffer of 32 bit floats (a person is half a million corners: a list each is too much
  // for a phone; a whole number past 16 million loses its last bits)
  let pos = new Float32Array(3 * 4096), vals = null, width = -1, rawN = 0
  const m = {
    vertex: (x, y, z, ...rest) => {
      if (width < 0) { width = rest.length; vals = vals && vals.length >= width ? vals : new Float32Array(Math.max(1, width) * 4096) }
      if ((rawN + 1) * 3 > pos.length) { const b = new Float32Array(pos.length * 2); b.set(pos); pos = b }
      if ((rawN + 1) * width > vals.length) { const b = new Float32Array(vals.length * 2); b.set(vals); vals = b }
      pos[rawN * 3] = x; pos[rawN * 3 + 1] = y; pos[rawN * 3 + 2] = z
      for (let i = 0, o = rawN * width; i < width; i++) vals[o + i] = Number(rest[i] ?? 0) || 0
      rawN++
    },
    instance(mesh, x = 0, y = 0, z = 0, turn = 0, size = 1) {
      const path = typeof mesh === 'string' ? mesh : typeof mesh?.model === 'string' ? mesh.model : ''
      let sub
      if (path) { const f = new Floats(); modelCorners(path, (v) => f.push20(v)); sub = f.n ? f.array : null }
      else { const fn = typeof mesh === 'function' ? mesh : mesh?.mesh; if (typeof fn !== 'function') return; sub = buildMesh(fn, thing, lod)?.std }
      if (!sub) return
      const S = Array.isArray(size) ? size : [size, size, size]
      const M = mul([1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z], mul(Array.isArray(turn) ? rotYXZ(turn[0] || 0, turn[1] || 0, turn[2] || 0) : rotYXZ(0, turn || 0, 0), [S[0], 0, 0, 0, 0, S[1], 0, 0, 0, 0, S[2], 0]))
      for (let i = 0; i < sub.length; i += STRIDE) {
        const v = sub.slice(i, i + STRIDE)
        const p = apply(M, [v[0], v[1], v[2]]), n = applyN(M, [v[3], v[4], v[5]])
        v[0] = p[0]; v[1] = p[1]; v[2] = p[2]; v[3] = n[0]; v[4] = n[1]; v[5] = n[2]
        out.push20(v)
      }
    },
  }
  m.corners = () => rawN
  m.redo = () => { rawN = 0; width = -1 }
  m.builder = createBuilder(out)
  fn(m, lod, thing)
  // raw corners: flat normals, the thing's color; their own values kept beside them (extra.at(v): the values
  // of corner v, or null for one the builder made)
  let extra = null
  if (rawN) {
    const from = out.vertices, tris = Math.floor(rawN / 3), look = [1, 1, 1, 1, 0, 0, 0, 0, 0.8, 0, 1, 0, 0, 0]
    const all = new Float32Array(out.n + tris * 3 * STRIDE); all.set(out.array); out.a = all
    for (let t = 0, i = 0, o = out.n; t < tris; t++, i += 9) {
      const ax = pos[i], ay = pos[i + 1], az = pos[i + 2], ux = pos[i + 3] - ax, uy = pos[i + 4] - ay, uz = pos[i + 5] - az, vx = pos[i + 6] - ax, vy = pos[i + 7] - ay, vz = pos[i + 8] - az
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1
      for (let c = 0; c < 9; c += 3, o += STRIDE) { all[o] = pos[i + c]; all[o + 1] = pos[i + c + 1]; all[o + 2] = pos[i + c + 2]; all[o + 3] = nx / l; all[o + 4] = ny / l; all[o + 5] = nz / l; for (let q = 0; q < 14; q++) all[o + 6 + q] = look[q] }
    }
    out.n = all.length
    const kept = vals.subarray(0, tris * 3 * width)
    extra = { from, width, vals: kept, at(v) { return v < from ? null : kept.subarray((v - from) * width, (v - from + 1) * width) } }
  }
  pos = vals = null
  // (a game may keep what it was handed, m and its builder: they keep no buffer of this mesh then)
  const std = out.n ? out.array.slice() : null
  out.a = new Float32Array(0); out.n = 0
  return std ? { std, extra, who: m.who } : null
}
