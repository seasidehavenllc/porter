// no schema: drawn once, in meters
export function mesh(m) { for (const [x, z] of [[-6, -6], [6, -6], [6, 6], [-6, -6], [6, 6], [-6, 6]]) m.vertex(x, 0, z); m.instance('cdn/model-tower.glb', 3.6, 0, -1, 0.6, 1.5) }
export const shader = `fn fragment(c: VertexOutput) -> Lit { let g = step(.5, fract(floor(c.at.x) * .5 + floor(c.at.z) * .5 + .25)); return Lit(mix(vec3f(.3, .34, .3), vec3f(.4, .45, .4), g), c.at, c.normal, 1., 0., vec3f()); }`
