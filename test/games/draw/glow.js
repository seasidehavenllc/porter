export const schema = { n: 'f32' }
const DATA = new Float32Array(256)
export const buffers = { heights: DATA }
export const textures = { plasma: { format: 'rgba8unorm', size: [64, 64] } }
export const passes = [{ label: 'rise', shader: 'rise', count: 'heights' }, { label: 'paint', shader: 'paintIt', target: 'plasma' }]
export const mesh = (m) => { const q = (a, b, c) => { for (const p of [a, b, c]) m.vertex(...p, 0, 0, 1, 1, 1, 1, 1, 0, 0, 0, 0, .5, 0, 0, 0, 0, 0) }; q([-.5, -.5, .5], [.5, -.5, .5], [.5, .5, .5]); q([-.5, -.5, .5], [.5, .5, .5], [-.5, .5, .5]) }
export const shader = `var<storage, read_write> heights: array<f32>;
var plasma: texture_2d<f32>;
fn rise(i: u32) { heights[i] = .5 + .5 * sin(f32(i) * .1); }
fn paintIt(p: Pixel) -> vec4f { return vec4f(p.uv.x, p.uv.y, step(.5, fract(p.px.x / 16.)), 1.); }
fn fragment(c: VertexOutput) -> vec4f {
  let u = fract(c.at.x * .8); let v = fract(c.at.y); if (v < heights[u32(u * 255.)] * .4) { return vec4f(1., .3, 0., 1.); }
  return vec4f(plasma(vec2f(u, v)).rgb, 1.); }`
export function step(t) { if (!t.said) { t.said = true; setTimeout(() => gpu.readBuffer(DATA).then((a) => { globalThis.__read = [a[0], a[16], a.length] }), 4000) } }
