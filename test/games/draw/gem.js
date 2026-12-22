import { build, material } from 'lib/mesh'
export { attributes } from 'lib/mesh'
export const schema = {}
export const shader = material()
export function mesh(m) { build(m, (g) => { const p = []; for (let i = 0; i < 7; i++) { const a = i * 0.9; p.push([Math.cos(a) * 0.4, 0.1, Math.sin(a) * 0.4], [Math.cos(a) * 0.25, 0.3, Math.sin(a) * 0.25]) } p.push([0, -0.5, 0]); g.hull(p) }) }
