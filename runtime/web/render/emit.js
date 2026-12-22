// fx/emit: fire, smoke, mist, dust and glow that things give off, the porter's own. Every puff's place is worked out
// from its emitter's age alone, so nothing is kept from one picture to the next. The nearest 24 are drawn.
import { having, time, worldPosition } from '../../things.js'
const KINDS = ['fire', 'smoke', 'mist', 'dust', 'glow'], EMITTERS = 24, ROWS = 48, ROW = 20, PUFFS = 26
export const EMIT = '\u0000emit'
export const emitRows = new Float32Array(ROWS * ROW)
const born = new WeakMap()

// writes the rows for this picture and answers how many puffs that is
export function fillEmit(space, eye, tintOf) {
  const near = []
  for (const t of having('fx/emit')) {
    const e = t['fx/emit'], a = t.at
    if (!e || typeof e !== 'object' || !a) continue
    let p
    try { p = typeof a[0] === 'object' ? Array.from(worldPosition(t)).slice(0, 4) : [a[0], a[1], a[2], a[3]] } catch { p = null }
    if (!p) continue
    if (p[0] !== space || !isFinite(p[1] + p[2] + p[3])) continue
    const d = Math.hypot(p[1] - eye[0], p[2] - eye[1], p[3] - eye[2])
    if (d < 260) near.push([d, t, e, p])
  }
  if (!near.length) return 0
  near.sort((x, y) => x[0] - y[0])
  let n = 0
  for (const [, t, e, p] of near.slice(0, EMITTERS)) {
    const raw = t.__raw || t
    let b = born.get(raw)
    if (!b) born.set(raw, (b = { at: time.now, seed: Math.random() * 1000 }))
    const z = t.size, c = tintOf(t)
    for (let k = 0; k < KINDS.length && n < ROWS; k++) {
      const power = Number(e[KINDS[k]]) || 0
      if (power <= 0) continue
      emitRows.set([p[1], p[2], p[3], k, z?.[0] ?? 1, z?.[1] ?? 1, z?.[2] ?? 1, power, e.push?.[0] || 0, e.push?.[1] || 0, e.push?.[2] || 0, Number(e.out) || 0, c[0], c[1], c[2], b.seed + k * 7, time.now - b.at, Number(e.lasts) > 0 ? Number(e.lasts) : 1e6, 0, 0], n * ROW)
      n++
    }
  }
  return { rows: n, puffs: n * PUFFS }
}

