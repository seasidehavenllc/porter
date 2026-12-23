// How far one can see. A game's own air (its `lit`) hides what is far, and what is hidden need not be drawn. Its
// text says no number, so it is asked: the same place lit bright and lit dark, at many distances; where the two
// come out alike nothing can be told apart, and past that nothing is seen.
import { makePasses } from './passes.js'
import { structFields } from './wgsl.js'
export const STEPS = 28, WAYS = 8
export const stepAt = (i) => 40 * 1.2 ** i // 40 m to some 5 km
// the nearest distance past which no way shows a difference; Infinity where even the last one does
export function reachOf(rows, across = STEPS) {
  let last = -1
  for (let w = 0; w * across < rows.length; w++) for (let i = 0; i < across; i++) if (!(rows[w * across + i] < 1 / 128)) last = Math.max(last, i)
  return last >= across - 1 ? Infinity : stepAt(last + 1)
}
export async function makeFarsight({ device, pool, resources, layout0 }) {
  const says = pool.get('Lit'), has = new Set(says ? structFields(says.text).map((f) => f.name) : [])
  if (!has.has('at') || !has.has('emissive') || !pool.has('lit')) return null
  const text = `fn farsight_(p: Pixel) -> vec4f {
  let d = 40. * pow(1.2, floor(p.px.x)); let w = floor(p.px.y); let a = w * .7854;
  var s: Lit; s.at = camera.at + vec3f(cos(a) * d, select(0., d * .06, w >= 4.), sin(a) * d);
  ${has.has('normal') ? 's.normal = vec3f(0., 1., 0.);' : ''} ${has.has('roughness') ? 's.roughness = 1.;' : ''}
  let dark = lit(s); s.emissive = vec3f(12.); let o = abs(lit(s).rgb - dark.rgb);
  return vec4f(max(o.r, max(o.g, o.b)), 0., 0., 1.);
}`
  const size = [STEPS, WAYS], tex = device.createTexture({ size, format: 'r32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC })
  const own = new Map([...pool, ['farsight_', { name: 'farsight_', kind: 'fn', text }]])
  const pass = await makePasses({ device, all: [['farsight', { passes: [{ shader: 'farsight_', target: 'farsight_' }] }]], pool: own, resources, layout0, textures: new Map([['farsight_', { size, format: 'r32float', view: tex.createView() }]]), report: (f, m) => console.warn('porter: how far one sees is not known: ' + m) })
  if (!pass.count) { tex.destroy(); return null }
  const back = device.createBuffer({ size: 256 * WAYS, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
  let busy = false, before = Infinity, far = Infinity, from = null, next = 0, trip = 0
  return {
    // (asked anew about twice a second; the further of the last two answers holds, and none does after a leap)
    far(at, space) {
      if (!from || from[3] !== space || Math.hypot(at[0] - from[0], at[1] - from[1], at[2] - from[2]) > 30) { before = far = Infinity; next = 0; trip++; from = [...at.slice(0, 3), space] }
      return Math.max(before, far) * 1.1
    },
    ask(encoder, bind0, at, space, now) {
      if (busy || now < next) return null
      busy = true; next = now + 500
      const mine = trip
      pass.run(encoder, bind0)
      encoder.copyTextureToBuffer({ texture: tex }, { buffer: back, bytesPerRow: 256 }, size)
      const here = [at[0], at[1], at[2], space]
      return () => back.mapAsync(GPUMapMode.READ).then(() => {
        const all = new Float32Array(back.getMappedRange()), rows = new Float32Array(STEPS * WAYS)
        for (let w = 0; w < WAYS; w++) rows.set(all.subarray(w * 64, w * 64 + STEPS), w * STEPS)
        back.unmap()
        if (mine === trip) { before = far; far = reachOf(rows); from = here }
        busy = false
      }, () => { busy = false })
    },
  }
}
