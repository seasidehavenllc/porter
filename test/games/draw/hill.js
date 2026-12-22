// no schema and a cube asked for: terrain, cube by cube round the camera
export const chunkSize = 16
const high = (x, z) => (z > -10 ? -2 : 3 * Math.sin(x * 0.12) + 3)
export function mesh(m, lod, chunk) {
  if (chunk.y !== 0) return
  const step = chunk.size / 8
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { const c = (a, b) => { const x = a * step, z = b * step; m.vertex(x, high(chunk.x + x, chunk.z + z), z) }; c(i, j); c(i + 1, j); c(i + 1, j + 1); c(i, j); c(i + 1, j + 1); c(i, j + 1) }
}
export const shader = `fn fragment(c: VertexOutput) -> Lit { return Lit(vec3f(.25, .45, .2), c.at, c.normal, 1., 0., vec3f()); }`
