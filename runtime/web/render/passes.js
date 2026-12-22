// A game's own passes: `export const passes = [{ shader: 'name', count | target }]`. fn name(i: u32) runs count times
// before the picture and writes the game's buffers; fn name(p: Pixel) -> vec4f makes every texel of a texture.
// (A pass with a camera of its own, or one that ends in the picture itself, is not made: `left` tells which.)
import { PRELUDE, closure } from './wgsl.js'
const PIXEL = 'struct Pixel { uv: vec2f, px: vec2f, layer: u32 }'
export async function makePasses({ device, all, pool, resources, layout0, textures, report }) {
  const out = [], left = []
  for (const [file, m] of all) for (const p of Array.isArray(m.passes) ? m.passes : []) {
    const name = String(p.shader || ''), it = pool.get(name)
    try {
      if (!it || it.kind !== 'fn' || p.camera) { left.push([file, p.label || name]); continue }
      const works = /\(\s*\w+\s*:\s*u32\s*\)\s*\{/.test(it.text), paints = /\(\s*\w+\s*:\s*Pixel\s*\)/.test(it.text) && typeof p.target === 'string' && textures.get(p.target)
      if (!works && !paints) { left.push([file, p.label || name]); continue }
      const deps = closure(it.text, pool), vars = deps.filter((d) => d.kind === 'var').map((d) => [d.name, resources.get(d.name)]).filter(([, r]) => r && r.kind !== 'sampler')
      const body = deps.map((d) => (works && resources.get(d.name)?.write ? d.text.replace(/var\s*<\s*storage[^>]*>/, 'var<storage, read_write>') : d.text)).join('\n')
      const own = deps.some((d) => d.name === name) ? '' : it.text
      const VO = 'struct VertexInput { at: vec3f }\nstruct VertexOutput { at: vec3f, normal: vec3f, thing: Thing, pixel: vec4f, frontFacing: bool, instanceIndex: u32 }'
      const main = works ? `override count_: u32 = 1u;\n@compute @workgroup_size(64) fn cs_(@builtin(global_invocation_id) g: vec3u) { let i = g.x + g.y * 4194240u; if (i < count_) { ${name}(i); } }`
        : `@vertex fn vs_(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(fullscreen(i).xy, 0., 1.); }\n@fragment fn fs_(@builtin(position) at: vec4f) -> @location(0) vec4f { return ${name}(Pixel(at.xy / vec2f(${p.of || paints.size.slice(0, 2).join('., ')}.), at.xy, 0u)); }`
      const extra = works ? '' : [...closure('fullscreen(', pool)].filter((d) => !deps.includes(d)).map((d) => d.text).join('\n')
      const code = ['diagnostic(off, derivative_uniformity);', PRELUDE, VO, /struct\s+Pixel\b/.test(body) ? '' : PIXEL, body, own, extra, main].join('\n')
      const module = device.createShaderModule({ code }), bad = (await module.getCompilationInfo()).messages.find((x) => x.type === 'error')
      if (bad) throw new Error(bad.message.split('\n')[0] + ' @ ' + (code.split('\n')[bad.lineNum - 1] || '').slice(Math.max(0, bad.linePos - 70), bad.linePos + 110))
      const seen = works ? GPUShaderStage.COMPUTE : GPUShaderStage.FRAGMENT
      const layout = device.createBindGroupLayout({ entries: vars.map(([, r]) => ({ binding: r.binding, visibility: seen, ...(r.kind === 'texture' ? { texture: { viewDimension: r.view?.dimension || '2d', sampleType: r.sample || 'float' } } : { buffer: { type: r.kind === 'uniform' ? 'uniform' : works && r.write ? 'storage' : 'read-only-storage' } }) })) })
      const group = device.createBindGroup({ layout, entries: vars.map(([, r]) => ({ binding: r.binding, resource: r.kind === 'texture' ? r.gpu.createView(r.view) : { buffer: r.gpu } })) })
      const whole = device.createPipelineLayout({ bindGroupLayouts: [layout0, layout] })
      const counts = () => { const c = typeof p.count === 'function' ? p.count(1) : p.count; if (typeof c === 'string') { const b = all.map(([, x]) => x.buffers?.[c]).find(Boolean); return ArrayBuffer.isView(b) ? b.length : 1 } return Math.max(1, Math.floor(+c || 1)) }
      if (works) { const n = counts(); out.push({ kind: 'work', n, times: Math.min(64, Math.max(1, +p.times || 1)), group, pipeline: await device.createComputePipelineAsync({ layout: whole, compute: { module, entryPoint: 'cs_', constants: { count_: n } } }) }) }
      else out.push({ kind: 'paint', group, view: paints.view, pipeline: await device.createRenderPipelineAsync({ layout: whole, vertex: { module, entryPoint: 'vs_' }, fragment: { module, entryPoint: 'fs_', targets: [{ format: paints.format, ...(p.pipeline?.blend ? { blend: p.pipeline.blend } : {}) }] }, primitive: { topology: 'triangle-list' } }) })
    } catch (e) { report('passes', (p.label || name) + ': ' + e.message) }
  }
  return {
    count: out.length, left,
    run(encoder, bind0) {
      for (const p of out) {
        if (p.kind === 'work') {
          const c = encoder.beginComputePass(); c.setPipeline(p.pipeline); c.setBindGroup(0, bind0); c.setBindGroup(1, p.group)
          const groups = Math.ceil(p.n / 64); for (let t = 0; t < p.times; t++) c.dispatchWorkgroups(Math.min(65535, groups), Math.ceil(groups / 65535))
          c.end()
        } else {
          const r = encoder.beginRenderPass({ colorAttachments: [{ view: p.view, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] })
          r.setPipeline(p.pipeline); r.setBindGroup(0, bind0); r.setBindGroup(1, p.group); r.draw(3); r.end()
        }
      }
    },
  }
}
