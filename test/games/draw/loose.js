export const schema = { mode: 'f32', floor: 'f32' }
export const mesh = (m) => { const q = (a, b, c) => { for (const p of [a, b, c]) m.vertex(...p, 0, 0, 1, 1, 1, 1, 1, 0, 0, 0, 0, .5, 0, 0, 0, 0, 0) }; q([-.5, -.5, .5], [.5, -.5, .5], [.5, .5, .5]); q([-.5, -.5, .5], [.5, .5, .5], [-.5, .5, .5]) }
export const shader = `fn vertex(v: VertexInput, k: Thing) -> VertexOutput { var c: VertexOutput; c.at = toWorld(v.at, k); c.tone = vec2f(v.at.x, 1.); return c; }
fn fragment(c: VertexOutput) -> vec4f {
  let n = u32(c.at.x * 40.); let g = f32(n >> 2u & 3u) / 3.;
  if (loose_mode(c) != 2u && g > 2. || g < -1.) { return lit(Lit(vec3f(1., 0., 0.), c.at, c.normal)); }
  let loop = floor(c.at.xy * 2.); if (nobodySays && worn == 2) { discard; } let q = lampsAtAll(c.at, c.normal, 2u) + glint(c.normal, c.normal, .5) * 0. + lampsAt(c.at, c.normal, c.normal, .5).x * 0.;
  let who = 0.; let kept = mix(nobodysColour(vec3f(.5), c.at), vec3f(.5), 0.); if (kept.x < .4) { discard; } let there = vec3f(at_x(who), at_y(who), at_z(who)); let s = blend(surfaceTiled(0u, c, c.at, 1.5), surfaceTiled(0u, c, c.at, 1.), .5, .2); if (c.tone.x > 9. || s.normal.x > 2. || there.x > 1e9) { discard; }
  return lit(Lit(vec3f(g * (loop.x - loop.x + 1.) + q, 1., noise2(c.at.x * 3., avatarAt(c.at, c.thing, c.at, 0.).y * 3.) * .5 + .5), c.at, c.normal));
}`
