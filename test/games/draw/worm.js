import { rig, motion, play } from 'lib/motion'
export const schema = {}
const bones = {}; for (let i = 0; i < 6; i++) bones['b' + i] = { ...(i ? { parent: 'b' + (i - 1) } : {}), at: [-0.5 + i / 6, 0, 0] }
const R = rig('worm', bones), wave = motion(R, 'wave', 2, (p, t) => { for (let i = 0; i < 6; i++) p.turn('b' + i, 0, 0, 0.5 * Math.sin(t * 3.14 + i)) }, { loop: true })
export const attributes = { normal: 'float32x3', bone: 'uint8x4' }
export function mesh(m) {
  for (let i = 0; i < 6; i++) for (let s = 0; s < 8; s++) { const a = s / 8 * 6.283, b = (s + 1) / 8 * 6.283, x0 = -0.5 + i / 6, x1 = x0 + 0.16, c = (x, q) => m.vertex(x, Math.cos(q) * 0.5, Math.sin(q) * 0.5, 0, Math.cos(q), Math.sin(q), i, 0, 0, 0); c(x0, a); c(x1, a); c(x1, b); c(x0, a); c(x1, b); c(x0, b) }
}
export const shader = `struct VertexOutput { at: vec3f, normal: vec3f }
fn vertex(v: VertexInput, k: Thing) -> VertexOutput { return VertexOutput(toWorld(boned(v.at, v.bone.x, k), k), rotate(bonedNormal(v.normal, v.bone.x, k), k)); }
fn fragment(c: VertexOutput) -> Lit { return Lit(vec3f(.9, .35, .5), c.at, c.normal, 1., 0., vec3f()); }`
export function step(t) { if (!t.waves) { t.waves = true; play(t, wave) } }
