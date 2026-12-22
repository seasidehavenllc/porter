// lib/water, the porter's own: a thing's box is water, drawn by its top, and asked how high it stands.
import { having, time } from '../things.js'
const starts = { waves: [0.1, 0], clear: 3, rain: 0, speed: 1 }
const inside = (t, x, z) => { const a = t.at, s = t.size || [1, 1, 1], y = t.rotation?.[1] || 0, c = Math.cos(y), n = Math.sin(y), dx = x - a[1], dz = z - a[3]; return Math.abs(dx * c - dz * n) <= s[0] / 2 && Math.abs(dx * n + dz * c) <= s[2] / 2 }
const wave = (t, x, z) => { const w = t['water/body'], h = w?.waves?.[0] ?? 0.1, yaw = w?.waves?.[1] || 0, d = -Math.sin(yaw) * x - Math.cos(yaw) * z, now = (time.now % 3600) * (w?.speed ?? 1); return h * 0.5 * (Math.sin(d * 0.9 - now * 1.6) * 0.6 + Math.sin(x * 0.7 + z * 0.45 + now * 1.1) * 0.4) }
const top = (t) => t.at[2] + (t.size?.[1] ?? 1) / 2
// how high the water over a place stands, or -Infinity; y: the one it is in, or the highest
export function level(space, x, z, y) {
  let best = -Infinity
  for (const t of having('water/body')) { const a = t.at; if (!a || a[0] !== space || !inside(t, x, z)) continue; const up = top(t); if (y !== undefined && y < up - (t.size?.[1] ?? 1)) continue; const h = up + wave(t, x, z); if (h > best) best = h }
  return best
}
// meters under it, 0 in the air
export function submerged(space, x, y, z) { const h = level(space, x, z, y); return h > y ? h - y : 0 }
// which way it runs: a tilted water, down its slope
export function current(space, x, z, out = { x: 0, y: 0, z: 0 }, y) {
  out.x = out.y = out.z = 0
  for (const t of having('water/body')) { if (!t.at || t.at[0] !== space || !inside(t, x, z)) continue; const r = t.rotation || [0, 0, 0], k = (t['water/body']?.speed ?? 1) * 3, s = Math.sin(r[0]) * k, e = -Math.sin(r[2]) * k; out.x = Math.sin(r[1]) * s + Math.cos(r[1]) * e; out.z = Math.cos(r[1]) * s - Math.sin(r[1]) * e }
  return out
}
const N = 32
export const properties = {
  'water/body': {
    schema: { waves: 'vec2f', clear: 'f32', rain: 'f32', speed: 'f32', look: 'vec4f' }, starts, pointerEvents: 'none', bounds: undefined,
    attributes: { normal: 'float32x3' },
    pipeline: { depthWriteEnabled: false, blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' } } },
    mesh(m) { for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) m.vertex((i + a) / N - 0.5, 0.5, (j + b) / N - 0.5, 0, 1, 0) },
    shader: `
fn waterRise_(p: vec2f, k: Thing) -> f32 {
  let h = water_body_waves_x(k); let yaw = water_body_waves_y(k); let t = camera.time * water_body_speed(k);
  return h * .5 * (sin(dot(p, -vec2f(sin(yaw), cos(yaw))) * .9 - t * 1.6) * .6 + sin(p.x * .7 + p.y * .45 + t * 1.1) * .4);
}
struct VertexOutput { at: vec3f, body: f32 }
fn vertex(v: VertexInput, k: Thing) -> VertexOutput { var o: VertexOutput; o.at = toWorld(v.at, k); o.at.y += waterRise_(o.at.xz, k); o.body = size_y(k); return o; }
fn fragment(c: VertexOutput) -> vec4f {
  let k = c.thing; let p = c.at.xz; let t = camera.time * water_body_speed(k); let e = .12;
  let r = vec2f(waterRise_(p + vec2f(e, 0.), k) - waterRise_(p - vec2f(e, 0.), k), waterRise_(p + vec2f(0., e), k) - waterRise_(p - vec2f(0., e), k)) / (2. * e);
  let small = vec2f(sin(p.x * 3.1 + t * 1.9) + sin(p.y * 4.3 - t * 2.3 + p.x), cos(p.y * 3.4 - t * 1.7) + sin(p.x * 4.7 + p.y * 1.3 + t * 2.1)) * .035 / (1. + distance(c.at, camera.at) * .05);
  let n = normalize(vec3f(-r.x - small.x, 1., -r.y - small.y)); let eye = normalize(camera.at - c.at);
  let edge = .02 + .98 * pow(1. - saturate(dot(n, eye)), 5.); let back = reflect(-eye, n);
  let sun = pow(saturate(dot(back, normalize(camera.sun.xyz))), 260.) * camera.sunColor.rgb;
  let own = vec3f(.02, .11, .13) * (ambient(c.at, vec3f(0., 1., 0.)) + camera.sunColor.rgb * .25);
  let deep = 1. - exp(-c.body / max(water_body_clear(k), .05) / max(eye.y, .15));
  return vec4f(mix(own, ambient(c.at, vec3f(back.x, abs(back.y), back.z)) * 1.2, edge) + sun, clamp(max(deep, edge), .25, .97));
}`,
  },
  'water/simulation': { schema: {}, starts: {} }, 'water/hull': { schema: {}, starts: {} }, 'water/wake': { schema: {}, starts: {} }, 'water/fall': { schema: {}, starts: {} },
}
