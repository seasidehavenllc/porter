// Draws a land of three dimensions (../../land.js): pieces of 16 cells a side, fine near the eye and twice as
// coarse each step away, made a few a frame, nearest first; a coarse piece stands until all its finer ones are in.
import { N } from '../../land.js'
import { small } from './laid.js'

const TOP = 8, NEAR = 1.4 // steps of coarseness; a piece this many of its own sizes away is fine enough
const STRIDE = 20

// How the ground is painted where the game says nothing: its surfaces by their shares, its dye where none lies.
// The shares ride in the color and emissive a corner has.
// layer(name): the number its picture has among all the game's surfaces
export function landText(mod, names, layer = (n) => names.indexOf(n)) {
  const n = Math.min(names.length, 8)
  const num = (v, d) => { const x = Number(v); return (Number.isFinite(x) && x > 0 ? x : d).toFixed(4) }
  const pick = (f) => names.slice(0, n).map((k, i) => `if (i == ${i}u) { return ${f(k)}; }`).join(' ')
  const dye = Array.isArray(mod.dye) ? mod.dye : [0.3, 0.3, 0.3]
  const shared = `
fn landVertex(v: VertexInput) -> VertexOutput { var c: VertexOutput; c.at = v.at; c.normal = v.normal; c.lies0 = v.color; c.lies1 = v.emissive; return c; }
fn landAcross_(i: u32, m: f32) -> f32 { ${pick((k) => num(mod.across?.[k], 0) === '0.0000' ? 'm' : num(mod.across[k], 3))} return m; }
fn landLayer_(i: u32) -> u32 { ${pick((k) => Math.max(0, layer(k)) + 'u')} return 0u; }
// (the last word of a ground's own vertex: the corner, with what lies there in it, as landVertex laid it)
fn landLies(c: VertexOutput) -> VertexOutput { return c; }
fn laid_(c: VertexOutput) -> array<f32, 8> { return array<f32, 8>(c.lies0.x, c.lies0.y, c.lies0.z, c.lies0.w, c.lies1.x, c.lies1.y, c.lies1.z, c.lies1.w); }
fn groundIs(c: VertexOutput, first: u32) -> f32 { var l = laid_(c); return l[min(first, 7u)]; }
fn groundOver(a: Surface, c: VertexOutput, meters: f32) -> Surface {
  var l = laid_(c); var s = a; var most = 0.; var have = 0.;
  for (var i = 0u; i < ${n}u; i++) { have += l[i]; }
  let bare = clamp(1. - have, 0., 1.);
  s.color = a.color * bare; s.normal = a.normal * bare; s.roughness = a.roughness * bare; s.metalness = a.metalness * bare; s.height = a.height * bare;
  most = bare;
  for (var i = 0u; i < ${n}u; i++) {
    if (l[i] < .004) { continue; }
    let q = surfaceAt_(landLayer_(i), c.at, c.normal, landAcross_(i, meters));
    // where two meet the higher of their pictures shows
    let w = l[i] * mix(1., .35 + 1.3 * q.height, 4. * l[i] * (1. - l[i]));
    s.color += q.color * w; s.normal += q.normal * w; s.roughness += q.roughness * w; s.metalness += q.metalness * w; s.height += q.height * w; most += w;
  }
  let k = 1. / max(most, 1e-4);
  s.color *= k; s.normal = normalize(s.normal + c.normal * 1e-4); s.roughness *= k; s.metalness *= k; s.height *= k;
  return s;
}`
  const own = typeof mod.shader === 'string' ? mod.shader : ''
  let text = own
  // the game's own VertexOutput, given what the ground's functions read; else the land's
  if (/\bstruct\s+VertexOutput\b/.test(own)) {
    text = own.replace(/\bstruct\s+VertexOutput\s*\{([^}]*)\}/, (_, body) => {
      const add = [['at', 'vec3f'], ['normal', 'vec3f'], ['lies0', 'vec4f'], ['lies1', 'vec4f']].filter(([k]) => !new RegExp(`\\b${k}\\s*:`).test(body)).map(([k, t]) => `${k}: ${t}`)
      return `struct VertexOutput { ${[body.trim().replace(/,\s*$/, ''), ...add].filter(Boolean).join(', ')} }`
    })
  } else text += '\nstruct VertexOutput { at: vec3f, normal: vec3f, lies0: vec4f, lies1: vec4f }'
  // the land is no thing: its corners are in the world already
  text = text.replace(/\btoWorld\(\s*v\.at\s*\)/g, 'v.at')
  if (!/\bfn\s+vertex\s*\(/.test(own)) text += '\nfn vertex(v: VertexInput) -> VertexOutput { return landVertex(v); }'
  if (!/\bfn\s+fragment\s*\(/.test(own)) text += `
fn fragment(c: VertexOutput) -> Painted_ {
  let s = groundOver(Surface(vec3f(${dye.map((d) => (Number(d) || 0).toFixed(4)).join(', ')}), faceView_(c.normal, c.at), .95, 0., .5), c, 3.);
  return Painted_(s.color, c.at, faceView_(s.normal, c.at), s.roughness, s.metalness, vec3f(), 1., true);
}`
  return { text, shared }
}

// how much lower a coarse piece lies than it is, by its cell and how much its ground rises
export const sunk = (cell, rise) => Math.min(cell * 0.06, 0.02 + rise * 0.06)
export function createLandDrawing({ device, land, sink = 0.02 }) {
  const pieces = new Map() // key -> { m, dirty, used } ; m: null for a piece with no ground's face in it
  const size = (L) => N * land.cell * 2 ** L
  let frameNo = 0, made = 0, wanted = [], out = [], first = 0
  land.onChange((space, lo, hi) => { for (const c of pieces.values()) { if (c.space !== space) continue; const s = size(c.L) * 1.2; if (c.x + s > lo[0] && c.x - s * 0.2 < hi[0] && c.y + s > lo[1] && c.y - s * 0.2 < hi[1] && c.z + s > lo[2] && c.z - s * 0.2 < hi[2]) c.dirty = true } })
  function make(c) {
    const cell = land.cell * 2 ** c.L
    let r = null
    try { r = land.mesh(c.space, c.x, c.y, c.z, cell, land.smooth && c.L ? 1 : 0) } catch (e) { if (!make.told) { make.told = true; console.warn('porter: land: ' + (e?.message || e)) } }
    c.m?.buf.destroy(); c.m?.index.destroy()
    c.m = null; c.dirty = false; c.done = true; made++
    if (!r) return
    const n = r.at.length / 3, a = new Float32Array(n * STRIDE)
    // a coarser piece lies a little lower, so where it runs under a finer one's edge the finer shows
    // (by no more than its own ground rises: a flat street sunk by its piece's size would lie far under its curbs)
    let lo = Infinity, hi = -Infinity
    for (let i = 0; i < n; i++) { const y = r.at[i * 3 + 1]; if (y < lo) lo = y; if (y > hi) hi = y }
    const down = sink + (c.L ? sunk(cell, hi - lo) : 0)
    for (let i = 0; i < n; i++) {
      const o = i * STRIDE
      a[o] = r.at[i * 3]; a[o + 1] = r.at[i * 3 + 1] - down; a[o + 2] = r.at[i * 3 + 2]
      a[o + 3] = r.normal[i * 3]; a[o + 4] = r.normal[i * 3 + 1]; a[o + 5] = r.normal[i * 3 + 2]
      for (let q = 0; q < 8; q++) a[o + 6 + q] = r.share[i * 8 + q]
      a[o + 14] = 0.92; a[o + 18] = a[o]; a[o + 19] = a[o + 2]
    }
    const bytes = small(a), buf = device.createBuffer({ size: bytes.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
    device.queue.writeBuffer(buf, 0, bytes)
    const wide = n > 65535, ix = wide ? new Uint32Array(r.index) : new Uint16Array(r.index.length + (r.index.length & 1))
    if (!wide) ix.set(r.index)
    const index = device.createBuffer({ size: ix.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST })
    device.queue.writeBuffer(index, 0, ix)
    c.m = { buf, index, indexFormat: wide ? 'uint32' : 'uint16', count: r.index.length }
  }
  function piece(space, L, x, y, z, d, of, n) {
    let c = of?.kids?.[n] // (a piece knows its finer ones: finding each by name, each picture, is most of the work)
    if (!c || c.gone) {
      const key = space + ',' + L + ',' + x + ',' + y + ',' + z
      c = pieces.get(key)
      if (!c) pieces.set(key, (c = { space, L, x, y, z, m: null, done: false, dirty: true, used: 0 }))
      if (of) (of.kids ||= [])[n] = c
    }
    c.used = frameNo
    if (c.dirty) wanted.push([d + (c.done ? 0 : size(L)), c])
    return c
  }
  const outside = (x, y, z, s, eye, sides, fw) => {
    const h = s * 0.62, r = h * 1.74, dx = x + s / 2 - eye[0], dy = y + s / 2 - eye[1], dz = z + s / 2 - eye[2]
    if (dx * fw[0] + dy * fw[1] + dz * fw[2] < -r) return true
    for (const n of sides) if (dx * n[0] + dy * n[1] + dz * n[2] > r) return true
    return false
  }
  // draws the piece or its finer ones into out; false if what should stand there is not made yet
  let seen = Infinity // (past this the game's own air hides all)
  function visit(space, L, x, y, z, eye, sides, fw, of, n) {
    const s = size(L), far = Math.hypot(Math.max(x - eye[0], 0, eye[0] - x - s), Math.max(y - eye[1], 0, eye[1] - y - s), Math.max(z - eye[2], 0, eye[2] - z - s))
    const c = piece(space, L, x, y, z, far, of, n)
    if (!c.done) return false
    if (L > 0 && far < s * NEAR && (c.m || L > 2 || c.dirty)) {
      const from = out.length, h = s / 2
      let all = true
      for (let i = 0; i < 8; i++) if (!visit(space, L - 1, x + (i & 1) * h, y + ((i >> 1) & 1) * h, z + (i >> 2) * h, eye, sides, fw, c, i)) all = false
      if (all) return true
      out.length = from
    }
    if (c.m && far <= seen && !outside(x, y, z, s, eye, sides, fw)) out.push(c.m)
    return true
  }
  return {
    // the pieces to draw for an eye at a place, those still to make started within the time there is
    gather(space, eye, sides, fw, seenTo = Infinity, spare = null) {
      frameNo++; seen = seenTo
      out = []; wanted = []
      const M = size(TOP)
      const x0 = Math.floor(eye[0] / M - 0.5) * M, y0 = Math.floor(eye[1] / M - 0.5) * M, z0 = Math.floor(eye[2] / M - 0.5) * M
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) for (let k = 0; k < 2; k++) visit(space, TOP, x0 + i * M, y0 + j * M, z0 + k * M, eye, sides, fw)
      if (wanted.length) {
        // at first a good part of each frame, so the place stands soon; then what a frame can spare
        if (first !== space + 1) { first = space + 1; made = 0 }
        const until = performance.now() + (spare ?? (made < 700 ? 24 : 3.5))
        wanted.sort((a, b) => a[0] - b[0])
        for (const [, c] of wanted) { make(c); if (performance.now() > until) break }
      }
      if (frameNo % 300 === 0) for (const [k, c] of pieces) if (frameNo - c.used > 900) { c.m?.buf.destroy(); c.m?.index.destroy(); c.gone = true; pieces.delete(k) }
      return out
    },
    get waiting() { return wanted.length }, get count() { return pieces.size }, get made() { return made },
  }
}
