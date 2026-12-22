// lib/curve, the porter's own: a smooth line through points. curve(points, closed), point(c, meters), nearest(c, x, y, z)
const P = (p) => (p.length > 3 ? [p[1], p[2], p[3]] : [p[0], p[1] ?? 0, p[2] ?? 0])
export function curve(points, closed = false) {
  const pts = points.map(P), c = { points: pts, closed, set(i, x, y, z) { pts[i] = [x, y, z]; lay() } }
  function at(i, t) {
    const n = pts.length, g = (k) => (closed ? pts[((k % n) + n) % n] : pts[Math.max(0, Math.min(n - 1, k))]), a = g(i - 1), b = g(i), d = g(i + 1), e = g(i + 2)
    return [0, 1, 2].map((k) => 0.5 * (2 * b[k] + (d[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * d[k] - e[k]) * t * t + (3 * b[k] - a[k] - 3 * d[k] + e[k]) * t * t * t))
  }
  function lay() {
    const seg = closed ? pts.length : pts.length - 1, R = []
    let s = 0
    const add = (p) => { const q = R[R.length - 1]; if (q) s += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); R.push([...p, s]) }
    for (let i = 0; i < seg; i++) for (let k = 0; k < 16; k++) add(at(i, k / 16))
    add(seg > 0 ? at(seg - 1, 1) : pts[0] || [0, 0, 0])
    c.rows = R; c.length = s
  }
  lay()
  return c
}
const say = (c, i, u, extra) => { const a = c.rows[i], b = c.rows[Math.min(i + 1, c.rows.length - 1)], t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...t) || 1; return { x: a[0] + t[0] * u, y: a[1] + t[1] * u, z: a[2] + t[2] * u, distance: a[3] + (b[3] - a[3]) * u, tangent: t.map((v) => v / l), ...extra } }
export function point(c, d) {
  if (c.closed && c.length > 0) d = ((d % c.length) + c.length) % c.length
  d = Math.max(0, Math.min(c.length, d))
  let lo = 0, hi = c.rows.length - 1
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c.rows[m][3] <= d) lo = m; else hi = m }
  const a = c.rows[lo], b = c.rows[hi]
  return say(c, lo, b[3] > a[3] ? (d - a[3]) / (b[3] - a[3]) : 0)
}
export function nearest(c, x, y, z) {
  let best = Infinity, bi = 0, bu = 0
  for (let i = 0; i + 1 < c.rows.length; i++) {
    const a = c.rows[i], b = c.rows[i + 1], v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = v[0] * v[0] + v[1] * v[1] + v[2] * v[2] || 1e-9
    const u = Math.max(0, Math.min(1, ((x - a[0]) * v[0] + (y - a[1]) * v[1] + (z - a[2]) * v[2]) / l)), d = Math.hypot(a[0] + v[0] * u - x, a[1] + v[1] * u - y, a[2] + v[2] * u - z)
    if (d < best) { best = d; bi = i; bu = u }
  }
  return say(c, bi, bu, { far: best })
}
