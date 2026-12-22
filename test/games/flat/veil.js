export const schema = {}
export const vertexCount = 6
export const pipeline = { blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: {} } }
export const shader = `fn fragment(c: VertexOutput) -> vec4f { return vec4f(tint(c.thing), .8); }`