export const emitPart = {
  vertexCount: 6, puffs: PUFFS, buffers: { emitRows_: emitRows },
  pipeline: { depthWriteEnabled: false, blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' } } },
  shader: `
struct EmitRow_ { at: vec4f, size: vec4f, push: vec4f, color: vec4f, when: vec4f }
var<storage, read> emitRows_: array<EmitRow_>;
struct VertexOutput { at: vec3f, puff: vec2f, tone: vec4f, how: vec4f }
fn vertex(v: VertexInput, k: Thing, n: u32) -> VertexOutput {
  var o: VertexOutput;
  let e = emitRows_[n / ${PUFFS}u]; let i = n % ${PUFFS}u; let kind = u32(e.at.w + .5); let power = e.size.w;
  var lives = array<f32, 5>(.75, 3.4, 6., 1.7, 1.6); let life = lives[kind];
  let share = (f32(i) + .5) / ${PUFFS}.; let span = e.when.y; let age = e.when.x;
  // a short burst sets all its puffs off while it lasts; one that goes on sets each off again as it ends
  var birth = share * span; var turn = 0.;
  if (span >= life) { turn = floor(age / life - share); birth = (turn + share) * life; }
  let own = age - birth; let f = own / life;
  let r = hash(i + u32(max(turn, 0.)) * 61u, u32(e.color.w * 64.)); let q = hash(i * 7u + 3u, u32(e.color.w * 64.) + u32(max(turn, 0.)));
  if (own < 0. || f >= 1. || birth > span || birth < 0.) { o.at = camera.at - camera.forward * 10.; return o; }
  let slow = (1. - exp(-own * 1.6)) / 1.6;
  let ang = q.x * 6.2832; let up = q.y * 2. - 1.; let aside = sqrt(max(1. - up * up, 0.));
  let way = vec3f(cos(ang) * aside, up * .6 + .2, sin(ang) * aside) * (.5 + .5 * q.z);
  var rises = array<f32, 5>(1.5, .9, .05, .12, .1); let big = clamp(sqrt(power), .35, 2.2);
  var p = e.at.xyz + (r.xyz - .5) * e.size.xyz * .7 + e.push.xyz * slow + way * e.push.w * slow + vec3f(0., rises[kind] * own * (.7 + .6 * r.w), 0.);
  p += vec3f(sin(own * 1.7 + r.x * 20.), 0., cos(own * 1.3 + r.y * 20.)) * .12 * own;
  if (kind == 3u) { p.y -= .35 * own * own; }
  let wide = clamp((e.size.x + e.size.z) * .5, .3, 6.);
  var starts = array<f32, 5>(.34, .3, .9, .22, .5); var ends = array<f32, 5>(.1, 1.25, 1.9, .95, .6);
  let size = mix(starts[kind], ends[kind], sqrt(f)) * big * (.7 + .6 * q.w) * sqrt(wide);
  let turnBy = r.w * 6.2832 + own * (q.x - .5); let c = cos(turnBy); let s = sin(turnBy);
  let z = quad(v.vertexIndex) * 2. - 1.; let t = vec2f(z.x * c - z.y * s, z.x * s + z.y * c);
  o.at = p + (camera.right * t.x + camera.up * t.y) * size; o.puff = z;
  let fade = smoothstep(0., .12, f) * (1. - smoothstep(.45, 1., f));
  // close to the eye a puff thins, so none cuts across the glass
  let close = smoothstep(.3, 1.6, distance(p, camera.at));
  let day = ambient(p, vec3f(0., 1., 0.)) + camera.sunColor.rgb * .16;
  var tone = vec3f(0.); var thick = 0.; var light = 0.;
  if (kind == 0u) { tone = mix(vec3f(5.5, 2.6, .7), vec3f(2.2, .35, .04), f); thick = .5; light = 1.; }
  if (kind == 1u) { tone = mix(vec3f(.16), vec3f(.32), f) * day; thick = .34; }
  if (kind == 2u) { tone = vec3f(.75, .8, .85) * day; thick = .1; }
  if (kind == 3u) { tone = vec3f(.5, .43, .34) * day; thick = .3; }
  if (kind == 4u) { tone = e.color.rgb * 1.6; thick = .22; light = 1.; }
  o.tone = vec4f(tone, light); o.how = vec4f(clamp(thick * min(power, 2.5), 0., .8) * fade * close, r.x * 40., f, 0.);
  return o;
}
fn puffNoise_(p: vec2f) -> f32 {
  let i = floor(p); let f = p - i; let u = f * f * (3. - 2. * f);
  let a = hash(u32(i32(i.x) + 4096), u32(i32(i.y) + 4096)).x; let b = hash(u32(i32(i.x) + 4097), u32(i32(i.y) + 4096)).x;
  let c = hash(u32(i32(i.x) + 4096), u32(i32(i.y) + 4097)).x; let d = hash(u32(i32(i.x) + 4097), u32(i32(i.y) + 4097)).x;
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
fn fragment(c: VertexOutput) -> vec4f {
  let r = length(c.puff); if (r >= 1. || c.how.x <= 0.) { discard; }
  let n = puffNoise_(c.puff * 2.2 + c.how.y) * .65 + puffNoise_(c.puff * 5. - c.how.y) * .35;
  let a = c.how.x * smoothstep(1., .15, r + (n - .5) * .7);
  return vec4f(c.tone.rgb * a, a * mix(1., .25, c.tone.w));
}`,
}
