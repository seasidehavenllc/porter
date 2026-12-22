// lib/avatar/voxel, the porter's own, as a game builds its art on it: corners laid as lib/avatar/corner says,
// carried by the body's bones, with a finish of their stuff. A game that changes this shader's text looks for
// lines that are not here, and so gets it whole. The people themselves are the renderer's to make (figure.js).
import { doll, toned } from './doll.js'
export { attributes } from './corner.js'
export { roll, nobody } from './dice.js'
export const CUBE = 0.05
export const schema = {}
export const listed = []
export const stands = true
export const stead = true
export const moves = () => ({})
export const body = () => ({ head: 1.7, legs: 0.85, arms: 0.95, torso: 0.95, wide: 1.08, bulk: 1.3, hands: 1.2, feet: 1.3, neck: 0.7 })
export function form(who, make) { for (const G of doll(who, make, CUBE)) make.cubes(toned(G)) }
export function mesh() {}

export const shader = `
struct VertexOutput {
  at: vec3f, normal: vec3f, rest: vec3f, tone: vec3f, tone2: vec3f, matter: f32, shade: f32, uv: vec2f
}
fn vertex(v: VertexInput, k: Thing) -> VertexOutput {
  var o: VertexOutput;
  let carried = motionSkin(v.at, v.normal.xyz, v.bones, v.weights, k);
  o.at = toWorld(carried.at, k);
  o.normal = rotate(carried.normal, k);
  o.rest = vec3f(v.at.x, v.at.y + .5, v.at.z);
  o.tone = v.tone.rgb; o.tone2 = v.tone2.rgb; o.matter = v.tone.a * 255.; o.shade = 1. - v.normal.w; o.uv = v.uv;
  return o;
}
fn fragment(c: VertexOutput) -> Painted_ {
  let stuff = u32(c.matter + .5);
  var rough = .82; var metal = 0.;
  if (stuff == 0u) { rough = .62; }
  if (stuff == 1u) { rough = .55; }
  if (stuff == 5u || stuff == 6u || stuff == 7u) { rough = .45; }
  if (stuff == 8u) { rough = .32; metal = .9; }
  if (stuff == 9u || stuff == 18u) { rough = .12; }
  return Painted_(srgbIn_(c.tone), c.at, faceView_(c.normal, c.at), rough, metal, vec3f(), 1., true);
}`
