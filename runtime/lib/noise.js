// lib/noise: smooth 2D value noise, -1..1.
function h(x, y) { let n = Math.imul(x, 374761393) + Math.imul(y, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967295 }
const s = (t) => t * t * (3 - 2 * t)
export function noise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = s(x - xi), fy = s(y - yi)
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1)
  return (a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy) * 2 - 1
}
// and in three
function h3(x, y, z) { let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1440662683); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967295 }
export function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), fx = s(x - xi), fy = s(y - yi), fz = s(z - zi), m = (a, b, t) => a + (b - a) * t
  const side = (k) => m(m(h3(xi, yi, k), h3(xi + 1, yi, k), fx), m(h3(xi, yi + 1, k), h3(xi + 1, yi + 1, k), fx), fy)
  return m(side(zi), side(zi + 1), fz) * 2 - 1
}
