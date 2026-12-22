// two parts of one thing, the second with its corners named by a buffer
export const schema = {}
export function mesh(m) { m.instance((q) => q.box?.(), 0, 0, 0, 0, 1); for (const [x, y] of [[-0.1, -0.5], [0.1, -0.5], [0.1, 0.5], [-0.1, -0.5], [0.1, 0.5], [-0.1, 0.5]]) m.vertex(x, y, 0) }
export const shader = `fn fragment(c: VertexOutput) -> Lit { return Lit(vec3f(.5, .3, .1), c.at, c.normal, 1., 0., vec3f()); }`
export const buffers = { flagCorners: new Uint32Array([0, 1, 2, 2, 1, 3]) }
export const flag_vertexCount = 6
export const flag_indexBuffer = 'flagCorners'
export const flag_shader = `var<storage, read> flagCorners: array<u32>;
fn vertex(v: VertexInput, k: Thing) -> VertexOutput { var o: VertexOutput; let i = v.vertexIndex; o.at = toWorld(vec3f(.1 + f32(i & 1u) * .8, .1 + f32(i >> 1u) * .4, 0.), k); return o; }
fn fragment(c: VertexOutput) -> vec4f { return vec4f(1., .1, .1, 1.); }`
