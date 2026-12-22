export const schema = {}
export const vertexCount = 6
export const shader = `fn fragment(c: VertexOutput) -> vec4f { return vec4f(tint(c.thing), 1.); }`
