// The porter's WebGPU renderer. Every property file that exports mesh or vertexCount is drawn at each
// thing with that property, through its own shader composed by wgsl.js; a file whose shader will not
// compile falls back to the porter's lib/mesh material and is reported. Land is drawn from column().
// Passes: sky (the game's fn sky) -> things (lit by the game's fn lit) into HDR -> post (fn post, tonemap).
import { packing, wide, put, bytesOf, cornered, ownArt, pack, recordProxy, makePerson } from './people.js'
import { unpackPerson } from './people-packed.js'
import { emptySurfaces, loadSurfaces } from './surfaces.js'
import { buildMesh, STRIDE, oklch, rotYXZ, Floats } from './geometry.js'
import { world, having, time, Query } from '../../things.js'
import { setSolids, raycast } from '../../physics.js'
import { land as gameLand } from '../../land.js'
import { callTextures, makeTexture, wgslTexture, layered, isPicture, unfiltered } from './textures.js'
import { landText, createLandDrawing } from './land.js'
import { scatterText, createScatter } from './scatter.js'
import { rigOf, bodyOfArt, descriptions } from '../../lib/avatar/person.js'
import { attributes as LIB_ATTRS, material } from '../../lib/mesh.js'
import * as voxelLib from '../../lib/avatar/blocks.js'
import { bonesOf, bonesOfRig, standsMid, rigFloats, BONE_FLOATS, qeuler } from './bones.js'
import { modelPart, modelPath, modelPictures, solidOf } from './modelpart.js'
import { modelOf, loadedModels } from '../../models.js'
import { EMIT, emitPart, emitRows, fillEmit } from './emit.js'
import { finishes } from '../../finishes.js'
import { RIGS, rigOfThing, rig } from '../../rigs.js'
import { lying, markOf, small, SMALL as SMALL_CORNER, SMALL_AT } from './laid.js'
import { makeFarsight } from './farsight.js'
import { makePasses } from './passes.js'
import { mendLine, restOf } from './mend.js'
import { withShadows, sunReachOf, PRELUDE, CAMERA_FLOATS, builtins, DEFAULT_LIT, paintedFn, collectShared, closure, composeModule, topLevel, structFields, formatComponents, fixBitMix, fixLogicMix, renameReserved, unreserved, OWN_FUNCTIONS } from './wgsl.js'

// the land: world-space cubes, each wearing the surface its voxel() names, else the land's dye
const LAND_SHADER = `
struct VertexOutput { at: vec3f, normal: vec3f, color: vec4f, sid: f32 }
fn vertex(v: VertexInput, k: Thing) -> VertexOutput { var c: VertexOutput; c.at = v.at; c.normal = v.normal; c.color = v.color; c.sid = v.material.w; return c; }
fn fragment(c: VertexOutput) -> Painted_ {
  if (c.sid < -.5) { return Painted_(srgbIn_(c.color.rgb), c.at, faceView_(c.normal, c.at), .92, 0., vec3f(), 1., true); }
  let s = surfaceAt_(u32(c.sid + .5), c.at, c.normal, 2.4);
  return Painted_(s.color, c.at, faceView_(s.normal, c.at), s.roughness, s.metalness, vec3f(), 1., true);
}`
const STD_LAYOUT = Object.entries(LIB_ATTRS).map(([name, format]) => ({ name, format }))
const BASE_FIELDS = 21 // at 4, size 3, rotation 3, color 3, tint 3, player 1, velocity 3, bones 1

// AN ART OF CORNERS, as Spawn's lib/avatar lays them (a game's avatar/art over its ejected library): each
// corner rests on the person's body, its bones and their shares, its tone, and a 'when' for a face's pieces.
// The porter draws them with its own skeleton and shader: each corner rides the bone with most of it, at rest
// where it was made, and a piece of a face that stands only 'when' is left out. What Spawn's own frame paints
// on them (folds, cloth that sways, a face's paint) is not drawn.
// A still thing's shape made coarser for the far: corners in one cell come together, triangles that fold away are left
// out, and each that stays keeps its own look (color, normal). Cells are parts of the shape's own reach
const SCENE_CELL = [1 / 512, 1 / 256, 1 / 128, 1 / 64, 1 / 32, 1 / 16, 1 / 8, 1 / 4]
export function thinner(arr, stride, cell, cuts, cutsOut) {
  const s4 = stride / 4, f = new Float32Array(arr.buffer, arr.byteOffset, arr.byteLength / 4), u = new Uint32Array(arr.buffer, arr.byteOffset, arr.byteLength / 4), n = Math.floor(f.length / s4 / 3) * 3
  let bits = 4; while (1 << bits < n * 1.5) bits++
  const table = new Int32Array(1 << bits).fill(-1), mask = (1 << bits) - 1, rep = new Int32Array(n), cells = new Int32Array(n * 3)
  for (let v = 0; v < n; v++) {
    const x = (cells[v * 3] = Math.round(f[v * s4] / cell)), y = (cells[v * 3 + 1] = Math.round(f[v * s4 + 1] / cell)), z = (cells[v * 3 + 2] = Math.round(f[v * s4 + 2] / cell))
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask, r
    while ((r = table[h]) >= 0 && (cells[r * 3] !== x || cells[r * 3 + 1] !== y || cells[r * 3 + 2] !== z)) h = (h + 1) & mask
    rep[v] = r < 0 ? (table[h] = v) : r
  }
  const out = new Uint32Array(n * s4); let o = 0, at = 0
  for (let t = 0; t < n; t += 3) {
    while (cuts && at < cuts.length && t >= cuts[at]) { cutsOut.push(o); at++ }
    if (rep[t] === rep[t + 1] || rep[t + 1] === rep[t + 2] || rep[t] === rep[t + 2]) continue
    out.set(u.subarray(t * s4, (t + 3) * s4), o * s4)
    for (let c = 0; c < 3; c++, o++) for (let q = 0; q < 3; q++) out[o * s4 + q] = u[rep[t + c] * s4 + q]
  }
  while (cuts && at < cuts.length) { cutsOut.push(o); at++ }
  return out.slice(0, o * s4)
}
// A wide shape's triangles put in order of the patch of ground they stand on, so a patch out of sight is not drawn:
// the corners in their new order, and each patch's first corner, how many, its middle and its reach
export function patched(arr, stride, across = 6) {
  const s4 = stride / 4, f = new Float32Array(arr.buffer, arr.byteOffset, arr.byteLength / 4), u = new Uint32Array(f.buffer, f.byteOffset, f.length), tris = Math.floor(f.length / s4 / 3)
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9
  for (let v = 0; v < tris * 3; v++) { const x = f[v * s4], z = f[v * s4 + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z }
  const w = (x1 - x0) / across || 1, d = (z1 - z0) / across || 1, of = new Uint8Array(tris), many = new Uint32Array(across * across)
  for (let t = 0; t < tris; t++) { const a = t * 3 * s4, x = (f[a] + f[a + s4] + f[a + 2 * s4]) / 3, z = (f[a + 2] + f[a + s4 + 2] + f[a + 2 * s4 + 2]) / 3; many[(of[t] = Math.min(across - 1, Math.floor((x - x0) / w)) + across * Math.min(across - 1, Math.floor((z - z0) / d)))]++ }
  const to = new Uint32Array(across * across), patches = []
  for (let p = 0, n = 0; p < to.length; p++) { to[p] = n; if (many[p]) patches.push({ first: n * 3, count: many[p] * 3 }); n += many[p] }
  const out = new Uint32Array(tris * 3 * s4)
  for (let t = 0; t < tris; t++) out.set(u.subarray(t * 3 * s4, (t + 1) * 3 * s4), to[of[t]]++ * 3 * s4)
  const g = new Float32Array(out.buffer)
  for (const p of patches) {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]
    for (let v = p.first; v < p.first + p.count; v++) for (let q = 0; q < 3; q++) { const x = g[v * s4 + q]; if (x < lo[q]) lo[q] = x; if (x > hi[q]) hi[q] = x }
    p.mid = lo.map((x, q) => (x + hi[q]) / 2); p.reach = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2
  }
  return { out, patches }
}
// does a mesh function read how fine it is asked to be? One that names its lod and never uses it makes one shape for all
const heedsLod = (fn) => { try { const src = String(fn), a = /^[^(]*\(([^(){}\[\]=]*)\)/.exec(src); if (!a) return true; const w = a[1].split(',')[1]?.trim(); return !w || /\barguments\b/.test(src) || new RegExp('(^|[^\\w$])' + w.replace(/\$/g, '\\$') + '($|[^\\w$])').test(src.slice(a[0].length)) } catch { return true } }
const heeds = new WeakMap()
// a model with no bones stands on one that never moves
const STILL_RIG = { ...rig('model:still', { all: { at: [0, 0, 0] } }), upright: true }
RIGS.delete('model:still') // (it is no game's)


export async function createRenderer(canvasEl, { mods, libs = [], data = {}, imported = [], emits = false, onError = () => {}, onProgress = () => {}, apart = null, ahead = null }) {
  descriptions(data)
  if (!navigator.gpu) throw new Error('WebGPU is not available in this browser')
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
  if (!adapter) throw new Error('No WebGPU adapter')
  const device = await adapter.requestDevice({ requiredLimits: { maxStorageBuffersPerShaderStage: adapter.limits.maxStorageBuffersPerShaderStage, maxSampledTexturesPerShaderStage: adapter.limits.maxSampledTexturesPerShaderStage } }) // (iPhones allow 8; a computer more, and a game may use them)
  device.lost.then((i) => onError('gpu lost (' + i.reason + '): ' + i.message))
  const ctx = canvasEl.getContext('webgpu')
  const format = navigator.gpu.getPreferredCanvasFormat()
  ctx.configure({ device, format, alphaMode: 'opaque' })
  const HDR = 'rgba16float'
  const problems = [] // [file, message]
  const report = (file, msg) => { problems.push([file, msg]); onError(`${file}: ${msg}`) }

  // ---- shader sources ------------------------------------------------------------------------------
  // a file that names a model draws it, as a part of its own making
  mods = new Map(mods)
  for (const [n, m] of mods) if (typeof m.mesh !== 'function' && modelPath(m.model) && 'schema' in m) mods.set(n, await modelPart(m, n))
  for (const M of loadedModels()) await modelPictures(M)
  // name_mesh, name_shader: more parts of the same file's things, each with its own mesh, shader and the rest
  for (const [n, m] of [...mods]) {
    const more = new Set(Object.keys(m).map((k) => /^(\w+)_(?:mesh|shader|vertexCount)$/.exec(k)?.[1]).filter(Boolean))
    for (const x of more) {
      const own = { of: n }
      for (const k of ['schema', 'attributes', 'pipeline', 'bounds', 'detailRange', 'pointerEvents', 'local', 'shader']) if (k in m) own[k] = m[k]
      for (const k of Object.keys(m)) if (k.startsWith(x + '_')) own[k.slice(x.length + 1)] = m[k]
      if (typeof own.mesh !== 'function' && typeof own.vertexCount !== 'number') continue
      mods.set(n + '#' + x, own)
    }
    if (typeof (Array.isArray(m.indexBuffer) ? m.indexBuffer[0] : m.indexBuffer) === 'string' && typeof m.shader === 'string') { const b = Array.isArray(m.indexBuffer) ? m.indexBuffer[0] : m.indexBuffer; if (![...mods.values()].some((q) => typeof q.shader === 'string' && new RegExp('var\\s*<[^>]*>\\s*' + b + '\\b').test(q.shader))) mods.set(n, { ...m, shader: `var<storage, read> ${b}: array<u32>;\n` + m.shader }) }
  }
  const srcOf = (m) => (typeof m.shader === 'string' ? renameReserved(fixLogicMix(fixBitMix(m.shader.replace(/\bmainCamera\b/g, 'camera')))) : '')
  if (emits) mods.set(EMIT, emitPart)
  const all = [...mods]
  const texts = [...all.map(([, m]) => srcOf(m)), srcOf(voxelLib)].filter(Boolean)
  const allIds = new Set(texts.join('\n').match(/[A-Za-z_]\w*/g) || [])

  // textures, game-wide by name: texture vars and name(uv) samplers
  const textureDefs = new Map() // name -> source spec
  for (const [, m] of all) if (m.textures && typeof m.textures === 'object') for (const [n, spec] of Object.entries(m.textures)) if (!textureDefs.has(n)) textureDefs.set(n, spec)
  for (const [n, spec] of Object.entries(finishes.textures)) if (!textureDefs.has(n)) textureDefs.set(n, spec)
  const callTex = (t) => callTextures(t, textureDefs)
  const fixText = callTex

  // the sun's shadows (?shadows=1, ?shadows=0 say so outright). A phone's are a smaller picture of less ground,
  // thrown by its people and by what is light to draw, taken anew every other picture while it is short of time
  const askedShade = new URLSearchParams(globalThis.location?.search || '').get('shadows')
  const phone = (navigator.maxTouchPoints || 0) > 1 && Math.min(screen.width, screen.height) < 1100
  const shadows = askedShade !== '0'
  const SHADE = phone ? 1024 : 2048
  if (shadows) withShadows()
  const pool = collectShared(texts.map(fixText))
  const addPool = (text) => { for (const it of topLevel(text)) if (it.name && !pool.has(it.name) && !/^(vertex|fragment|keep|overlay|VertexOutput)$/.test(it.name)) pool.set(it.name, it) }
  // the library files a game ejected: what their shaders say stands behind the game's and the porter's own,
  // asked for by name when a shader reaches a name nothing else gives
  const libPool = collectShared(libs.map(([, m]) => srcOf(m)).filter(Boolean).map(fixText))
  // (a value a shader asks for that only a module's other texts say, as lib/avatar/corner's SENDS says avatarTall: theirs, not a zero)
  const looseConsts = new Map()
  for (const [, m] of [...mods, ...libs]) for (const v of Object.values(m || {})) {
    if (typeof v !== 'string' || v.length > 200000 || !/\bconst\s+\w+/.test(v)) continue
    try { for (const it of topLevel(v)) if (it.name && /^\s*const\s/.test(it.text) && !looseConsts.has(it.name)) looseConsts.set(it.name, it.text) } catch {}
  }
  const fromLibrary = (name) => {
    if (!libPool.has(name) || pool.has(name)) return false
    for (const it of closure(name, libPool)) if (!pool.has(it.name)) pool.set(it.name, { ...it })
    return true
  }

  // fields of things the shaders read: property_field(k), property_field_x(k)
  let slotSize = BASE_FIELDS
  const QCAP = 256
  if (shadows) for (const it of topLevel(sunReachOf(SHADE, phone ? 1 : 4))) if (!pool.has(it.name)) pool.set(it.name, it)
  // by property, [offset, (t) => number]: a thing without the property costs nothing but its empty row
  const writersOf = new Map(), writersFor = (n) => writersOf.get(n) || writersOf.set(n, []).get(n)
  const accessors = []
  for (const [name, def] of world.defs) {
    const base = name.replace(/\//g, '_')
    const sch = def.schema
    const want = (id) => allIds.has(id)
    if (typeof sch === 'string') {
      if (want(base)) { const o = slotSize++; writersFor(name).push([o, (t) => num(t[name]), true]); accessors.push(`fn ${base}(k: Thing) -> f32 { return F_(k, ${o}u); }`) }
      continue
    }
    if (!sch || typeof sch !== 'object') continue
    for (const [f, type] of Object.entries(sch)) {
      const id = `${base}_${f}`
      if (/^vec([234])f?$/.test(type)) {
        const n = Number(type[3])
        const parts = ['x', 'y', 'z', 'w'].slice(0, n)
        if (!parts.some((p) => want(`${id}_${p}`)) && !want(id)) continue
        const o = slotSize; slotSize += n
        parts.forEach((p, i) => { writersFor(name).push([o + i, (t) => num(t[name]?.[f]?.[i] ?? t[name]?.[f]?.[p])]); accessors.push(`fn ${id}_${p}(k: Thing) -> f32 { return F_(k, ${o + i}u); }`) })
        accessors.push(`fn ${id}(k: Thing) -> vec${n}f { return vec${n}f(${parts.map((_, i) => `F_(k, ${o + i}u)`).join(', ')}); }`)
      } else if (type === 'range') {
        // a range: its value, min and max, read as name_field_value(k) and so on
        for (const part of ['value', 'min', 'max']) {
          if (!want(`${id}_${part}`) && !(part === 'value' && want(id))) continue
          const o = slotSize++
          writersFor(name).push([o, (t) => { const r = t[name]?.[f]; return num(typeof r === 'object' && r ? r[part] : part === 'value' ? r : 0) }])
          accessors.push(`fn ${id}_${part}(k: Thing) -> f32 { return F_(k, ${o}u); }`)
          if (part === 'value' && want(id)) accessors.push(`fn ${id}(k: Thing) -> f32 { return F_(k, ${o}u); }`)
        }
      } else if (/^\w+\[(\d+)\]$/.test(type)) {
        // a list of numbers or vectors, read as name_field(k, i)
        if (!want(id)) continue
        const n = Math.min(Number(/\[(\d+)\]/.exec(type)[1]) || 1, 1024), w = /^vec([234])/.test(type) ? Number(type[3]) : 1
        const o = slotSize; slotSize += n * w
        // (the whole list at once: true if any of it changed)
        writersFor(name).push([o, null, false, (t, d, row) => {
          const l = t[name]?.[f]; let was = false
          for (let i = 0, at = row + o; i < n; i++) { const e = l?.[i]; for (let c = 0; c < w; c++, at++) { const v = Math.fround(num(w === 1 ? e : e?.[c] ?? e?.['xyzw'[c]])); if (d[at] !== v) { d[at] = v; was = true } } }
          return was
        }])
        const at = (c) => `F_(k, ${o + c}u + min(i, ${n - 1}u) * ${w}u)`
        accessors.push(w === 1 ? `fn ${id}(k: Thing, i: u32) -> f32 { return ${at(0)}; }` : `fn ${id}(k: Thing, i: u32) -> vec${w}f { return vec${w}f(${Array.from({ length: w }, (_, c) => at(c)).join(', ')}); }`)
      } else if (want(id)) {
        const o = slotSize++
        if (type === 'thing') { writersFor(name).push([o, (t) => { const r = t[name]?.[f]; const s = r ? slotOf.get(r.__raw || r) : undefined; return s === undefined ? -1 : s /* none: -1, never thing 0 */ }]); accessors.push(`fn ${id}(k: Thing) -> Thing { return T_(F_(k, ${o}u)); }`) }
        else if (type === 'time') { writersFor(name).push([o, (t) => num(t[name]?.[f]) % 3600, true]); accessors.push(`fn ${id}(k: Thing) -> f32 { return F_(k, ${o}u); }`) }
        else { writersFor(name).push([o, (t) => num(t[name]?.[f]), true]); accessors.push(`fn ${id}(k: Thing) -> f32 { return F_(k, ${o}u); }`) }
      }
    }
  }
  // a game's exported having(...) queries, read by its shaders as name_count() and name_k(i): each
  // a run of QCAP floats at the end of the things buffer, a count and then its things' slots
  const queries = []
  for (const [, m] of all) for (const [n, v] of Object.entries(m)) {
    if (!(v instanceof Query) || !(allIds.has(n + '_k') || allIds.has(n + '_count')) || queries.some((q) => q[0] === n)) continue
    const qi = queries.length, b = `arrayLength(&things_) - ${(qi + 1) * QCAP}u`
    queries.push([n, v])
    accessors.push(`fn ${n}_count() -> u32 { return u32(things_[${b}]); }`)
    accessors.push(`fn ${n}_k(i: u32) -> Thing { if (i >= ${n}_count()) { return Thing(0xffffffffu); } return Thing(u32(things_[${b} + 1u + i])); }`)
  }
  const queryData = new Float32Array(queries.length * QCAP)
  addPool(accessors.filter((a) => !OWN_FUNCTIONS.has(/^fn (\w+)/.exec(a)?.[1])).join('\n'))
  addPool(builtins(slotSize))
  if (!pool.has('Lit')) addPool(DEFAULT_LIT.split('\n')[0])
  if (!pool.has('lit')) addPool(DEFAULT_LIT.split('\n')[1])
  addPool(paintedFn(structFields(pool.get('Lit').text)))
  // surfaces: names as numbers; surface() gives a plain surface until store textures are loaded
  const surfacePaths = new Map() // name -> store path
  for (const [, m] of all) if (m.surfaces && typeof m.surfaces === 'object') for (const [n, p] of Object.entries(m.surfaces)) if (!surfacePaths.has(n)) surfacePaths.set(n, p)
  for (const [n, p] of Object.entries(finishes.surfaces)) if (!surfacePaths.has(n)) surfacePaths.set(n, p)
  const surfaceNames = [...surfacePaths.keys()]
  finishes.surfaceId = new Map(surfaceNames.map((n, i) => [n, i]))
  // (at most eight pictures laid on faces: each is one a shader binds)
  const laidPictures = Object.keys(finishes.textures).filter((n) => !/uint|sint/.test(textureDefs.get(n)?.format || '')).slice(0, 8)
  finishes.textureId = new Map(laidPictures.map((n, i) => [n, i]))
  addPool(`fn meshTexel_(raw: u32, uv: vec2f) -> vec4f { ${laidPictures.map((n, i) => `if (raw == ${i + 1}u) { return textureSampleBias(${n}, repeatSampler, uv${layered(textureDefs.get(n)) ? ', 0u' : ''}, 0.); }`).join(' ')} return vec4f(1.); }`)
  addPool(surfaceNames.map((n, i) => `const ${n}: u32 = ${i}u;`).join('\n'))
  addPool(`fn surface(name: u32, c: VertexOutput, meters: f32) -> Surface { return surfaceAt_(name, c.at, faceView_(c.normal, c.at), meters); }`)
  for (const [n, spec] of textureDefs) {
    const T = wgslTexture(spec), many = layered(spec), whole = !/f32/.test(T), kind = /u32/.test(T) ? 'vec4u' : /i32/.test(T) ? 'vec4i' : 'vec4f', args = many ? 'uv: vec2f, layer: u32' : 'uv: vec2f'
    addPool(`var ${n}: ${T};\nfn ${n}_t(${args}) -> ${kind} { ${whole || unfiltered(spec?.format) ? `let d = vec2f(textureDimensions(${n})); return textureLoad(${n}, vec2i(clamp(uv, vec2f(0.), vec2f(.9999)) * d), ${many ? 'layer, ' : ''}0);` : `return textureSampleLevel(${n}, ${isPicture(spec) ? 'linearSampler' : 'clampSampler'}, uv, ${many ? 'layer, ' : ''}0.);`} }`)
  }

  // ---- game resources: buffers and textures in group 1, by global binding number ------------------------
  const resources = new Map() // name -> { binding, kind: 'storage'|'uniform'|'texture', gpu }
  let nextBinding = 0
  for (const [name, it] of pool) {
    if (it.kind !== 'var') continue
    const m = /^var\s*(?:<\s*(\w+)[^>]*>)?\s*\w+\s*:\s*(.+?);?$/.exec(it.text.replace(/@\w+(\([^)]*\))?\s*/g, '').trim())
    if (!m) continue
    const kind = m[1] === 'storage' ? 'storage' : m[1] === 'uniform' ? 'uniform' : /^texture/.test(m[2]) ? 'texture' : /^sampler/.test(m[2]) ? 'sampler' : null
    if (!kind) continue
    const binding = nextBinding++
    resources.set(name, { binding, kind })
    // (a pass may write it; what draws may only read)
    const writes = kind === 'storage' && /^var\s*<\s*storage\s*,\s*(read_write|write)/.test(it.text.replace(/@\w+(\([^)]*\))?\s*/g, '').trim())
    if (writes) { resources.get(name).write = true; it.text = it.text.replace(/<\s*storage\s*,\s*\w+\s*>/, '<storage, read>') }
    it.text = `@group(1) @binding(${binding}) ${it.text.replace(/@(group|binding)\(\d+\)\s*/g, '')}`
  }
  const arrays = new Map() // typed array -> GPU buffer
  for (const [, m] of all) if (m.buffers && typeof m.buffers === 'object') {
    for (const [n, v] of Object.entries(m.buffers)) {
      const r = resources.get(n)
      if (!r || r.gpu) continue
      let data = typeof v === 'function' ? v(1) : v
      const size = Math.max(16, Math.ceil((typeof data === 'number' ? data : data.byteLength) / 16) * 16)
      r.gpu = device.createBuffer({ size, usage: (r.kind === 'uniform' ? GPUBufferUsage.UNIFORM : GPUBufferUsage.STORAGE) | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC })
      if (ArrayBuffer.isView(data)) { device.queue.writeBuffer(r.gpu, 0, data.buffer, data.byteOffset, data.byteLength & ~3); arrays.set(data, r.gpu) }
    }
  }
  for (const [n, r] of resources) if (!r.gpu && (r.kind === 'storage' || r.kind === 'uniform')) r.gpu = device.createBuffer({ size: 256, usage: (r.kind === 'uniform' ? GPUBufferUsage.UNIFORM : GPUBufferUsage.STORAGE) | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC })
  // the game's gpu.writeBuffer(array, offset, size)
  const gpuWrite = (a, off = 0, size) => {
    const b = arrays.get(a)
    if (!b || !ArrayBuffer.isView(a)) return
    const bytes = Math.min(size === undefined ? a.byteLength : size * a.BYTES_PER_ELEMENT, a.byteLength - off * a.BYTES_PER_ELEMENT, b.size - off * a.BYTES_PER_ELEMENT) & ~3
    if (bytes > 0) device.queue.writeBuffer(b, off * a.BYTES_PER_ELEMENT, a.buffer, a.byteOffset + off * a.BYTES_PER_ELEMENT, bytes)
  }
  if (globalThis.gpu) globalThis.gpu.writeBuffer = gpuWrite
  // gpu.readBuffer(array, offset, size): what the passes wrote, put into the array some frames later
  if (globalThis.gpu) globalThis.gpu.readBuffer = async (a, off = 0, size) => {
    const b = arrays.get(a)
    if (!b || !ArrayBuffer.isView(a)) return a
    const from = off * a.BYTES_PER_ELEMENT & ~3, bytes = Math.min(size === undefined ? a.byteLength - from : size * a.BYTES_PER_ELEMENT, a.byteLength - from, b.size - from) & ~3
    if (bytes <= 0) return a
    const copy = device.createBuffer({ size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), e = device.createCommandEncoder()
    e.copyBufferToBuffer(b, from, copy, 0, bytes); device.queue.submit([e.finish()])
    try { await copy.mapAsync(GPUMapMode.READ); new Uint8Array(a.buffer, a.byteOffset + from, bytes).set(new Uint8Array(copy.getMappedRange())); copy.unmap() } finally { copy.destroy() }
    return a
  }
  const painted = new Map(), targets = new Set(all.flatMap(([, m]) => (Array.isArray(m.passes) ? m.passes : []).map((p) => p.target).filter((t) => typeof t === 'string')))
  const written = new Map() // array -> the texture made of it
  await Promise.all([...textureDefs].map(async ([n, spec]) => { const r = resources.get(n); if (!r) return; const m = await makeTexture(device, targets.has(n) ? { ...spec, target: true } : spec, (e) => report('textures', n + ': ' + e)); r.gpu = m.tex; r.view = m.view; if (targets.has(n) && m.tex?.usage & GPUTextureUsage.RENDER_ATTACHMENT) painted.set(n, { size: [m.tex.width, m.tex.height], format: m.tex.format, view: m.tex.createView({ dimension: '2d', baseMipLevel: 0, mipLevelCount: 1, baseArrayLayer: 0, arrayLayerCount: 1 }) }); r.sample = unfiltered(spec?.format) ? 'unfilterable-float' : /uint/.test(spec?.format || '') ? 'uint' : /sint/.test(spec?.format || '') ? 'sint' : 'float'; if (m.source && ArrayBuffer.isView(m.source)) written.set(m.source, m) }))
  // the game's gpu.writeTexture(array, [x, y, z], [w, h, d]): its texels again, or a part of them
  if (globalThis.gpu) globalThis.gpu.writeTexture = (a, at = [0, 0, 0], size) => {
    const m = written.get(a)
    if (!m) return
    const [w, h, d] = [size?.[0] ?? m.size[0], size?.[1] ?? m.size[1], size?.[2] ?? 1], [x, y, z] = [at[0] || 0, at[1] || 0, at[2] || 0]
    if (x + w > m.size[0] || y + h > m.size[1] || z + d > m.size[2]) return
    device.queue.writeTexture({ texture: m.tex, origin: [x, y, z] }, a, { offset: ((z * m.size[1] + y) * m.size[0] + x) * m.bpp, bytesPerRow: m.size[0] * m.bpp, rowsPerImage: m.size[1] }, [w, h, d])
  }

  // ---- bind groups ---------------------------------------------------------------------------------
  const VF = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT
  const ALL = VF | GPUShaderStage.COMPUTE
  const layout0 = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: ALL, buffer: { type: 'uniform' } },
    { binding: 1, visibility: ALL, buffer: { type: 'read-only-storage' } },
    { binding: 2, visibility: ALL, buffer: { type: 'uniform' } }, // lamps: a uniform, so it takes none of the 8 storage buffers a phone allows a shader
    { binding: 3, visibility: ALL, sampler: {} },
    { binding: 4, visibility: ALL, sampler: {} },
    { binding: 5, visibility: ALL, buffer: { type: 'read-only-storage' } },
    { binding: 6, visibility: ALL, texture: { viewDimension: '2d-array' } },
    { binding: 7, visibility: ALL, texture: { viewDimension: '2d-array' } },
    { binding: 8, visibility: ALL, texture: { viewDimension: '2d-array' } },
    { binding: 9, visibility: ALL, sampler: {} },
    { binding: 10, visibility: ALL, sampler: {} },
    ...(shadows ? [{ binding: 11, visibility: ALL, texture: { sampleType: 'depth' } }, { binding: 12, visibility: ALL, sampler: { type: 'comparison' } }] : []),
  ] })
  let surf = emptySurfaces(device, surfaceNames.length)
  const camBuf = device.createBuffer({ size: CAMERA_FLOATS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  let thingBuf = device.createBuffer({ size: 4096, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST })
  let boneBuf = device.createBuffer({ size: 4096, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST })
  // the glass's size, kept: asked of the page, it lays the whole page out anew
  let glassW = canvasEl.clientWidth, glassH = canvasEl.clientHeight
  new ResizeObserver(() => { glassW = canvasEl.clientWidth; glassH = canvasEl.clientHeight }).observe(canvasEl)
  const lampBuf = device.createBuffer({ size: 141 * 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  const repeatSampler = device.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' })
  const linearSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' }), nearestSampler = device.createSampler({})
  const clampSampler = device.createSampler({ magFilter: 'nearest', minFilter: 'linear' })
  const shadeTex = shadows ? device.createTexture({ size: [SHADE, SHADE], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING }) : null
  const noShade = shadows ? device.createTexture({ size: [1, 1], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING }) : null
  const shadeSampler = shadows ? device.createSampler({ compare: 'less-equal', magFilter: 'linear', minFilter: 'linear' }) : null
  const sunBuf = shadows ? device.createBuffer({ size: CAMERA_FLOATS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }) : null
  let bind0 = null, bindSun = null
  const bindFor = (cam, shade) => device.createBindGroup({ layout: layout0, entries: [{ binding: 0, resource: { buffer: cam } }, { binding: 1, resource: { buffer: thingBuf } }, { binding: 2, resource: { buffer: lampBuf } }, { binding: 3, resource: repeatSampler }, { binding: 4, resource: clampSampler }, { binding: 5, resource: { buffer: boneBuf } }, { binding: 6, resource: surf.color.createView({ dimension: '2d-array' }) }, { binding: 7, resource: surf.normal.createView({ dimension: '2d-array' }) }, { binding: 8, resource: surf.orm.createView({ dimension: '2d-array' }) }, { binding: 9, resource: linearSampler }, { binding: 10, resource: nearestSampler }, ...(shadows ? [{ binding: 11, resource: shade.createView() }, { binding: 12, resource: shadeSampler }] : [])] })
  const makeBind0 = () => { bind0 = bindFor(camBuf, shadeTex); if (shadows) bindSun = bindFor(sunBuf, noShade) }
  makeBind0()
  let looksIn = surfaceNames.length ? null : 0 // how many surfaces came, once they have
  if (surfaceNames.length) loadSurfaces(device, surfaceNames.map((n) => [n, surfacePaths.get(n)]), (m) => report('surfaces', m)).then((s2) => { surf = s2; makeBind0(); looksIn = s2.loaded }, () => { looksIn = 0 })
  // what is alike is made once: many of a game's files share one shader, and a phone takes long over each
  const layouts1 = new Map(), modulesMade = new Map(), pipesMade = new Map()
  let layoutsNamed = 0
  const moduleOf = (code) => { let m = modulesMade.get(code); if (!m) { const module = device.createShaderModule({ code }); modulesMade.set(code, (m = { module, info: module.getCompilationInfo(), id: modulesMade.size })) } return m }
  const pipeOf = (key, make) => { let p = pipesMade.get(key); if (!p) { pipesMade.set(key, (p = make())); p.catch(() => pipesMade.delete(key)) } return p }
  function group1(vars, stages) {
    const used = vars.map((n) => [n, resources.get(n)]).filter(([, r]) => r && r.kind !== 'sampler')
    // a stage may read eight storage buffers on a phone, two of them the porter's: with more than that, each is
    // shown only to the stage that reads it
    const st = stages && (used.filter(([, r]) => r.kind === 'storage').length > 6 || used.filter(([, r]) => r.kind === 'texture').length > 11) ? stages() : null
    const seenBy = (n) => (!st || st.corner.has(n) === st.pixel.has(n) ? VF : st.corner.has(n) ? GPUShaderStage.VERTEX : GPUShaderStage.FRAGMENT)
    const entries = used.map(([n, r]) => ({ binding: r.binding, visibility: seenBy(n), ...(r.kind === 'texture' ? { texture: { viewDimension: r.view?.dimension || '2d', sampleType: r.sample || 'float' } } : { buffer: { type: r.kind === 'uniform' ? 'uniform' : 'read-only-storage' } }) })), key = JSON.stringify(entries)
    let layout = layouts1.get(key)
    if (!layout) { layout = device.createBindGroupLayout({ entries }); layout.id_ = ++layoutsNamed; layouts1.set(key, layout) }
    const group = device.createBindGroup({ layout, entries: used.map(([, r]) => ({ binding: r.binding, resource: r.kind === 'texture' ? r.gpu.createView(r.view) : { buffer: r.gpu } })) })
    return { layout, group }
  }

  // ---- pipelines, one per drawn file ---------------------------------------------------------------------
  // (the walking ring and people's own marks on the glass are drawn by the page: web/main.js)
  const ownGlass = (n, m) => /^(input|avatar)\//.test(n) && /\bfn\s+overlay\s*\(/.test(typeof m.shader === 'string' ? m.shader : '')
  const drawn = all.filter(([n, m]) => !(n === 'avatar/art' && cornered(m)) && (typeof m.mesh === 'function' || typeof m.vertexCount === 'number') && 'schema' in m && n !== 'avatar' && !ownGlass(n, m))
  // people: things with avatar, drawn by the game's avatar/art if it has one, else lib/avatar's own
  const gameArt = mods.get('avatar/art')
  bodyOfArt(null)
  const person = gameArt && cornered(gameArt) ? await import('lib/avatar/person').catch(() => null) : null
  // (how tall the body is that its shaders reckon with: the same one, or a hand and what it holds part)
  if (typeof person?.bodyOf === 'function' && person.TALL > 0) pool.set('avatarTall', { ...pool.get('avatarTall'), name: 'avatarTall', text: `const avatarTall = ${Number(person.TALL).toFixed(4)};` })
  const avatarArt = gameArt && cornered(gameArt) ? ownArt(gameArt, person) : gameArt || voxelLib
  if (world.defs.has('avatar') || true) drawn.push(['avatar', avatarArt])
  // a file with a mesh and no schema, that no other file takes for its own use, is drawn once, where it lies
  const solo = new Set()
  if (mods.has(EMIT)) { solo.add(EMIT); drawn.push([EMIT, emitPart]) }
  const SPOKEN = /^(land|light|geometry|avatar|fx|water|portal|sky|sound|people)\//
  for (const [n, m] of all) if (n !== EMIT && !('schema' in m) && !imported.includes(n) && !SPOKEN.test(n) && typeof m.shader === 'string' && (typeof m.mesh === 'function' || typeof m.vertexCount === 'number') && !ownGlass(n, m) && !m.passes) {
    solo.add(n); drawn.push([n, m])
  }
  // a mesh made cube by cube round the camera: mesh(m, lod, chunk)
  const chunked = new Set(drawn.filter(([n, m]) => n !== EMIT && typeof m.mesh === 'function' && (m.chunkSize > 0 || (solo.has(n) && m.mesh.length > 2))).map(([n]) => n)), cubes = new Map()
  let cubesMade = 0
  function cubesOf(name, mod, part, space, eye, sides, fw) {
    const D = mod.chunkSize > 0 ? mod.chunkSize : 32, far = Math.max(1, Math.min(6, Math.ceil((160 * (mod.lodBias || 1)) / D))), c = eye.map((v) => Math.floor(v / D)), out = []
    for (let ring = 0; ring <= far; ring++) for (let i = -ring; i <= ring; i++) for (let k = -ring; k <= ring; k++) for (let j = -Math.min(ring, 2); j <= Math.min(ring, 2); j++) {
      if (Math.max(Math.abs(i), Math.abs(k), Math.abs(j)) !== ring) continue
      const x = (c[0] + i) * D, y = (c[1] + j) * D, z = (c[2] + k) * D, key = name + '|' + space + '|' + x + '|' + y + '|' + z
      let m = cubes.get(key)
      if (m === undefined) {
        if (cubesMade >= 4) continue
        cubesMade++; m = null
        try {
          const built = buildMesh(mod.mesh, { space, x, y, z, size: D }, Math.max(0, ring - 2))
          if (built) {
            const arr = pack(built, part), step = part.isStd ? STRIDE : part.pk.stride / 4, f = arr instanceof Float32Array ? arr : new Float32Array(arr.buffer, arr.byteOffset, arr.byteLength >> 2)
            for (let q = 0; q < f.length; q += step) { f[q] += x; f[q + 1] += y; f[q + 2] += z }
            m = upload(arr, part)
          }
        } catch (e) { report(name, 'mesh: ' + e.message) }
        cubes.set(key, m)
      }
      if (!m) continue
      const d = [x + D / 2 - eye[0], y + D / 2 - eye[1], z + D / 2 - eye[2]]
      if (d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2] < -D || sides.some(([a, b, e]) => d[0] * a + d[1] * b + d[2] * e > D)) continue
      out.push(m)
    }
    if (cubes.size > 4000) for (const [k, m] of cubes) { const p = k.split('|'); if (Math.hypot(p[2] - eye[0], p[4] - eye[2]) > D * (far + 3)) { m?.buf?.destroy?.(); m?.index?.destroy?.(); cubes.delete(k) } }
    return out
  }
  const artSees = typeof gameArt?.shader === 'string' && /\bcamera\s*\.\s*thing\b/.test(gameArt.shader)
  const parts = new Map() // file -> part
  const stubbed = new Set() // names no file or library defines, given a zero
  const swapped = new Set() // the porter's own functions the game's library stands in for
  const materialText = fixText(material())
  // indexBuffer: a buffer of the game's says which corner each corner is
  const cornersOf = (mod, count) => { const b = mod.indexBuffer, n = Array.isArray(b) ? b[0] : b; return typeof n === 'string' && count && pool.has(n) ? `u32(${n}[${Number(Array.isArray(b) ? b[1] : 0) || 0}u + inst.y * ${count}u + vi])` : '' }
  // a name nothing gives, given a zero, takes whatever it is called with. true when the error was of that kind
  const stubTakes = new Map(), asked = new Set()
  // (the values a line asks about with && or ||)
  const noteAsked = (e, code) => { for (const m of (code.split('\n')[e.lineNum - 1] || '').matchAll(/(?:(?:&&|\|\||[(!])\s*)([A-Za-z_]\w*)\s*(?=&&|\|\||\))|(?:&&|\|\|)\s*([A-Za-z_]\w*)\s*[;)]/g)) asked.add(m[1] || m[2]); return true }
  const stubGives = new Map()
  const layStub = (n) => { const takes = stubTakes.get(n) || ['Thing'], gives = stubGives.get(n) || 'f32', same = takes.indexOf(gives); for (const it of topLevel(`fn ${n}(${takes.map((t, i) => `a${i}: ${t}`).join(', ')}) -> ${gives} { return ${same >= 0 && gives !== 'f32' ? 'a' + same : gives + '()'}; }`)) pool.set(it.name, it) }
  function stubFits(said, e, code) {
    const n = /in call to '(\w+)'/.exec(said)?.[1]
    // a function no file gives, its answer wanted as a colour: the colour it was handed comes back as it was
    const want = /expected '(vec[234]<f32>)', got 'f32'/.exec(said)
    if (want && !(n && stubbed.has(n)) && e) {
      const at = /^\s*(\w+)\s*\(/.exec((code.split('\n')[e.lineNum - 1] || '').slice(Math.max(0, e.linePos - 1)))?.[1]
      if (at && stubbed.has(at) && pool.get(at)?.kind === 'fn' && stubGives.get(at) !== want[1]) { stubGives.set(at, want[1]); layStub(at); return true }
    }
    if (n && stubbed.has(n) && pool.get(n)?.kind === 'fn') {
      const T = { f32: 'f32', i32: 'i32', u32: 'u32', bool: 'bool' }, takes = stubTakes.get(n) || ['Thing']
      const wrong = /type mismatch for argument (\d+) in call to '\w+', expected '[^']+', got '([^']+)'/.exec(said), more = /too many arguments in call to '\w+', expected \d+, got (\d+)/.exec(said)
      if (wrong) { const i = +wrong[1] - 1, t = T[wrong[2]] || (/^(vec[234]<[fiu]32>|mat\dx\d<f32>|[A-Z]\w*)$/.test(wrong[2]) ? wrong[2] : /^abstract-int/.test(wrong[2]) ? 'i32' : 'f32'); if (takes[i] === t) return false; takes[i] = t }
      else if (more) while (takes.length < +more[1]) takes.push('f32')
      else return false
      stubTakes.set(n, takes)
      layStub(n)
      return true
    }
    // the same inside one of the language's own: mix(nobodys(colour), colour, t)
    const mixed = /no matching call to '\w+\([^']*?(vec[234]<f32>)/.exec(said) || /no matching (?:overload for )?(?:operator|call)[^\n]*?(vec[234]<f32>)/.exec(said)
    if (mixed && e) {
      let any = false
      for (const m of (code.split('\n')[e.lineNum - 1] || '').slice(Math.max(0, e.linePos - 1)).matchAll(/(\w+)\s*\(/g)) if (stubbed.has(m[1]) && pool.get(m[1])?.kind === 'fn' && (stubTakes.get(m[1]) || [])[0] === mixed[1] && !stubGives.has(m[1])) { stubGives.set(m[1], mixed[1]); layStub(m[1]); any = true }
      if (any) return true
    }
    // a value no file gives, asked whether it is so: it isn't
    if (/operator (&&|\|\||!) ?\(/.test(said) || /operator ?(&&|\|\|)/.test(said)) { let any = false; for (const v of stubbed) { const it = pool.get(v); if (it && it.kind !== 'fn' && / = 0\.;/.test(it.text) && asked.has(v)) { for (const q of topLevel(`const ${v} = false;`)) pool.set(q.name, q); any = true } } return any }
    return false
  }
  // a line said loosely put strictly, where it lives: the text given, or a shared item. the text, or null
  function mend(e, said, code, text) {
    const line = code.split('\n')[e.lineNum - 1] || ''
    const to = mendLine(line, said, Math.max(0, (e.linePos || 1) - 1), (n, from, all) => restOf(pool.get(n)?.text || (code.match(new RegExp('struct\\s+' + n + '\\s*\\{[^}]*\\}')) || [''])[0], from, all))
    if (!to || to === line) return null
    // (a file's own names are changed as it is composed, so only the stretch that differs has to be found)
    let a = 0; while (a < line.length && line[a] === to[a]) a++
    let b = 0; while (b < line.length - a && b < to.length - a && line[line.length - 1 - b] === to[to.length - 1 - b]) b++
    const tryOn = (t) => {
      if (t.includes(line.trim())) return t.replace(line.trim(), () => to.trim())
      for (const pad of [60, 30, 15]) { const l = Math.max(0, a - pad), r = Math.min(line.length, line.length - b + pad), from = line.slice(l, r), i = t.indexOf(from); if (from.length > 8 && i >= 0 && t.indexOf(from, i + 1) < 0) return t.slice(0, i) + to.slice(l, to.length - (line.length - r)) + t.slice(i + from.length) }
      return null
    }
    const own = tryOn(text)
    if (own !== null) return own
    for (const it of pool.values()) { const t = tryOn(it.text); if (t !== null) { it.text = t; return text } }
    for (const it of pool.values()) if (it.text.includes(to.trim())) return text // (another pass, compiled at the same time, mended it)
    return null
  }
  async function makePipeline(name, mod, shaderText, fallback, tries) {
    if (globalThis.__porter) globalThis.__porter.making = (globalThis.__porter.making || 0) + 1
    const isStd = !mod.attributes || mod.attributes === LIB_ATTRS || JSON.stringify(mod.attributes) === JSON.stringify(LIB_ATTRS)
    const vertexCount = typeof mod.vertexCount === 'number' && typeof mod.mesh !== 'function' ? mod.vertexCount : 0
    const layout = vertexCount ? [] : isStd ? STD_LAYOUT : Object.entries(mod.attributes).map(([n, f]) => ({ name: unreserved(n), format: f }))
    const composed = composeModule({ shaderText, pool, layout, vertexCount, placed: !!mod.placed, screen: !!mod.screen, corners: cornersOf(mod, vertexCount) }), vars = composed.vars
    // a slope (dpdx) asked for under an 'if' is allowed, as the game's own compiler allowed it
    const code = 'diagnostic(off, derivative_uniformity);\n' + composed.code
    const made = moduleOf(code), module = made.module
    if (/[?&]gpudebug\b/.test(globalThis.location?.search || '')) console.log('porter storage ' + name + ' ' + (code.match(/var<storage/g) || []).length)
    const info = await made.info
    const errs = info.messages.filter((m) => m.type === 'error')
    // fixes for what the game's own compiler allowed: '!x' on a number means x == 0; a name no
    // file defines gets a zero. Each fix is applied where the line lives: the file or a shared item.
    if (errs.length && (tries || 0) < 120) { // (Safari tells one error a compile, so as many tries as there are fixes)
      const mended = new Set()
      let text = shaderText, fixedAny = false
      for (const e of errs) {
        const said = saidAs(e, code)
        const miss = /(?:unresolved (?:call target|value|identifier|function)|undeclared identifier|use of undeclared function) '(\w+)'/.exec(said)?.[1]
        if (miss) {
          // a value no file defines: a frame's question (isEye, isDepth_) is no; any other value, zero
          const value = /unresolved value/.test(said)
          if (!pool.has(miss) && !fromLibrary(miss) && looseConsts.has(miss)) addPool(looseConsts.get(miss))
          else if (!pool.has(miss) && !fromLibrary(miss)) { stubbed.add(miss); addPool(value ? `const ${miss} = ${/^is[A-Z]/.test(miss) ? 'false' : '0.'};` : `fn ${miss}(k: Thing) -> f32 { return 0.; }`) }
          fixedAny = true; continue
        }
        if (noteAsked(e, code) && stubFits(said, e, code)) { fixedAny = true; continue }
        // (each error tells its place in the line as it was, so one mend a line)
        if (!mended.has(e.lineNum)) { const t = mend(e, said, code, text); if (t !== null) { mended.add(e.lineNum); text = t; fixedAny = true; continue } }
        // a call that does not fit the porter's own function of that name, where the game's ejected library
        // has its own: the library's is the one the game was written for
        const unfit = /(?:type mismatch for argument \d+ in call to|too (?:many|few) arguments in call to) '(\w+)'/.exec(said)
        if (unfit && libPool.has(unfit[1]) && pool.get(unfit[1])?.text !== libPool.get(unfit[1]).text && !swapped.has(unfit[1])) {
          swapped.add(unfit[1]); pool.delete(unfit[1]); fromLibrary(unfit[1]); fixedAny = true; continue
        }
        // a name no file defines, called with more than the thing: its zero takes numbers after it
        const more = /too many arguments in call to '(\w+)', expected 1, got (\d+)/.exec(said)
        if (more && stubbed.has(more[1])) {
          const extra = Array.from({ length: Number(more[2]) - 1 }, (_, i) => `, a${i}: u32`).join('')
          for (const it of topLevel(`fn ${more[1]}(k: Thing${extra}) -> f32 { return 0.; }`)) pool.set(it.name, it)
          fixedAny = true; continue
        }
        // something written on the corner that its struct doesn't name: a field more, of the kind it is given
        const lost = /struct member (\w+) not found|no (?:member|field)(?: named)? '?(\w+)/.exec(said), kept = lost && (lost[1] || lost[2])
        const gives = kept && new RegExp('\\b\\w+\\.' + kept + '\\s*=\\s*(vec[234]f\\b|vec[234]\\b)?').exec(text)
        if (gives && !new RegExp('struct\\s+VertexOutput\\s*\\{[^}]*\\b' + kept + '\\s*:').test(text)) {
          const kind = gives[1] ? gives[1].replace(/f?$/, 'f') : 'f32', has = /struct\s+VertexOutput\s*\{/.exec(text)
          text = has ? text.slice(0, has.index + has[0].length) + ` ${kept}: ${kind},` + text.slice(has.index + has[0].length) : `struct VertexOutput { at: vec3f, ${kept}: ${kind} }\n` + text
          fixedAny = true; continue
        }
        // a vec3 returned where a vec4 is wanted: the colour, opaque
        if (/returned 'vec3<f32>', expected 'vec4<f32>'/.test(said)) {
          const line = code.split('\n')[e.lineNum - 1] || ''
          const m = /return\s+([^;]+);/.exec(line.slice(Math.max(0, e.linePos - 1))) || /return\s+([^;]+);/.exec(line)
          if (m) {
            const to = `return vec4f(${m[1]}, 1.);`
            if (text.includes(m[0])) { text = text.replace(m[0], to); fixedAny = true; continue }
            for (const it of pool.values()) if (it.text.includes(m[0])) { it.text = it.text.replace(m[0], to); fixedAny = true; break }
            continue
          }
        }
        const nf = /operator ?! ?\((f32|i32|u32)\)/.exec(said) // Chrome: 'operator ! (f32)', Safari: 'operator !(f32)'
        if (nf) {
          const line = code.split('\n')[e.lineNum - 1] || ''
          const m = /^!\s*([A-Za-z_][\w.]*)/.exec(line.slice(e.linePos - 1)) || /!\s*([A-Za-z_][\w.]*)/.exec(line)
          if (!m) continue
          const zero = nf[1] === 'i32' ? '0' : nf[1] === 'u32' ? '0u' : '0.'
          const from = line.trim(), to = line.replace(m[0], `(${m[1]}==${zero})`).trim()
          if (text.includes(from)) { text = text.replace(from, to); fixedAny = true; continue }
          for (const it of pool.values()) if (it.text.includes(from)) { it.text = it.text.replace(from, to); fixedAny = true; break }
        }
      }
      if (fixedAny) { return makePipeline(name, mod, text, fallback, (tries || 0) + 1) }
    }
    if (errs.length) {
      const e = errs[0]
      const line = code.split('\n')[e.lineNum - 1] || ''
      throw new Error(`${e.message.split('\n')[0]} @ ${line.slice(Math.max(0, e.linePos - 70), e.linePos + 110).trim()}`)
    }
    const g1 = group1(vars, composed.stages)
    const P = mod.pipeline || {}
    const blend = P.blend
    const floats = vertexCount ? 0 : 3 + layout.reduce((s, a) => s + formatComponents(a.format), 0)
    const pk = vertexCount || isStd ? null : packing(layout)
    const attrs = vertexCount ? [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] : isStd ? SMALL_AT.map(([format, offset], i) => ({ shaderLocation: i, offset, format })) : [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, ...pk.at.map((a, i) => ({ shaderLocation: i + 1, offset: a.off, format: a.format }))]
    if (vertexCount) layout.forEach((a, i) => attrs.push({ shaderLocation: i + 1, offset: 0, format: wide(a.format) }))
    const corners = [{ arrayStride: vertexCount ? 0 : isStd ? SMALL_CORNER : pk.stride, attributes: attrs }, { arrayStride: 8, stepMode: 'instance', attributes: [{ shaderLocation: 15, offset: 0, format: 'uint32x2' }] }, ...(mod.placed ? [{ arrayStride: 48, stepMode: 'instance', attributes: [12, 13, 14].map((l, i) => ({ shaderLocation: l, offset: i * 16, format: 'float32x4' })) }] : [])]
    const alike = made.id + '|' + g1.layout.id_ + '|' + JSON.stringify([corners, mod.screen ? [format, blend || OVER] : blend || 0, P.topology, P.cullMode, !!mod.screen, P.depthWriteEnabled ?? !blend, P.depthCompare])
    const pipeline = await pipeOf(alike, () => device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout0, g1.layout] }),
      vertex: { module, entryPoint: 'vs_', buffers: corners },
      fragment: { module, entryPoint: 'fs_', targets: [mod.screen ? { format, blend: blend || OVER } : { format: HDR, ...(blend ? { blend } : {}) }] },
      primitive: { topology: P.topology || 'triangle-list', cullMode: P.cullMode || 'none' },
      ...(mod.screen ? {} : { depthStencil: { format: 'depth24plus', depthWriteEnabled: P.depthWriteEnabled ?? !blend, depthCompare: P.depthCompare || 'less' } }),
    }))
    // the same shape told as depth alone, for the sun's picture; what gives light or blends throws none
    const shade = shadows && !blend && !mod.screen && P.depthCompare !== 'always' && P.depthWriteEnabled !== false && (!P.topology || P.topology === 'triangle-list') ? () => pipeOf('sun|' + !!composed.cuts + alike, () => device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout0, g1.layout] }),
      vertex: { module, entryPoint: 'vs_', buffers: corners },
      ...(composed.cuts ? { fragment: { module, entryPoint: 'ks_', targets: [] } } : {}),
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: phone ? 1 : 2 },
    })).catch((e) => { console.warn(`porter: ${name} throws no shadow: ${String(e?.message || e).slice(0, 400)}`); return null }) : null
    // (a phone makes these later, one at a time and only of what it draws: all at once with the rest is more than it may hold)
    // (its people's are begun at once, and waited for by nothing)
    const made1 = { pipeline, shade: shade && !phone ? await shade() : null, shadeLater: phone && name !== 'avatar' ? shade : null, group1: g1.group, isStd, aired: composed.aired, once: (!P.topology || P.topology === 'triangle-list') && (composed.code.match(/\.vertexIndex\b/g) || []).length < 2, layout, floats, pk, vertexCount, blend: !!blend, fallback }
    if (phone && shade && name === 'avatar') shade().then((q) => { made1.shade = q })
    return made1
  }
  const OVER = { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' } }
  const glass = new Map() // files with an overlay -> what draws it on the screen
  async function prepareGlass(name, mod) {
    try { glass.set(name, await makePipeline(name, { ...mod, screen: true }, fixText(srcOf(mod)), false)) } catch (e) { report(name, 'overlay: ' + e.message.slice(0, 300)) }
  }
  async function prepare(name, mod) {
    if (/\bfn\s+overlay\s*\(/.test(srcOf(mod)) && !mod.instead) { await prepareGlass(name, mod); if (!/\bfn\s+fragment\s*\(/.test(srcOf(mod))) { parts.set(name, null); return } }
    const own = srcOf(mod)
    try { parts.set(name, await makePipeline(name, mod, own ? fixText(own) : materialText, false)) } catch (e) {
      report(name, 'shader: ' + e.message.slice(0, 400))
      if (mod.instead) { const i = drawn.findIndex(([n]) => n === name); if (i >= 0) drawn[i] = [name, mod.instead]; return prepare(name, mod.instead) }
      if (mod.vertexCount && typeof mod.mesh !== 'function') { parts.set(name, null); return }
      try { parts.set(name, await makePipeline(name, { ...mod, attributes: LIB_ATTRS }, materialText, true)) } catch (e2) { report(name, 'fallback: ' + e2.message.slice(0, 300)); parts.set(name, null) }
    }
  }
  // ?gpudebug: build the pipelines one at a time and say each, to find one that loses the device
  const serial = typeof location !== 'undefined' && /[?&]gpudebug\b/.test(location.search)
  // Otherwise a few at a time: fifty pipelines compiled at once can take more memory than a phone's GPU
  // process may have, and losing it blacks out the whole view.
  let preparedN = 0
  // A phone makes first what stands about the eye, so the game opens soon and with little held; the rest follows by
  // one at a time while it is played, at once for what comes near.
  const NEAR_EYE = 140, later = new Map(), about = (n, m, space, at) => {
    for (const t of having(m.of || n)) {
      const a = t.at
      if (!a || typeof a[0] === 'object' || typeof a[1] !== 'number') return true
      if (a[0] === space && Math.hypot(a[1] - at[1], a[2] - at[2], a[3] - at[3]) < NEAR_EYE) return true
    }
    return false
  }
  const eyeFirst = phone && !serial ? findCamera(null)?.at : null, eyeAt = eyeFirst && typeof eyeFirst[0] === 'number' && typeof eyeFirst[1] === 'number' ? [...eyeFirst] : null
  function putOff(n, m) {
    if (!eyeAt || n === EMIT || solo.has(n) || !('schema' in m || m.of) || /\bfn\s+overlay\s*\(/.test(srcOf(m)) || about(n, m, eyeAt[0], eyeAt)) return false
    later.set(n, m); return true
  }
  let idle = true, laterBusy = false, laterAt = 0, laterTurn = 0, pressing = 0
  function makeLater(space, at, held) {
    if (!later.size && !shadeWanted.size) return
    // (what has come near is asked after by turns, a few files a picture)
    const names = [...later.keys()], eye = [space, at[0], at[1], at[2]]
    let next = null
    if (held || !laterBusy) for (let i = 0; i < (held ? names.length : Math.min(6, names.length)); i++) { const n = names[laterTurn++ % names.length]; if (about(n, later.get(n), space, eye)) { next = n; break } }
    pressing = next || (laterBusy && held) ? 1 : 0
    if (laterBusy) return
    const now = performance.now()
    let work = null
    if (next) { const m = later.get(next); later.delete(next); work = prepare(next, m) }
    else if (held || !idle) return // (while someone plays, nothing is made but what is near: each one made is a halt in the picture)
    else if (now - laterAt > 60 && names.length) { const n = names[0], m = later.get(n); later.delete(n); work = prepare(n, m) }
    else if (now - laterAt > 60 && shadeWanted.size) { const p = shadeWanted.values().next().value, make = p.shadeLater; shadeWanted.delete(p); p.shadeLater = null; work = make().then((q) => { p.shade = q }) }
    if (!work) return
    laterBusy = true
    work.catch((e) => report('later', String(e?.message || e).slice(0, 200))).finally(() => { laterBusy = false; laterAt = performance.now() })
  }
  const shadeWanted = new Set()
  const ready = serial ? (async () => { for (const [n, m] of drawn) { console.log('porter render: building ' + n); await prepare(n, m); await device.queue.onSubmittedWorkDone() } })()
    : (async () => { const queue = drawn.filter(([n, m]) => !putOff(n, m)); const many = queue.length; await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) { const [n, m] = queue.shift(); await prepare(n, m); onProgress(++preparedN / many) } })) })()

  // land, drawn with the lib/mesh material
  const land = mods.get('land/ground')
  let landPart = null
  // a land of three dimensions, or one with a paint of its own, is drawn by ./land.js; the plain columns as below
  const land3 = gameLand && gameLand.mod === land && (!gameLand.plain || (typeof land.shader === 'string' && gameLand.smooth)) ? createLandDrawing({ device, land: gameLand }) : null
  const landOwn = land3 ? landText(land, gameLand.names, (n) => surfaceNames.indexOf(n)) : null
  if (landOwn) addPool(fixText(landOwn.shared))
  const land3Ready = land3 ? makePipeline('land/ground', { attributes: LIB_ATTRS }, fixText(srcOf({ shader: landOwn.text })), false).catch((e) => { report('land/ground', 'shader: ' + e.message.slice(0, 400)); return makePipeline('land/ground', { attributes: LIB_ATTRS }, fixText(landText({ ...land, shader: '' }, gameLand.names).text), true) }).then((p) => (landPart = p)).catch((e) => report('land/ground', e.message)) : null
  const landReady = land3 ? land3Ready : land?.column ? makePipeline('land/ground', { attributes: LIB_ATTRS }, fixText(LAND_SHADER), false).then((p) => (landPart = p)).catch((e) => report('land/ground', e.message)) : null

  // what stands on the land: geometry/scatter.js, each layer's meshes made once
  let scatterPart = null, scattered = null
  const growing = mods.get('geometry/scatter')?.scatter
  const scatterReady = growing && typeof growing === 'object' && gameLand ? (addPool(scatterText(gameLand.names.length ? null : land?.dye, 0.35)), makePipeline)('geometry/scatter', { attributes: LIB_ATTRS, placed: true }, fixText(scatterText(gameLand.names.length ? null : land?.dye, 0.35)), false).then((p) => {
    const layers = []
    for (const [name, spec] of Object.entries(growing)) {
      const meshes = []
      for (const f of Array.isArray(spec?.mesh) && typeof spec.mesh[0] !== 'string' ? spec.mesh : [spec?.mesh]) {
        if (typeof f !== 'function') continue
        try {
          const a = buildMesh((m) => f(m.builder, 0), undefined, 0)?.std
          if (!a) continue
          let reach = 0.02; for (let i = 0; i < a.length; i += STRIDE) reach = Math.max(reach, Math.abs(a[i]), Math.abs(a[i + 1]), Math.abs(a[i + 2]))
          meshes.push({ buf: toCard(small(a), GPUBufferUsage.VERTEX), count: a.length / STRIDE, reach })
        } catch (e) { report('geometry/scatter', name + ': ' + e.message) }
      }
      if (meshes.length) layers.push({ name, spec, meshes })
    }
    if (layers.length) { scatterPart = p; scattered = createScatter({ device, layers, hides: (space, x, y, z) => { const h = raycast([space, x, y + 2.5, z], [0, -1, 0], 2.6); return !!h?.thing } }) }
  }).catch((e) => report('geometry/scatter', e.message)) : null

  let passes = null, farsight = null, seenTo = Infinity
  makeFarsight({ device, pool, resources, layout0 }).then((f) => { farsight = f }, () => {})
  if (all.some(([, m]) => Array.isArray(m.passes))) makePasses({ device, all, pool, resources, layout0, textures: painted, report }).then((p) => { passes = p; stats.passes = p.count; for (const [f, l] of p.left) console.warn('porter: a pass not made: ' + f + ' ' + l) }).catch((e) => report('passes', e.message))

  // sky and post: fullscreen passes made from the game's fn sky, fn post and fn tonemap
  const hasFn = (n) => pool.get(n)?.kind === 'fn'
  async function fullscreen(body, target, extraGroup, plain, tries = 0) {
    const VI = 'struct VertexInput { at: vec3f }\nstruct VertexOutput { at: vec3f, normal: vec3f, thing: Thing, pixel: vec4f, frontFacing: bool, instanceIndex: u32 }'
    const vsText = `@vertex fn vs_(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(fullscreen(i).xy, 1., 1.); }`
    const deps = closure(body + vsText, pool)
    const vars = deps.filter((d) => d.kind === 'var').map((d) => d.name)
    const code = [PRELUDE, VI, deps.map((d) => d.text).join('\n'), extraGroup ? '@group(2) @binding(0) var hdr_: texture_2d<f32>;' : '', vsText, body].join('\n')
    const module = device.createShaderModule({ code })
    const errs = (await module.getCompilationInfo()).messages.filter((m) => m.type === 'error')
    if (errs.length && tries < 60) {
      let text = body, fixed = false
      const mended = new Set()
      for (const e of errs) {
        const said = saidAs(e, code), miss = /(?:unresolved (?:call target|value|identifier|function)|undeclared identifier|use of undeclared function) '(\w+)'/.exec(said)?.[1]
        if (miss) {
          if (pool.has(miss) || fromLibrary(miss)) { fixed = true; continue }
          if (looseConsts.has(miss)) { addPool(looseConsts.get(miss)); fixed = true; continue }
          if (/unresolved value/.test(said)) { stubbed.add(miss); addPool(`const ${miss} = ${/^is[A-Z]/.test(miss) ? 'false' : '0.'};`); fixed = true }
          continue
        }
        if (noteAsked(e, code) && stubFits(said, e, code)) { fixed = true; continue }
        if (mended.has(e.lineNum)) continue
        const t = mend(e, said, code, text)
        if (t !== null) { mended.add(e.lineNum); text = t; fixed = true }
      }
      if (fixed) return fullscreen(text, target, extraGroup, plain, tries + 1)
    }
    if (errs.length) throw new Error(errs[0].message.split('\n')[0] + ' @ ' + (code.split('\n')[errs[0].lineNum - 1] || '').slice(Math.max(0, errs[0].linePos - 70), errs[0].linePos + 110).trim())
    const g1 = group1(vars)
    const layouts = [layout0, g1.layout]
    let g2l = null
    if (extraGroup) { g2l = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } }] }); layouts.push(g2l) }
    const pipeline = await device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: layouts }),
      vertex: { module, entryPoint: 'vs_' },
      fragment: { module, entryPoint: 'fs_', targets: [{ format: target }] },
      primitive: { topology: 'triangle-list' },
      ...(extraGroup || plain ? {} : { depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less-equal' } }),
    })
    return { pipeline, group1: g1.group, g2l }
  }
  let skyPart = null, postPart = null
  const skyBody = `@fragment fn fs_(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let uv = p.xy / camera.resolution; let ndc = vec2f(uv.x * 2. - 1., 1. - uv.y * 2.);
  let w = camera.inverse * vec4f(ndc, 1., 1.); let dir = normalize(w.xyz / w.w - camera.at);
  return vec4f(${hasFn('sky') ? 'sky(dir)' : 'mix(vec3f(.05, .06, .08), vec3f(.25, .35, .5), clamp(dir.y * .5 + .5, 0., 1.))'}, 1.);
}`
  const enc = (x) => `select(1.055 * pow(${x}, vec3f(1. / 2.4)) - .055, ${x} * 12.92, ${x} <= vec3f(.0031308))`
  const postBody = `@fragment fn fs_(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let uv = p.xy / camera.resolution;
  var c = textureLoad(hdr_, vec2i(p.xy), 0).rgb;
  ${hasFn('post') ? 'c = post(c, uv);' : ''}
  ${hasFn('tonemap') ? 'c = tonemap(c);' : ''}
  let s = clamp(c, vec3f(0.), vec3f(1.));
  return vec4f(${enc('s')}, 1.);
}`
  const fsReady = Promise.all([
    fullscreen(skyBody, HDR, false).then((p) => (skyPart = p)).catch((e) => report('sky', e.message.slice(0, 300))),
    fullscreen(postBody, format, true).then((p) => (postPart = p)).catch((e) => report('post', e.message.slice(0, 300))),
  ])

  // the sky's light, gathered: six ways, each the light of the half of the sky it faces
  const skyFrom = hasFn('environment') ? 'environment' : hasFn('sky') ? 'sky' : null
  let gather = null
  if (skyFrom) {
    const g = { every: 0, busy: false, tex: device.createTexture({ size: [6, 1], format: HDR, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC }), buf: device.createBuffer({ size: 256, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }) }
    fullscreen(`@fragment fn fs_(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let i = u32(p.x); let s = select(-1., 1., i % 2u == 0u);
  let n = select(select(vec3f(0., 0., s), vec3f(0., s, 0.), i < 4u), vec3f(s, 0., 0.), i < 2u);
  let u = select(vec3f(1., 0., 0.), vec3f(0., 1., 0.), i < 2u); let v = cross(n, u);
  var sum = vec3f(0.);
  for (var k = 0u; k < 96u; k++) {
    let r2 = (f32(k) + .5) / 96.; let a = f32(k) * 2.399963; let r = sqrt(r2);
    let d = u * (r * cos(a)) + v * (r * sin(a)) + n * sqrt(1. - r2);
    sum += clamp(${skyFrom}(d), vec3f(0.), vec3f(4.));
  }
  return vec4f(sum / 96., 1.);
}`, HDR, false, true).then((p) => { g.part = p; gather = g }).catch((e) => report('sky light', e.message.slice(0, 300)))
  }
  const half = (h) => { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023; return s * (e === 0 ? f * 2 ** -24 : e === 31 ? 65504 : (1 + f / 1024) * 2 ** (e - 15)) }
  function gatherSky(encd) {
    if (!gather || gather.busy || gather.every-- > 0) return
    gather.busy = true; gather.every = 45
    const pass = encd.beginRenderPass({ colorAttachments: [{ view: gather.tex.createView(), loadOp: 'clear', storeOp: 'store' }] })
    pass.setPipeline(gather.part.pipeline); pass.setBindGroup(0, bind0); pass.setBindGroup(1, gather.part.group1); pass.draw(3); pass.end()
    encd.copyTextureToBuffer({ texture: gather.tex }, { buffer: gather.buf, bytesPerRow: 256 }, [6, 1])
    return () => gather.buf.mapAsync(GPUMapMode.READ).then(() => {
      const h = new Uint16Array(gather.buf.getMappedRange()), f = new Float32Array(24)
      for (let i = 0; i < 24; i++) f[i] = half(h[i])
      for (let i = 0; i < 6; i++) f[i * 4 + 3] = 1
      gather.buf.unmap(); gather.busy = false
      device.queue.writeBuffer(lampBuf, 130 * 16, f); stats.sky = [...f].map((x) => +x.toFixed(3))
    }).catch(() => {})
  }

  // ---- meshes, cached by the property values each mesh() read ---------------------------------------
  const meshes = new Map(), alike = new Map() /* what a shape is -> the one kept of it */, readsOf = new Map(), failed = new Set()
  const solidTris = new Map() // mesh key -> its triangles' corners, for physics (NONE: it draws nothing)
  const NONE = new Float32Array(0)
  const trisOf = (a) => { const n = a.length / STRIDE, tri = new Float32Array(n * 3); for (let i = 0; i < n; i++) { tri[i * 3] = a[i * STRIDE]; tri[i * 3 + 1] = a[i * STRIDE + 1]; tri[i * 3 + 2] = a[i * STRIDE + 2] } return tri }
  function toCard(bytes, usage) {
    const buf = device.createBuffer({ size: Math.max(16, Math.ceil(bytes.byteLength / 4) * 4), usage: usage | GPUBufferUsage.COPY_DST }), whole = bytes.byteLength & ~3
    device.queue.writeBuffer(buf, 0, bytes.buffer, bytes.byteOffset, whole)
    if (whole < bytes.byteLength) { const last = new Uint8Array(4); last.set(new Uint8Array(bytes.buffer, bytes.byteOffset + whole, bytes.byteLength - whole)); device.queue.writeBuffer(buf, whole, last) }
    return buf
  }
  const laidOut = ({ verts, index }, count) => ({ buf: toCard(verts, GPUBufferUsage.VERTEX), count, ...(index ? { index: toCard(index, GPUBufferUsage.INDEX), indexFormat: index.BYTES_PER_ELEMENT === 2 ? 'uint16' : 'uint32' } : {}) })
  // a shape's corners, as they were made for a part, on the card
  function upload(arr, part) { const st = part.isStd ? STRIDE * 4 : part.pk.stride; return laidOut(lying(arr, st, part.isStd, part.once), arr.byteLength / st) }
  const drop = (m) => { m.gone = true; m.buf?.destroy(); m.index?.destroy(); for (const l of new Set((m.finer || []).map((x) => x[1]))) if (l !== m) { l.buf.destroy(); l.index?.destroy() } }
  // a thing inside a read (the body a place rides, say) keys as which thing it is, not as all it holds (it holds itself)
  const thingIds = new WeakMap()
  let thingsNamed = 0
  const thingAsId = (k, x) => {
    if (!x || typeof x !== 'object' || Array.isArray(x) || !x.__self) return x
    let i = thingIds.get(x.__self)
    if (i === undefined) thingIds.set(x.__self, (i = ++thingsNamed))
    return '@' + i
  }
  const keyOf = (name, t, reads) => {
    let k = name
    for (const r of reads) { const [a, b] = r.split('\u0000'); const v = b === undefined ? t[a] : t[a]?.[b]; k += '|' + (v && typeof v === 'object' ? JSON.stringify(v, thingAsId) : v) }
    return k
  }
  let builtNow = 0, restTill = 0, hurry = false, eased = false, unmade = true
  // lod: how fine a thing is made, 0 its finest to 3 its coarsest, by how large it is on the glass (a mesh that
  // takes no lod is made once). Each is kept by its own key; one not drawn for a while is let go.
  // (all at once, as the shape is made: its corners are not kept)
  // (one of its finenesses at a time: a picture gives making only so long, and the next shape waits for the last one's)
  let begun1 = null // a shape built, not yet laid on the card
  let thinning = null, spentTill = 0, begunAt = 0, ring = 48, meshFar = 0, beyond = 0, near = 0
  const tooLong = () => builtNow > 0 && performance.now() > spentTill
  function thinOn() { while (thinning && !tooLong()) { builtNow++; if (thinning.next().done) thinning = null } }
  function* thinFrom(m, arr, stride, std, part) {
    let reach = 0
    for (let i = 0; i < std.length; i += STRIDE) reach = Math.max(reach, Math.abs(std[i]), Math.abs(std[i + 1]), Math.abs(std[i + 2]))
    const finer = []; m.reach = reach
    let last = m
    for (const c of SCENE_CELL) {
      const cuts = [], a = thinner(last === m ? arr : last.arr, stride, c * reach, last.patches.map((p) => p.first), cuts), n = (a.length * 4) / stride
      if (n < last.count * 0.6 && n >= 3) { const l = upload(a, part); l.arr = a; l.patches = cuts.map((first, i) => ({ ...m.patches[i], first, count: (cuts[i + 1] ?? n) - first })); if (last !== m) last.arr = null; last = l }
      finer.push([c * reach, last])
      yield
      if (m.gone) { for (const l of new Set(finer.map((x) => x[1]))) if (l !== m) drop(l); return }
    }
    if (last !== m) last.arr = null
    m.finer = finer
  }
  const thinFor = (m, cell) => { let r = m; for (const [c, l] of m.finer) { if (c > cell) break; r = l } return r }
  // near a wide shape: only its patches in sight, each as fine as its own distance asks; those that lie together in one go
  function patchesOf(m, t, at, sides, fw, pxPerRad) {
    const a = t.at, z = t.size, S = Array.isArray(z) ? [z[0] || 1, z[1] || 1, z[2] || 1] : [1, 1, 1], big = Math.max(...S), r = t.rotation, M = r && (r[0] || r[1] || r[2]) ? rotYXZ(r[0], r[1], r[2]) : null, out = []
    let run = null
    for (let i = 0; i < m.patches.length; i++) {
      const p = m.patches[i], x = p.mid[0] * S[0], y = p.mid[1] * S[1], w = p.mid[2] * S[2], reach = p.reach * big + 1
      const d = M ? [a[1] - at[0] + M[0] * x + M[1] * y + M[2] * w, a[2] - at[1] + M[4] * x + M[5] * y + M[6] * w, a[3] - at[2] + M[8] * x + M[9] * y + M[10] * w] : [a[1] - at[0] + x, a[2] - at[1] + y, a[3] - at[2] + w]
      let gone = d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2] < -reach
      for (let q = 0; q < 4 && !gone; q++) { const n = sides[q]; gone = d[0] * n[0] + d[1] * n[1] + d[2] * n[2] > reach }
      if (gone) { run = null; continue }
      const l = m.finer ? thinFor(m, (Math.max(0, Math.hypot(d[0], d[1], d[2]) - reach) * blur) / pxPerRad / big) : m, q = l.patches[i]
      if (!q.count) continue
      if (run && run.of === l && run.start + run.count === q.first) run.count += q.count
      else out.push((run = { of: l, buf: l.buf, index: l.index, indexFormat: l.indexFormat, start: q.first, count: q.count }))
    }
    return out
  }
  // A person: made on the thread apart where there is one (nothing of them to draw till they come), else here
  let able = apart, known = false, missing = 0, personRest = 0, madeHere = 0
  const alone = new Set() // people the thread apart could not make
  const making = new Map() // key -> when it was asked for
  // (early: their coarser makings alone, which stand for them till the finest is there)
  function personLaid(key, made, part, early = null) {
    if (!made.fine && !made.coarse?.length) { meshes.set(key, null); return null }
    const lay = (a) => { const i = a.index, l = laidOut({ verts: part.isStd ? small(new Float32Array(a.verts.buffer, a.verts.byteOffset, a.verts.byteLength >> 2)) : a.verts, index: i }, i.length); l.who = made.who; l.used = frameNo; return l }
    if (early) { const m = lay(made.fine); meshes.set(key, m); if (early[1]) m.light = early[1]; return m }
    const m = made.fine ? lay(made.fine) : null; if (m) meshes.set(key, m)
    // (their shadow is thrown by a coarser making of them)
    const far = made.coarse.map((a, i) => { const l = lay(a); meshes.set(key + '#' + (i + 1), l); return l })
    if (far[1]) { far[0].light = far[1]; if (m) m.light = far[1] }
    if (!m) { meshes.set(key, far[0]); return far }
    return m
  }
  const readAs = (reads) => { const all = [...new Set([...(readsOf.get('avatar') || []), ...reads])]; readsOf.set('avatar', all); return all }
  // what a making reads of them, as plain data for the thread apart (null: it holds what can't be sent)
  function told(t, reads) {
    const o = {}
    try { for (const r of reads) { const [a, b] = r.split('\u0000'), v = b === undefined ? t[a] : t[a]?.[b]; if (v === undefined) continue; if (v && typeof v === 'object' && (v.__self || Object.values(v).some((x) => x && x.__self))) return null; const plain = v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v; if (b === undefined) o[a] ??= plain; else (o[a] ??= {})[b] = plain } } catch { return null }
    return o
  }
  // Those made while the game was built are read, not made: asked for as they are first to be seen, and unpacked a
  // little in each picture, so that who comes up costs the game nothing
  const coming = new Map(), unpacking = [] // key -> true, while on their way; [key, the unpacking, part] as it goes on
  const lost = new Set() // people whose file did not come
  let aheadFits, filesRead = 0
  function personRead(t, key, mod, part) {
    if (!ahead || ahead.index === null || part.isStd || mod !== avatarArt) return false
    if (coming.has(key)) return true
    const index = ahead.index, who = t.avatar?.drawn
    if (!index) return true
    if (aheadFits === undefined) { aheadFits = JSON.stringify(index.pk) === JSON.stringify(part.pk); if (aheadFits) { for (const p of Object.values(index.people)) readAs(p[1]); known = true; return true } console.warn('porter: the people made ahead are laid out otherwise') }
    const has = aheadFits && typeof who === 'string' && !lost.has(who) && Object.hasOwn(index.people, who) ? index.people[who] : null
    // (made with nothing said of them but who they are: one with more said is made as they are now)
    if (!has || has[1].some((r) => r !== 'avatar\u0000drawn' && r !== 'avatar\u0000person' && !(r.startsWith('avatar\u0000') && t.avatar[r.slice(7)] === undefined))) return false
    coming.set(key, true)
    ahead.ask(who).then((all) => { unpacking.push([key, unpackPerson(all, part.pk), part, null]) }, () => { lost.add(who); coming.delete(key) })
    return true
  }
  // (who stands near but is not in sight yet is read before they are)
  function personEarly(t, mod, part, at) {
    if (!ahead?.index || !aheadFits || (frameNo & 7) || coming.size > 3) return
    const a = t.at
    if (!a || typeof a[0] === 'object' || Math.hypot(a[1] - at[0], a[3] - at[2]) > 45) return
    const key = keyOf('avatar', t, readsOf.get('avatar')), m = meshes.get(key)
    if (m) m.used = frameNo; else if (m === undefined && !failed.has(key)) personRead(t, key, mod, part)
  }
  const waitedFor = new Map() // key -> since when someone in sight waits for their file
  function unpackOn(n) {
    const until = n + (hurry || idle ? 8 : 3)
    while (unpacking.length && performance.now() < until) {
      // (first whoever has nothing yet to be seen by)
      const at = Math.max(0, unpacking.findIndex((u) => !u[3])), u = unpacking[at], [key, how, part, early] = u
      try {
        const { done, value } = how.next()
        if (!done && !value) continue
        if (!done) { // their coarser makings
          u[3] = personLaid(key, value, part)
          if (costly) console.log(`porter made avatar from its file, in sight without for ${Math.round(waitedFor.has(key) ? performance.now() - waitedFor.get(key) : 0)} ms`)
          waitedFor.delete(key); return
        }
        personLaid(key, value, part, early); filesRead++
      } catch (e) { report('avatar', 'file: ' + e.message); failed.add(key) }
      unpacking.splice(at, 1); coming.delete(key)
      return // (one is laid on the card in a picture)
    }
  }
  function personFor(t, key, mod, part) {
    if (personRead(t, key, mod, part)) { if (costly && !waitedFor.has(key)) waitedFor.set(key, performance.now()); missing++; return undefined }
    // (a thread not up within a few seconds of play is not waited for: who is needed now is made here, one now and then)
    const makers = able && !(apart.up === false && !idle && performance.now() - apart.since > 8000) ? able : null
    if (makers && (making.has(key) || (!known && making.size))) return undefined // (the first tells what a making reads)
    // (before one is made it is not known what a making reads: all that can be told of them is)
    const guess = !readsOf.get('avatar') && makers && !alone.has(key) && mod === avatarArt ? [...(t.__raw || t).__props].filter((p) => told(t, [p])) : null
    const reads = guess || readsOf.get('avatar'), plain = makers && reads && !alone.has(key) && mod === avatarArt ? told(t, reads) : null
    if (plain) {
      making.set(key, performance.now())
      makers(plain, part.isStd ? null : part.pk).then((made) => {
        // (it read more than was known of: they are asked for again, with all it reads)
        const more = made.reads.filter((r) => !reads.includes(r) && !(readsOf.get('avatar') || []).includes(r))
        if (guess && more.every((r) => reads.includes(r.split('\u0000')[0]))) personLaid(keyOf('avatar', plain, readAs(made.reads)), made, part)
        else if (more.length) readAs(more); else personLaid(key, made, part)
        known = true
        if (costly) console.log(`porter made avatar apart ${Math.round(performance.now() - making.get(key))} ms ${[made.fine, ...(made.coarse || [])].filter(Boolean).map((a) => ((a.verts.byteLength + a.index.byteLength) / 1e6).toFixed(1))} MB${more.length ? ' again ' + more.filter((r) => !reads.includes(r.split('\u0000')[0])).join(' ').slice(0, 200) : ''}`)
        making.delete(key)
      }, (e) => { console.warn('porter: a person is made on the main thread: ' + (e?.message || e)); if (e?.gone) { able = null; making.clear() } else { alone.add(key); known = true; making.delete(key) } })
      return undefined
    }
    // (made here it holds the picture up: never two in a row while a game is played)
    if (phone && !idle && performance.now() < personRest) { missing++; return undefined }
    builtNow++
    try {
      const T0 = performance.now(), made = makePerson(mod, t, part)
      madeHere++; personRest = performance.now() + (performance.now() - T0) * 4
      const m = personLaid(keyOf('avatar', t, readAs(made.reads)), made, part)
      if (costly) console.log(`porter made avatar ${Math.round(performance.now() - T0)} ms ${m?.count || 0}`)
      return m
    } catch (e) { failed.add(key); report('avatar', 'mesh: ' + e.message); return null }
  }
  function meshFor(name, mod, t, part, lod = 0) {
    const takesThing = mod.mesh.length >= 3
    if (lod && name !== 'avatar') { let h = heeds.get(mod.mesh); if (h === undefined) heeds.set(mod.mesh, (h = mod.mesh.length >= 2 && heedsLod(mod.mesh))); if (!h) lod = 0 }
    else if (mod.mesh.length < 2) lod = 0
    let reads = readsOf.get(name)
    let key = takesThing && reads ? keyOf(name, t, reads) : name
    let m = meshes.get(lod ? key + '#' + lod : key)
    if (m !== undefined) { if (m) m.used = frameNo; return m }
    if (name === 'avatar' && lod) { const fine = meshFor(name, mod, t, part, 0); if (!fine) return fine; const k2 = keyOf(name, t, readsOf.get(name) || []); m = meshes.get(k2 + '#' + lod); if (m) { m.used = frameNo; return m } return fine }
    if (failed.has(key)) return null
    if (name === 'avatar') return personFor(t, key, mod, part)
    // (what is near is made first, and only so much of it in one picture; what waits is drawn as fine or coarse as there is)
    if (meshFar > ring || thinning || tooLong()) { for (const q of [key, key + '#1', key + '#2', key + '#3']) { const o = meshes.get(q); if (o) { o.used = frameNo; return o } } if (meshFar > ring) beyond++; else near++; return undefined }
    // (a large one's second half waits for the next picture; till it is laid no other is begun)
    const slot = () => name + '\n' + key + '\n' + lod
    if (begun1 && begun1.slot !== slot()) { if (frameNo - begun1.at < 20) { near++; return undefined } begun1 = null }
    builtNow++
    try {
      const r = new Set(begun1?.r)
      const T0 = performance.now()
      const ready = begun1, built = ready ? ready.built : buildMesh(mod.mesh, takesThing ? recordProxy(t, r) : undefined, lod), T1 = performance.now()
      begun1 = null
      if (takesThing) { reads = [...new Set([...(reads || []), ...r])]; readsOf.set(name, reads); key = keyOf(name, t, reads) } // every read any thing of this mesh made: one thing's fewer reads must not unkey the others' meshes, or each frame rebuilds them
      if (!ready && built && phone && (eased || (!idle && !hurry)) && T1 - T0 > 6) { begun1 = { slot: slot(), built, r, at: frameNo }; near++; return undefined }
      let made = null
      if (built) { let arr = (made = pack(built, part)); let laid = null; const same = name !== 'avatar' && !built.who ? name + markOf(arr) : null, had = same && alike.get(same); if (had) { had.used = frameNo; if (!lod && !solidTris.has(key)) solidTris.set(key, had.tris ||= built.std ? trisOf(built.std) : NONE); meshes.set(lod ? key + '#' + lod : key, had); return had } if (name !== 'avatar' && !built.who && mod.instances === undefined && !part.vertexCount) { const st = part.isStd ? STRIDE * 4 : part.pk.stride; if (arr.byteLength / st > 6000) { laid = patched(arr, st); arr = made = part.isStd ? new Float32Array(laid.out.buffer) : new Uint8Array(laid.out.buffer) } } m = upload(arr, part); if (same) { m.same = same; alike.set(same, m) } if (laid) m.patches = laid.patches; if (name === 'avatar' && !part.isStd) m.packed = arr; m.who = built.who; m.used = frameNo } else m = null
      if (m && name !== 'avatar' && !built.who && m.count > 6000 && mod.instances === undefined) thinning = thinFrom(m, made, part.isStd ? STRIDE * 4 : part.pk.stride, built.std, part)
      if (costly) console.log(`porter made ${name} ${Math.round(T1 - T0)}+${Math.round(performance.now() - T1)} ms ${m?.count || 0}`)
      // its shape for physics, built once, from its finest making (a person is never a solid of this kind)
      if (!lod && name !== 'avatar' && !solidTris.has(key)) { const tris = built?.std ? trisOf(built.std) : NONE; if (m) m.tris = tris; solidTris.set(key, tris) }
      meshes.set(lod ? key + '#' + lod : key, m)
      return m
    } catch (e) { failed.add(key); report(name, 'mesh: ' + e.message); return null }
  }
  // meshes not drawn for a while (some 20 seconds of frames) give their memory back: a phone has little of it
  let frameNo = 0
  function letGo() {
    for (const [k, m] of meshes) if (m && m.buf && frameNo - (m.used || 0) > (k.startsWith('avatar') && !able ? 7200 : 1200)) { drop(m); alike.delete(m.same); meshes.delete(k) }
  }

  // Drawn things are solid by their own shape: physics asks for a thing's triangles (unit box) by
  // the same key its mesh is kept by.
  setSolids(drawn.filter(([n, m]) => n !== 'avatar' && !solo.has(n) && !m.of && !chunked.has(n) && typeof m.mesh === 'function' && m.local !== true && world.defs.get(n)?.local !== true && m.pointerEvents !== 'none').map(([n, m]) => {
    const takes = m.mesh.length >= 3
    return [n, (t) => {
      if (!takes) return n
      let reads = readsOf.get(n)
      if (!reads) { // not drawn yet (out of sight): its shape is made now, never a box in its place
        const r = new Set()
        let built
        try { built = buildMesh(m.mesh, recordProxy(t, r), 0) } catch { return null }
        reads = [...r]; readsOf.set(n, reads)
        const key = keyOf(n, t, reads)
        if (!solidTris.has(key)) solidTris.set(key, built?.std ? trisOf(built.std) : NONE)
        return key
      }
      return keyOf(n, t, reads)
    }]
  }), (t, key) => {
    // (a model's is one tall from its foot, whatever its box)
    const model = mods.get(key)?.solid
    if (model) { const s = t.size ? [t.size[0], t.size[1], t.size[2]] : [1, 1, 1], drop = standsMid(t) ? -0.5 : 0, k = key + '@' + s.join() + drop; let o = solidTris.get(k); if (!o) { o = new Float32Array(model.length); for (let i = 0; i < o.length; i += 3) { o[i] = (model[i] * s[1]) / (s[0] || 1); o[i + 1] = model[i + 1] + drop; o[i + 2] = (model[i + 2] * s[1]) / (s[2] || 1) } solidTris.set(k, o) } return o }
    let tri = solidTris.get(key)
    if (tri !== undefined) return tri
    const name = key.split('|')[0], mod = mods.get(name)
    tri = null
    try {
      const built = mod && buildMesh(mod.mesh, mod.mesh.length >= 3 ? recordProxy(t, new Set()) : undefined, 0)
      tri = built?.std ? trisOf(built.std) : NONE
    } catch { tri = null }
    solidTris.set(key, tri)
    return tri
  }, true)

  // land: columns as cubes in chunks around the camera
  const landChunks = new Map()
  const CH = 16
  // the land is drawn a hair under its true height, so a floor a game lays on the ground (its top
  // flush with the land's) shows, instead of the two flickering through each other
  const SINK = 0.02
  function landChunk(space, cx, cz) {
    const key = `${space},${cx},${cz}`
    let c = landChunks.get(key)
    if (c !== undefined) return c
    const out = new Floats(1 << 14)
    const dye = Array.isArray(land.dye) ? land.dye : [0.3, 0.3, 0.3]
    const H = (x, z) => { try { return Math.floor(land.column(x, z, space)) } catch { return 0 } }
    let sid = -1
    const push = (p, n, col) => out.push20([p[0], p[1] - SINK, p[2], n[0], n[1], n[2], col[0] ** (1 / 2.2), col[1] ** (1 / 2.2), col[2] ** (1 / 2.2), 1, 0, 0, 0, 0, 0.92, 0, 0, sid, p[0], p[2]])
    const quad = (a, b, c, d, n, col) => { push(a, n, col); push(b, n, col); push(c, n, col); push(a, n, col); push(c, n, col); push(d, n, col) }
    // the surface of the voxel under a cell's top, by the land's voxel()
    const surfOf = (x, y, z, col) => { try { const n = land.voxel?.(x, y, z, col, 1, space); const i = n == null ? -1 : surfaceNames.indexOf(n); return i } catch { return -1 } }
    for (let x = cx * CH; x < cx * CH + CH; x++) for (let z = cz * CH; z < cz * CH + CH; z++) {
      const h = H(x + 0.5, z + 0.5)
      sid = surfOf(x + 0.5, h - 0.5, z + 0.5, land.column(x + 0.5, z + 0.5, space))
      const v = ((x * 7349 + z * 9127) & 255) / 255
      const col = dye.map((d) => d * (0.85 + 0.3 * v) * (h > 0 ? 1.25 : 1))
      quad([x, h, z], [x, h, z + 1], [x + 1, h, z + 1], [x + 1, h, z], [0, 1, 0], col)
      const side = col.map((d) => d * 0.8)
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const hn = H(x + 0.5 + dx, z + 0.5 + dz)
        if (hn >= h) continue
        const n = [dx, 0, dz], x0 = dx === 1 ? x + 1 : x, z0 = dz === 1 ? z + 1 : z
        if (dx) quad([x0, hn, z], [x0, h, z], [x0, h, z + 1], [x0, hn, z + 1], n, side)
        else quad([x, hn, z0], [x, h, z0], [x + 1, h, z0], [x + 1, hn, z0], n, side)
      }
    }
    c = out.n ? upload(out.array.slice(0, out.n), landPart) : null
    landChunks.set(key, c)
    return c
  }

  // ---- per-frame data ------------------------------------------------------------------------------
  const slotOf = new Map() // raw thing -> slot
  let slotData = new Float32Array(0)
  // A thing worn by another: at = [body, x, y, z], and on one of its bones with bone: n. Its place is
  // the body's (or that bone's) plus its own offset, turned with it; its space is the body's.
  const spaceOf = (t) => { let a = t.at, n = 0; while (a && typeof a[0] === 'object' && a[0] && n++ < 8) a = a[0].at; return a ? a[0] : 0 }
  let worn = []
  const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]]
  const qrot = (q, v) => { const tx = 2 * (q[1] * v[2] - q[2] * v[1]), ty = 2 * (q[2] * v[0] - q[0] * v[2]), tz = 2 * (q[0] * v[1] - q[1] * v[0]); return [v[0] + q[3] * tx + (q[1] * tz - q[2] * ty), v[1] + q[3] * ty + (q[2] * tx - q[0] * tz), v[2] + q[3] * tz + (q[0] * ty - q[1] * tx)] }
  const eulerOf = (q) => { // YXZ, as rotate() turns
    const [x, y, z, w] = q
    const m12 = 2 * (y * z - x * w), m02 = 2 * (x * z + y * w), m22 = 1 - 2 * (x * x + y * y), m10 = 2 * (x * y + z * w), m11 = 1 - 2 * (x * x + z * z)
    return [Math.asin(Math.max(-1, Math.min(1, -m12))), Math.atan2(m02, m22), Math.atan2(m10, m11)]
  }
  function placeWorn() {
    const d = slotData
    for (let pass = 0; pass < 2; pass++) for (const [t, o, parent] of worn) {
      const po = slotOf.get(parent.__raw || parent)
      if (po === undefined) continue
      const p = po * slotSize, a = t.at, r = t.rotation, off = [a[1] || 0, a[2] || 0, a[3] || 0]
      let base, q
      const bb = d[p + 20], bone = t.bone
      if (typeof bone === 'number' && bb >= 0) { const i = bb * 4 + bone * 8; base = [boneData[i], boneData[i + 1], boneData[i + 2]]; q = [boneData[i + 4], boneData[i + 5], boneData[i + 6], boneData[i + 7]] }
      else { base = [d[p + 1], d[p + 2], d[p + 3]]; q = qeuler(d[p + 7], d[p + 8], d[p + 9]) }
      const w = qrot(q, off), e = eulerOf(qmul(q, qeuler(r ? r[0] : 0, r ? r[1] : 0, r ? r[2] : 0)))
      d[o] = d[p]; d[o + 1] = base[0] + w[0]; d[o + 2] = base[1] + w[1]; d[o + 3] = base[2] + w[2]
      d[o + 7] = e[0]; d[o + 8] = e[1]; d[o + 9] = e[2]
    }
  }
  // Each thing keeps its row for as long as it lives, and only rows that differ from what the graphics card
  // holds are sent. A field whose every write the engine sees (a number, a yes or no) is read again only once
  // its property was written; what a game may write into unseen (a list, a vector in a property) is read each time.
  let emptyRow = null, slotCount = 0, slotEnd = 0, stale = new Uint8Array(0), seenAt = new Float64Array(0), shapeAt = new Float64Array(0), calm = new Uint8Array(0), boneSent = new Float32Array(0)
  const freeSlots = [], round = Math.fround
  const roomFor = (n) => {
    if (n <= stale.length) return
    const m = Math.max(64, n * 1.5 | 0), grown = (C, was, len = m) => { const g = new C(len); g.set(was); return g }
    slotData = grown(Float32Array, slotData, m * slotSize); stale = grown(Uint8Array, stale); seenAt = grown(Float64Array, seenAt); shapeAt = grown(Float64Array, shapeAt); calm = grown(Uint8Array, calm); boneSent = grown(Float32Array, boneSent)
  }
  function fillThings() {
    worn = []
    if (emptyRow?.length !== slotSize) { emptyRow = new Float32Array(slotSize); for (const list of writersOf.values()) for (const [off, f] of list) if (f) { try { emptyRow[off] = f({}) } catch {} } }
    if (slotOf.size > world.things.size) dropGone()
    for (const thing of world.things) { // (rows first: a field may name a thing further on)
      const t = thing.__raw || thing
      if (!slotOf.has(t)) { const i = freeSlots.length ? freeSlots.pop() : slotEnd++; roomFor(slotEnd); slotOf.set(t, i); shapeAt[i] = -1 }
    }
    if (slotOf.size > world.things.size) dropGone()
    const d = slotData, now = world.version
    let off = 0
    const put = (k, v) => { v = round(v); if (d[k] !== v) { d[k] = v; off = 1 } }
    for (const thing of world.things) {
      const t = thing.__raw || thing, i = slotOf.get(t), o = i * slotSize
      const fresh = shapeAt[i] !== t.__shape, since = seenAt[i]
      // nothing of it written since the last picture, and nothing it tells the shaders that can change unwritten
      // (its place and the like are looked at all the same: a game may write a number of them by its index, told to nobody)
      if (!fresh && calm[i] && !(t.__last > since)) {
        const a = t.at, s = t.size, r = t.rotation, v = t.velocity, c = t.color
        if ((!a || (d[o + 1] === round(a[1]) && d[o + 2] === round(a[2]) && d[o + 3] === round(a[3]) && d[o] === round(a[0]))) && (!r || (d[o + 8] === round(r[1]) && d[o + 7] === round(r[0]) && d[o + 9] === round(r[2]))) &&
          (!s || (d[o + 4] === round(s[0]) && d[o + 5] === round(s[1]) && d[o + 6] === round(s[2]))) && (!v || (d[o + 17] === round(v[0]) && d[o + 18] === round(v[1]) && d[o + 19] === round(v[2]))) &&
          (!c || (d[o + 10] === round(c[0]) && d[o + 11] === round(c[1]) && d[o + 12] === round(c[2])))) { d[o + 20] = -1; seenAt[i] = now; continue }
      }
      if (fresh) { d.set(emptyRow, o); shapeAt[i] = t.__shape; stale[i] = 1 }
      seenAt[i] = now
      off = stale[i]
      const a = t.at, s = t.size, r = t.rotation, c = t.color, v = t.velocity
      if (a && typeof a[0] === 'object' && a[0]) { worn.push([thing, o, a[0]]); d[o] = spaceOf(thing); d[o + 1] = d[o + 2] = d[o + 3] = 0; off = 1 }
      else if (a) { put(o, a[0]); put(o + 1, a[1]); put(o + 2, a[2]); put(o + 3, a[3]) } else { put(o, 0); put(o + 1, 0); put(o + 2, 0); put(o + 3, 0) }
      if (s) { put(o + 4, s[0]); put(o + 5, s[1]); put(o + 6, s[2]) } else { put(o + 4, 1); put(o + 5, 1); put(o + 6, 1) }
      if (r) { put(o + 7, r[0]); put(o + 8, r[1]); put(o + 9, r[2]) } else { put(o + 7, 0); put(o + 8, 0); put(o + 9, 0) }
      if (!c) { if (fresh) { d[o + 10] = 0.8; d[o + 11] = d[o + 12] = 0; d[o + 13] = d[o + 14] = d[o + 15] = 0.6 } }
      else if (fresh || d[o + 10] !== round(c[0]) || d[o + 11] !== round(c[1]) || d[o + 12] !== round(c[2])) { d[o + 10] = c[0]; d[o + 11] = c[1]; d[o + 12] = c[2]; const rgb = oklch(c[0], c[1], c[2]); d[o + 13] = rgb[0]; d[o + 14] = rgb[1]; d[o + 15] = rgb[2]; off = 1 }
      put(o + 16, playerNum(t.player))
      if (v) { put(o + 17, v[0]); put(o + 18, v[1]); put(o + 19, v[2]) } else if (fresh) d[o + 17] = d[o + 18] = d[o + 19] = 0
      d[o + 20] = -1 // (its bones, where it has any, are put in after: what was sent of them is in boneSent)
      for (const p of t.__props) {
        const list = writersOf.get(p)
        if (!list) continue
        const written = fresh || !((t.__v[p] ?? Infinity) <= since)
        for (let q = 0; q < list.length; q++) { const w = list[q]; if (!written && w[2]) continue; if (w[3]) { try { if (w[3](t, d, o)) off = 1 } catch {} continue } let x = 0; try { x = w[1](t) } catch {} put(o + w[0], x) }
      }
      stale[i] = off
      if (fresh) calm[i] = +!(t.player || t.__props.has('player') || [...t.__props].some((p) => writersOf.get(p)?.some((w) => !w[2])))
      if (a && typeof a[0] === 'object') calm[i] = 0
    }
    slotCount = Math.max(4, slotEnd) * slotSize; roomFor(4)
  }
  function dropGone() { for (const [t, i] of slotOf) if (!t.__alive || !world.things.has(t.__self)) { slotOf.delete(t); freeSlots.push(i); shapeAt[i] = -1 } }
  function sendThings(all) {
    let from = -1, last = -1, sent = 0
    const send = () => { const o = from * slotSize, n = (last - from + 1) * slotSize; device.queue.writeBuffer(thingBuf, o * 4, slotData, o, n); sent += n * 4 }
    if (all) { from = 0; last = slotCount / slotSize - 1; send(); for (let i = 0; i < slotEnd; i++) { stale[i] = 0; boneSent[i] = slotData[i * slotSize + 20] } stats.sent = sent; return }
    for (let i = 0; i < slotEnd; i++) {
      const bone = slotData[i * slotSize + 20]
      if (!stale[i] && bone === boneSent[i]) continue
      stale[i] = 0; boneSent[i] = bone
      if (from >= 0 && i - last > 12) { send(); from = -1 } // (a few rows sent for nothing cost less than one more sending)
      if (from < 0) from = i
      last = i
    }
    if (from >= 0) send()
    stats.sent = sent
  }
  let boneData = new Float32Array(BONE_FLOATS * 16), boneN = 0
  function uploadThings() {
    const bytes = Math.max(16, slotCount * 4 + queryData.length * 4)
    let rebind = false
    if (thingBuf.size < bytes) { thingBuf.destroy(); thingBuf = device.createBuffer({ size: Math.ceil(bytes * 1.5 / 16) * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }); rebind = true }
    const bb = Math.max(16, boneN * 4)
    if (boneBuf.size < bb) { boneBuf.destroy(); boneBuf = device.createBuffer({ size: Math.ceil(bb * 1.5 / 16) * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }); rebind = true }
    if (rebind) makeBind0()
    sendThings(rebind)
    if (queries.length) {
      const L = queryData.length
      queries.forEach(([, q], qi) => {
        const o = L - (qi + 1) * QCAP
        let n = 0
        for (const t of q) { const s = slotOf.get(t.__raw || t); if (s === undefined) continue; queryData[o + 1 + n++] = s; if (n >= QCAP - 1) break }
        queryData[o] = n
      })
      device.queue.writeBuffer(thingBuf, thingBuf.size - L * 4, queryData)
    }
    if (boneN) device.queue.writeBuffer(boneBuf, 0, boneData, 0, boneN)
  }
  // A person who stands a hair over what is under them is drawn standing on it: a game may put its people a few
  // centimeters up, and the land is itself drawn that much low. One in the air is left there.
  const settling = new WeakMap(), BONE_COUNT = BONE_FLOATS / 12
  function settled(t) {
    const k = t.__raw || t, a = t.at, s = t.size
    let o = settling.get(k)
    if (!o) settling.set(k, (o = { due: 0, floor: null }))
    const foot = a[2] - (s ? s[1] / 2 : 0.9)
    if (frameNo >= o.due) {
      o.due = frameNo + 5 + (frameNo % 3)
      let h = null
      try { h = raycast([a[0], a[1], foot + 0.25, a[3]], [0, -1, 0], 0.45, (x) => { const q = x?.__raw || x; return q === k || !!q?.avatar }) } catch { /* no physics yet */ }
      o.floor = h ? h.y - (h.thing ? 0 : 0.02) : null
    }
    const over = o.floor == null ? 1 : foot - o.floor
    return over <= 0 ? 0 : over < 0.08 ? over : over < 0.14 ? 0.08 * (0.14 - over) / 0.06 : 0
  }
  function addBones(t, who, slot) {
    if (boneN + BONE_FLOATS > boneData.length) { const b = new Float32Array(boneData.length * 2); b.set(boneData); boneData = b }
    bonesOf(t, who, time.now, boneData, boneN)
    const down = settled(t); if (down) for (let i = 0, y = boneN + 1; i < BONE_COUNT; i++, y += 8) boneData[y] -= down
    slotData[slot * slotSize + 20] = boneN / 4
    boneN += BONE_FLOATS
  }
  // a skeleton of the game's own, once a picture for each thing that has one
  function addRig(t, slot, own) {
    if (slotData[slot * slotSize + 20] >= 0) return
    const R = own || rigOfThing(t), n = R && t.at ? rigFloats(R) : 0
    if (!n) return
    while (boneN + n > boneData.length) { const b = new Float32Array(boneData.length * 2); b.set(boneData); boneData = b }
    bonesOfRig(t, R, time.now, boneData, boneN)
    slotData[slot * slotSize + 20] = boneN / 4
    boneN += n
  }
  const players = new Map()
  function playerNum(p) { if (p == null) return 0; if (typeof p === 'number') return p; let n = players.get(p); if (n === undefined) players.set(p, (n = players.size + 1)); return n }

  function findCamera(me) {
    let best = null
    for (const t of having('camera')) {
      const local = [...(t.__props || [])].some((p) => world.defs.get(p)?.local)
      if (local || (me && t.player === me)) { best = t; break }
      best ||= t
    }
    return best
  }
  // (at: the eye, fw: the way it looks) of many lamps, those that light most of what is seen
  const LAMPS = /iPhone|iPad|Android/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1 ? 20 : 64
  function lights(space, at, fw) {
    let sun = { dir: [0.4, 0.8, 0.3], color: [2.4, 2.3, 2.1] }
    for (const t of having('light/sun')) {
      if (t.at && t.at[0] && t.at[0] !== space) continue
      const r = t.rotation || [0, 0, 0], R = rotYXZ(r[0], r[1], r[2])
      let d = [R[2], R[6], R[10]]
      if (d[1] < 0) d = d.map((x) => -x)
      const c = t.color ? oklch(t.color[0], t.color[1], t.color[2]) : [1, 1, 1]
      const s = t['light/sun']?.intensity ?? 1
      sun = { dir: d, color: c.map((x) => x * s * 2) }
      break
    }
    const lamps = []
    for (const t of having('light/lamp')) {
      if (!t.at || t.at[0] !== space) continue
      const L = t['light/lamp'] || {}, c = t.color ? oklch(t.color[0], t.color[1], t.color[2]) : [1, 0.9, 0.8], k = (L.intensity ?? 10) / (4 * Math.PI)
      const range = L.range ?? 10, dx = t.at[1] - at[0], dy = t.at[2] - at[1], dz = t.at[3] - at[2]
      if (!(k > 0) || !(range > 0) || dx * fw[0] + dy * fw[1] + dz * fw[2] < -range) continue // lights only what is behind the eye
      lamps.push([t.at[1], t.at[2], t.at[3], range, c[0] * k, c[1] * k, c[2] * k, Math.sqrt(k) * range / Math.max(2, Math.hypot(dx, dy, dz))])
    }
    if (lamps.length > LAMPS) { lamps.sort((x, y) => y[7] - x[7]); lamps.length = LAMPS }
    for (const l of lamps) l[7] = 0
    device.queue.writeBuffer(lampBuf, 0, new Float32Array(lamps.flat().concat([0, 0, 0, 0, 0, 0, 0, 0]).slice(0, 520)))
    device.queue.writeBuffer(lampBuf, 136 * 16, new Float32Array([glassW || 1, glassH || 1]))
    return { sun, lamps: lamps.length }
  }

  let depth = null, hdr = null, dw = 0, dh = 0, hdrGroup = null
  let instBuf = null, instCap = 0
  const inst = { a: new Uint32Array(4096), n: 0 }
  const pushInst = (slot, i) => { if (inst.n + 2 > inst.a.length) { const b = new Uint32Array(inst.a.length * 2); b.set(inst.a); inst.a = b } inst.a[inst.n++] = slot; inst.a[inst.n++] = i }
  const stats = { get ready() { return looksIn !== null }, get surfaces() { return looksIn || 0 } }
  // how many of the glass's pixels a detail may be lost in: a phone's are too small to tell one from two
  let blur = 1
  let detail = phone ? 0.5 : 1 // (a phone starts at half the small things, and earns more by being quick)
  // render scale: ?scale=0.5 draws at half resolution (slow GPUs, phones)
  const renderScale = Math.min(2, Math.max(0.25, Number(new URLSearchParams(location.search).get('scale')) || 1))

  // how many bytes a row of a storage buffer takes, by the type its declaration names
  const rowBytes = (name) => {
    const el = /array\s*<\s*(.+?)\s*(?:,\s*\d+\s*)?>\s*;?\s*$/.exec(pool.get(name)?.text || '')?.[1]
    const of = (t) => { // [bytes, alignment]
      let m = /^(?:f32|i32|u32|atomic<.*>)$/.exec(t); if (m) return [4, 4]
      m = /^vec([234])/.exec(t); if (m) return [m[1] * 4, m[1] === '2' ? 8 : 16]
      m = /^mat([234])x([234])/.exec(t); if (m) return [m[1] * (m[2] === '2' ? 8 : 16), m[2] === '2' ? 8 : 16]
      m = /^array\s*<\s*(.+)\s*,\s*(\d+)\w?\s*>$/.exec(t); if (m) { const [b, a] = of(m[1].trim()); return [Math.ceil(b / a) * a * m[2], a] }
      const s = pool.get(t); if (!s) return [16, 16]
      let at = 0, al = 4; for (const f of structFields(s.text)) { const [b, a] = of(f.type); at = Math.ceil(at / a) * a + b; al = Math.max(al, a) }
      return [Math.ceil(at / al) * al, al]
    }
    if (!el) return 16
    const [b, a] = of(el); return Math.ceil(b / a) * a
  }
  const fineFor = (mod) => { const r = mod.detailRange; return Array.isArray(r) ? Math.min(r[1] ?? 1, Math.max(r[0] ?? 0, detail)) : detail }
  function instancesOf(mod, t) {
    const I = mod.instances
    if (I == null) return 1
    if (typeof I === 'number') return I
    if (typeof I === 'function') { try { return Math.max(0, Math.floor(I(fineFor(mod)))) } catch { return 1 } }
    if (typeof I === 'string') {
      for (const [, m] of all) { const b = m.buffers?.[I]; if (b) { const d = typeof b === 'function' ? null : b; return d ? Math.floor(d.byteLength / rowBytes(I)) : 1 } }
      const [p, f] = I.split('_'); const v = t?.[p]?.[f]; return Math.max(0, Math.floor(Number(v) || 0))
    }
    return 1
  }

  // Pixels per CSS pixel: at most 2 (a phone's 3 is 2.25 times the work for little to see), and lower
  // by itself while frames come slower than 55 a second, back up while they come at 60. ?scale= fixes it.
  const fixedScale = new URLSearchParams(location.search).has('scale')
  // never under 1.5 pixels a screen point on sharp screens (under it the picture goes soft); a slow frame that
  // is the game's own work, not drawing, gains nothing from fewer pixels
  const floor = Math.min(1.5, devicePixelRatio)
  let dyn = Math.min(2, devicePixelRatio), lastT = 0, slow = 0, quick = 0, avg = 16, tried = null, giveUp = 0
  function pace() {
    const now = performance.now(), dt = now - lastT; lastT = now
    if (fixedScale || dt <= 0 || dt > 250) return
    if (dt > 18.5) { slow++; quick = 0 } else if (dt < 17.2) { quick++; slow = Math.max(0, slow - 1) }
    // (below the floor only where a picture still takes far too long: under 40 a second)
    avg += (dt - avg) * 0.06
    // fewer pixels that made no picture quicker are given back: the time goes elsewhere, and they only blur
    if (tried && ++tried.n > 60) { if (avg > tried.avg * 0.93) { dyn = tried.dyn; giveUp = now + 20000 } tried = null; slow = 0 }
    if (slow > 20) {
      slow = 0
      // first fewer of the many small things a file draws by `detail`, then fewer pixels
      if (detail > (phone ? 0.25 : 0.5)) detail /= 2
      else if (!tried && now > giveUp) { const to = Math.max(avg > 25 ? Math.min(1, devicePixelRatio) : Math.min(floor, dyn), dyn * 0.8); if (to < dyn) { tried = { dyn, avg, n: 0 }; dyn = to } }
    } else if (quick > 180) { quick = 0; if (dyn < Math.min(2, devicePixelRatio)) dyn = Math.min(Math.min(2, devicePixelRatio), dyn * 1.06); else if (detail < 1) detail = Math.min(1, detail * 1.25) }
  }
  // the ray from the eye through a place on the glass (css pixels): where it starts and the way it goes
  let looks = null
  function rayAt(x, y) {
    if (!looks) return null
    const u = (x / (glassW || 1)) * 2 - 1, v = 1 - (y / (glassH || 1)) * 2, m = looks.inv
    const un = (z) => { const o = [0, 1, 2, 3].map((r) => m[r] * u + m[4 + r] * v + m[8 + r] * z + m[12 + r]); return [o[0] / o[3], o[1] / o[3], o[2] / o[3]] }
    if (looks.flat) { const p = un(0.5); return { space: looks.space, origin: p, direction: looks.fw } }
    const p = un(0.9), d = [p[0] - looks.at[0], p[1] - looks.at[1], p[2] - looks.at[2]], l = Math.hypot(...d) || 1
    return { space: looks.space, origin: looks.at, direction: d.map((q) => q / l) }
  }
  // a thing whose file says pointerEvents "none" is not what a pointer is on
  const unpointed = (t) => { let shown = false; for (const p of t.__props || []) { const m = mods.get(p); if (m && ('mesh' in m || 'vertexCount' in m || 'model' in m)) { if (m.pointerEvents !== 'none') return false; shown = true } } return shown }
  let costly = /[?&]gpudebug\b/.test(globalThis.location?.search || '')
  function frame(me) {
    pace(); stats.scale = +dyn.toFixed(2); stats.detail = +detail.toFixed(2)
    const sc = fixedScale ? devicePixelRatio * renderScale : dyn
    const w = Math.max(1, Math.floor(glassW * sc)), h = Math.max(1, Math.floor(glassH * sc))
    if (canvasEl.width !== w || canvasEl.height !== h) { canvasEl.width = w; canvasEl.height = h }
    if (!depth || dw !== w || dh !== h) {
      depth?.destroy(); hdr?.destroy()
      depth = device.createTexture({ size: [w, h], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT })
      hdr = device.createTexture({ size: [w, h], format: HDR, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING })
      dw = w; dh = h; hdrGroup = null
    }
    const camT = findCamera(me)
    let at = camT?.at ? [camT.at[1], camT.at[2], camT.at[3]] : [0, 2, 5]
    let space = camT?.at ? camT.at[0] : 0
    let rot = camT?.rotation ? [camT.rotation[0], camT.rotation[1], camT.rotation[2]] : [0, 0, 0]
    // a free camera for inspecting a port: __porterCam = [space, x, y, z, yaw, pitch]
    const fc = globalThis.__porterCam
    if (Array.isArray(fc)) { space = fc[0]; at = [fc[1], fc[2], fc[3]]; rot = [fc[5] || 0, fc[4] || 0, 0] }
    // a camera of 0 sees no depth: its picture holds its size, whole, whatever the glass's shape
    const flat = !Array.isArray(fc) && camT?.camera === 0
    const fov = flat ? 0 : typeof camT?.camera === 'number' && camT.camera > 0.05 ? camT.camera : 1.1
    const tall = flat ? Math.max(1e-3, camT.size?.[1] ?? 1, (camT.size?.[0] ?? 0) / (w / h)) : 0
    const { vp, inv, R } = viewProj(at, rot, fov, w / h, tall)
    stats.flat = tall
    const L = lights(space, at, [-R[2], -R[6], -R[10]])
    fillThings()
    boneN = 0
    const camSlot = camT ? slotOf.get(camT.__raw || camT) ?? 0xffffffff : 0xffffffff
    const cam = new Float32Array(CAMERA_FLOATS), cu = new Uint32Array(cam.buffer), ci = new Int32Array(cam.buffer)
    cam.set(vp, 0); cam.set(inv, 16)
    cam.set([...at, time.now % 3600], 32)
    cam.set([-R[2], -R[6], -R[10], 1 / 60], 36)
    cam.set([R[0], R[4], R[8], fov], 40)
    cam.set([R[1], R[5], R[9], space], 44)
    cam.set([w, h, detail, 1], 48) // resolution, detail, peak
    cam.set([0, 0, w, h], 52)
    cam[56] = 1; cam[57] = playerNum(me); cu[58] = L.lamps; cu[72] = camSlot
    cam.set([...L.sun.dir, 0], 60)
    cam.set([...L.sun.color, 1], 64)
    ci[68] = Math.round(at[0] / 64) * 64; ci[69] = Math.round(at[1] / 64) * 64; ci[70] = Math.round(at[2] / 64) * 64; cu[71] = camSlot
    device.queue.writeBuffer(camBuf, 0, cam)
    // the sun's view: a square of ground before the eye, moved by whole texels so its edges hold still
    const shading = shadows && !flat && L.sun.color.some((x) => x > 0.02)
    // (what is not taken anew keeps the view it was taken by, so its shadows stay where they lay)
    const retake = shadows && !(phone && shading && detail < 1 && frameNo % 2)
    if (retake) {
      const HALF = phone ? 24 : 45, AHEAD = phone ? 14 : 28, D = L.sun.dir, l = Math.hypot(...D) || 1, d = D.map((x) => x / l), a = Math.abs(d[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0]
      const X = [a[1] * d[2] - a[2] * d[1], a[2] * d[0] - a[0] * d[2], a[0] * d[1] - a[1] * d[0]], xl = Math.hypot(...X), x = X.map((v) => v / xl), y = [d[1] * x[2] - d[2] * x[1], d[2] * x[0] - d[0] * x[2], d[0] * x[1] - d[1] * x[0]]
      const c = [at[0] - R[2] * AHEAD, at[1] - R[6] * 10, at[2] - R[10] * AHEAD], dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], T = (2 * HALF) / SHADE, u = Math.round(dot(c, x) / T) * T, v = Math.round(dot(c, y) / T) * T, w = dot(c, d), DEEP = 200
      const M = new Float32Array([x[0] / HALF, y[0] / HALF, -d[0] / (2 * DEEP), 0, x[1] / HALF, y[1] / HALF, -d[1] / (2 * DEEP), 0, x[2] / HALF, y[2] / HALF, -d[2] / (2 * DEEP), 0, -u / HALF, -v / HALF, w / (2 * DEEP) + 0.5, 1])
      const sunCam = cam.slice(); sunCam.set(M, 0); device.queue.writeBuffer(sunBuf, 0, sunCam)
      device.queue.writeBuffer(lampBuf, 137 * 16, M); device.queue.writeBuffer(lampBuf, 136 * 16 + 8, new Float32Array([shading ? 1 : 0]))
    }

    looks = { at, space, inv, flat, fw: [-R[2], -R[6], -R[10]] }
    // gather draws
    const opaque = [], blended = []
    let things = 0
    inst.n = 0
    // people out of the camera's sight are not drawn (as an engine leaves out what it can't see): each one's
    // sphere, a little larger for the shadow it may still cast into sight, against the sides of the view
    const fw = [-R[2], -R[6], -R[10]], rt = [R[0], R[4], R[8]], upv = [R[1], R[5], R[9]], ty = Math.tan(fov / 2), tx = ty * (w / h)
    const sides = [[rt, tx], [rt.map((x) => -x), tx], [upv, ty], [upv.map((x) => -x), ty]].map(([d, k]) => { const l = Math.hypot(1, k); return d.map((x, i) => (x - fw[i] * k) / l) })
    const later = []
    // a player's own person is not drawn to an eye that stands in it (first person); a game's own art that asks
    // about the eye itself settles that itself
    const within = (t, p) => { const a = t.at, z = t.size; return a && typeof a[0] !== 'object' && z && Math.hypot(p[0] - a[1], p[2] - a[3]) < Math.max(z[0], z[2]) * 0.6 && Math.abs(p[1] - a[2]) < z[1] * 0.55 }
    const flatOut = (t, r) => { const a = t.at, d = [a[1] - at[0], a[2] - at[1], a[3] - at[2]]; return Math.abs(d[0] * rt[0] + d[1] * rt[1] + d[2] * rt[2]) > (tall * w) / h / 2 + r || Math.abs(d[0] * upv[0] + d[1] * upv[1] + d[2] * upv[2]) > tall / 2 + r }
    const unseen = (t) => {
      const a = t.at
      if (!a || typeof a[0] === 'object' || typeof a[1] !== 'number') return false
      const sz = t.size, r = (Array.isArray(sz) ? Math.hypot(sz[0] || 1, sz[1] || 1, sz[2] || 1) : 2) * 0.75 + 2.5
      if (flat) return flatOut(t, r)
      const d = [a[1] - at[0], a[2] - at[1], a[3] - at[2]]
      if (d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2] < -r) return true
      for (const n of sides) if (d[0] * n[0] + d[1] * n[1] + d[2] * n[2] > r) return true
      return false
    }
    // a thing that is not a person: out of sight (with room to spare for a shape that leaves its box) or
    // under a pixel across, it is not drawn (-1); else how finely it is made, by its size on the glass
    const pxPerRad = h / 2 / ty
    seenTo = farsight && !flat ? farsight.far(at, space) : Infinity; stats.seenTo = seenTo
    blur = !phone ? 1 : detail > 0.5 ? 1.5 : detail > 0.25 ? 2 : 3
    const lodOf = (t, mod, part) => {
      const a = t.at
      if (!a || typeof a[0] === 'object' || typeof a[1] !== 'number') return 0
      const sz = t.size, B = mod?.bounds, own = Array.isArray(sz) ? Math.hypot(sz[0] || 1, sz[1] || 1, sz[2] || 1) / 2 : 1
      // (what a file says its corners reach, where that is further than the thing's own box)
      const r = Math.max(own, typeof B === 'number' ? B / 2 : Array.isArray(B) ? Math.hypot(B[0] || 0, B[1] || 0, B[2] || 0) / 2 : 0)
      if (flat) return flatOut(t, r * 1.5) ? -1 : 0
      const d = [a[1] - at[0], a[2] - at[1], a[3] - at[2]], far = Math.hypot(d[0], d[1], d[2])
      if (far <= r * 1.5 + 2) return 0
      const room = r * 1.5 + 5
      if (d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2] < -room) return -1
      for (const n of sides) if (d[0] * n[0] + d[1] * n[1] + d[2] * n[2] > room) return -1
      if (part.aired && far - room > seenTo) return -1 // (lost in the game's own air)
      const px = (r / far) * pxPerRad
      return px < 1 ? -1 : px > 160 ? 0 : px > 60 ? 1 : px > 20 ? 2 : 3
    }
    if (beyond && !near && !thinning && ring < 1e5) ring *= 1.6 // (all that is near stands: what is further is made)
    builtNow = 0; missing = 0; beyond = 0; near = 0; { const n = performance.now(); spentTill = n + (eased ? (idle ? 12 : hurry ? 7 : 4) : hurry || idle ? Math.max(24, Math.min(120, (n - begunAt) * 0.4)) : phone ? 4 : 12); begunAt = n } // (where a picture takes long, as much of it as makes the place stand in the same time)
    thinOn()
    if (phone) makeLater(space, at, hurry)
    if (++frameNo % 120 === 0) letGo()
    for (const [name, mod] of drawn) {
      const part = parts.get(name)
      if (!part) continue
      if (name === EMIT) {
        const n = fillEmit(space, at, (t) => (t.color ? oklch(t.color[0], t.color[1], t.color[2]) : [1, 1, 1]))
        if (n) { gpuWrite(emitRows, 0, n.rows * 20); const first = inst.n / 2; for (let i = 0; i < n.puffs; i++) pushInst(0xffffffff, i); blended.push([part, { count: 6, buf: null }, first, n.puffs]) }
        continue
      }
      if (chunked.has(name)) { cubesMade = 0; for (const m of cubesOf(name, mod, part, space, at, flat ? [] : sides, fw)) { const first = inst.n / 2; pushInst(0xffffffff, 0); (part.blend ? blended : opaque).push([part, m, first, 1]) } continue }
      if (solo.has(name)) { const m = part.vertexCount ? { count: part.vertexCount, buf: null } : meshFor(name, mod, {}, part, 0); if (m) { const first = inst.n / 2, n = part.instances ? 1 : instancesOf(mod, {}) || 1; for (let i = 0; i < n; i++) pushInst(0xffffffff, i); (part.blend ? blended : opaque).push([part, m, first, inst.n / 2 - first]) } continue }
      const groups = new Map()
      for (const t of having(mod.of || name)) {
        if (mod.schema === 'bool' && !t[mod.of || name]) continue
        const a = t.at
        if (a && (typeof a[0] === 'object' ? spaceOf(t) : a[0]) !== space) continue
        const n = instancesOf(mod, t)
        if (!n) continue
        if (name === 'avatar' && !artSees && me && t.player === me && within(t, at)) continue
        if (name === 'avatar' && unseen(t)) { personEarly(t, mod, part, at); later.push([name, mod, t, part]); continue }
        let m
        if (part.vertexCount) m = { count: part.vertexCount, buf: null }
        else {
          const lod = lodOf(t, mod, part)
          if (lod < 0) { if (name === 'avatar') personEarly(t, mod, part, at); continue }
          meshFar = a && typeof a[0] !== 'object' && ring < 1e5 ? Math.hypot(a[1] - at[0], a[3] - at[2]) - (t.size ? Math.max(t.size[0], t.size[2]) / 2 : 0) : 0
          m = meshFor(name, mod, t, part, lod); meshFar = 0; if (!m) { if (m === undefined) missing++; continue }
          if (m.patches && !flat && n === 1 && !part.blend && !RIGS.size && !mod.modelRig && t.at && typeof t.at[0] !== 'object') {
            const a = t.at, z = t.size, far = Math.hypot(a[1] - at[0], a[2] - at[1], a[3] - at[2]), wide = m.reach * (Array.isArray(z) ? Math.max(z[0] || 1, z[1] || 1, z[2] || 1) : 1)
            if (far < wide * 2.5) { const first = inst.n / 2; pushInst(slotOf.get(t.__raw || t), 0); for (const q of patchesOf(m, t, at, sides, fw, pxPerRad)) opaque.push([part, q, first, 1]); things++; continue }
          }
          if (m.finer) { const a = t.at, z = t.size, B = mod.bounds, own = Array.isArray(z) ? Math.hypot(z[0] || 1, z[1] || 1, z[2] || 1) / 2 : 1, big = Array.isArray(z) ? Math.max(z[0] || 1, z[1] || 1, z[2] || 1) : 1; if (a && typeof a[0] !== 'object' && !flat) { const r = Math.max(own, typeof B === 'number' ? B / 2 : Array.isArray(B) ? Math.hypot(B[0] || 0, B[2] || 0) / 2 : 0); m = thinFor(m, (Math.max(0, Math.hypot(a[1] - at[0], a[2] - at[1], a[3] - at[2]) - r) * blur) / pxPerRad / big) } } if (m.who) addBones(t, rigOf(t), slotOf.get(t.__raw || t))
        }
        if ((RIGS.size || mod.modelRig) && !m.who) addRig(t, slotOf.get(t.__raw || t), mod.modelRig === true ? STILL_RIG : mod.modelRig)
        let g = groups.get(m)
        if (!g) groups.set(m, (g = []))
        g.push([t, n])
        things++
      }
      for (const [m, list] of groups) {
        const first = inst.n / 2
        // (seen flat, what blends goes down by how near each thing is, whichever file draws it)
        if (flat && part.blend) { for (const [t, n] of list) { const s = slotOf.get(t.__raw || t), f = inst.n / 2, a = t.at; for (let i = 0; i < n; i++) pushInst(s, i); const it = [part, m, f, n]; it.near = a ? a[1] * fw[0] + a[2] * fw[1] + a[3] * fw[2] : 0; blended.push(it) } continue }
        for (const [t, n] of list) { const s = slotOf.get(t.__raw || t); for (let i = 0; i < n; i++) pushInst(s, i) }
        ;(part.blend ? blended : opaque).push([part, m, first, inst.n / 2 - first])
      }
    }
    // (who is out of sight is made ready meanwhile, one a frame, so none waits to be made as they come into it)
    // (and after one is made, some pictures go by free of it: a making takes many pictures' time)
    unmade = builtNow > 0 || making.size > 0 || coming.size > 0 || missing > 0 || !!thinning
    unpackOn(performance.now())
    if (performance.now() >= restTill) for (const [name, mod, t, part] of later) { const t0 = performance.now(); meshFor(name, mod, t, part); if (making.size > 2) break; if (builtNow) { unmade = true; if (!hurry || phone) restTill = performance.now() + (performance.now() - t0) * 3; break } }
    if (landPart && land3) for (const m of land3.gather(space, at, sides, fw, landPart.aired ? seenTo : Infinity, phone && (eased || (!hurry && !idle)) ? Math.max(0.5, spentTill - performance.now()) : null)) { const first = inst.n / 2; pushInst(0xffffffff, 0); opaque.push([landPart, m, first, 1]) }
    else if (landPart && land?.column) {
      const cx = Math.floor(at[0] / CH), cz = Math.floor(at[2] / CH), RR = 6
      for (let i = -RR; i <= RR; i++) for (let j = -RR; j <= RR; j++) {
        const m = landChunk(space, cx + i, cz + j)
        if (!m) continue
        const first = inst.n / 2
        pushInst(0xffffffff, 0)
        opaque.push([landPart, m, first, 1])
      }
    }
    if (scattered) for (const [m, places, n] of scattered.gather(space, at, sides, fw, Math.min(1, detail))) { const first = inst.n / 2; for (let i = 0; i < n; i++) pushInst(0xffffffff, i); opaque.push([scatterPart, m, first, n, places]) }
    if (worn.length) placeWorn()
    if (flat) blended.sort((x, y) => (y.near ?? 0) - (x.near ?? 0))
    // things on the glass itself: in no place (0), the furthest up last
    const onGlass = []
    for (const [name, part] of glass) {
      const mod = mods.get(name)
      if (solo.has(name)) { const m = part.vertexCount ? { count: part.vertexCount, buf: null } : meshFor(name, mod, {}, part, 0); if (m) { const first = inst.n / 2, n = instancesOf(mod, {}); for (let i = 0; i < n; i++) pushInst(0xffffffff, i); onGlass.push([0, part, m, first, n]) } continue }
      if (!('schema' in mod)) continue
      for (const t of having(mod.of || name)) {
        if ((mod.schema === 'bool' && !t[mod.of || name]) || (t.at && t.at[0] !== 0)) continue
        const m = part.vertexCount ? { count: part.vertexCount, buf: null } : meshFor(name, mod, t, part, 0), n = instancesOf(mod, t)
        if (!m || !n) continue
        const s = slotOf.get(t.__raw || t), first = inst.n / 2
        for (let i = 0; i < n; i++) pushInst(s, i)
        onGlass.push([t.at?.[3] || 0, part, m, first, n])
      }
    }
    onGlass.sort((x, y) => x[0] - y[0])
    if (/[?&]gpudebug\b/.test(globalThis.location?.search || '')) stats.wearers = [...new Set(worn.map(([t]) => t.deckkit?.wearer).filter(Boolean))].map((w) => { const o = slotOf.get(w.__raw || w); return { slot: o, base: slotData[o * slotSize + 20], player: !!w.player, at: [w.at[1], w.at[3]].map((x) => +(+x).toFixed(1)) } }); stats.bones = worn.length ? (() => { const par = worn[0][2]; const b = slotData[slotOf.get(par.__raw || par) * slotSize + 20]; return b >= 0 ? Array.from({ length: 18 }, (_, i) => Array.from(boneData.slice(b * 4 + i * 8, b * 4 + i * 8 + 8)).map((x) => +x.toFixed(2))) : b })() : null; stats.worn = worn.filter(([, , par]) => par.player).slice(0, 14).map(([t, o, par]) => { const p = slotOf.get(par.__raw || par) * slotSize; return { bone: t.bone, part: t.deckkit?.part, base: slotData[p + 20], parent: [slotData[p + 1], slotData[p + 2], slotData[p + 3]].map((x) => +x.toFixed(2)), at: [slotData[o + 1], slotData[o + 2], slotData[o + 3]].map((x) => +x.toFixed(2)), rot: [slotData[o + 7], slotData[o + 8], slotData[o + 9]].map((x) => +x.toFixed(2)) } })
    uploadThings()
    const bytes = inst.n * 4
    if (bytes > instCap) { instBuf?.destroy(); instCap = Math.max(bytes, instCap * 2, 65536); instBuf = device.createBuffer({ size: instCap, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }) }
    if (bytes) device.queue.writeBuffer(instBuf, 0, inst.a, 0, inst.n)

    // what a picture costs, and which parts the most of it (the port's own checks read this)
    let tris = 0; for (const it of opaque) tris += it[0] ? (it[1].count * it[3]) / 3 : 0; for (const it of blended) if (it) tris += (it[1].count * it[3]) / 3
    stats.triangles = Math.round(tris); stats.built = builtNow
    if (costly) { const by = new Map(), names = new Map([...parts].map(([n, q]) => [q, n])); for (const it of [...opaque, ...blended]) if (it) { const k = names.get(it[0]) || (it[0] === landPart ? 'the land' : it[0] === scatterPart ? 'scatter' : '?'), o = by.get(k) || [0, 0, 0]; o[0] += Math.round((it[1].count * it[3]) / 3); o[1]++; o[2] += it[3]; by.set(k, o) } stats.costs = [...by].sort((x, y) => y[1][0] - x[1][0]).slice(0, 14) }

    const encd = device.createCommandEncoder()
    passes?.run(encd, bind0)
    const asked = farsight && !flat && farsight.ask(encd, bind0, at, space, performance.now())
    if (retake && shading) {
      let left = phone ? 60000 : Infinity // triangles a phone's shadows may be made of, its people's first
      const people = parts.get('avatar'), casts = phone ? [...opaque].sort((a, b) => (b[0] === people) - (a[0] === people) || a[1].count * a[3] - b[1].count * b[3]) : opaque
      const sp = encd.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: shadeTex.createView(), depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 1 } })
      sp.setBindGroup(0, bindSun)
      for (const it of casts) {
        const [part, m0, first, n, places] = it, m = m0.light || m0
        if (!part.shade && part.shadeLater && part !== landPart) shadeWanted.add(part)
        if (!part.shade || (phone && part === landPart) || (left -= (m.count * n) / 3) < 0) continue
        m.used = frameNo
        sp.setPipeline(part.shade); sp.setBindGroup(1, part.group1); sp.setVertexBuffer(0, m.buf || zeroBuf)
        if (places) { sp.setVertexBuffer(1, instBuf, first * 8, n * 8); sp.setVertexBuffer(2, places); sp.draw(m.count, n); continue }
        sp.setVertexBuffer(1, instBuf)
        if (m.index) { sp.setIndexBuffer(m.index, m.indexFormat); sp.drawIndexed(m.count, n, m.start || 0, 0, first) } else sp.draw(m.count, n, m.start || 0, first)
      }
      sp.end()
    }
    const pass = encd.beginRenderPass({
      colorAttachments: [{ view: hdr.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }],
      depthStencilAttachment: { view: depth.createView(), depthLoadOp: 'clear', depthStoreOp: 'discard', depthClearValue: 1 },
    })
    pass.setBindGroup(0, bind0)
    let cur = null
    // the sky behind what is solid, before what is seen through (it writes no depth, and the sky would cover it)
    const drawSky = () => { if (skyPart) { pass.setPipeline(skyPart.pipeline); pass.setBindGroup(1, skyPart.group1); pass.draw(3); cur = null } }
    if (!blended.length) blended.push(null)
    let skied = false
    for (const it of [...opaque, ...blended]) {
      if (!skied && it === blended[0]) { drawSky(); skied = true }
      if (!it) continue
      const [part, m, first, n, places] = it
      if (cur !== part) { pass.setPipeline(part.pipeline); pass.setBindGroup(1, part.group1); cur = part }
      pass.setVertexBuffer(0, m.buf || zeroBuf)
      if (places) { pass.setVertexBuffer(1, instBuf, first * 8, n * 8); pass.setVertexBuffer(2, places); pass.draw(m.count, n); continue }
      pass.setVertexBuffer(1, instBuf)
      if (m.index) { pass.setIndexBuffer(m.index, m.indexFormat); pass.drawIndexed(m.count, n, m.start || 0, 0, first) } else pass.draw(m.count, n, m.start || 0, first)
    }
    if (blended[0] === null) blended.length = 0
    pass.end()
    if (postPart) {
      if (!hdrGroup) hdrGroup = device.createBindGroup({ layout: postPart.g2l, entries: [{ binding: 0, resource: hdr.createView() }] })
      const p2 = encd.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] })
      p2.setPipeline(postPart.pipeline); p2.setBindGroup(0, bind0); p2.setBindGroup(1, postPart.group1); p2.setBindGroup(2, hdrGroup); p2.draw(3); p2.end()
    }
    if (onGlass.length) {
      const p3 = encd.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: postPart ? 'load' : 'clear', storeOp: 'store' }] })
      p3.setBindGroup(0, bind0)
      for (const [, part, m, first, n] of onGlass) {
        p3.setPipeline(part.pipeline); p3.setBindGroup(1, part.group1); p3.setVertexBuffer(0, m.buf || zeroBuf); p3.setVertexBuffer(1, instBuf)
        if (m.index) { p3.setIndexBuffer(m.index, m.indexFormat); p3.drawIndexed(m.count, n, 0, 0, first) } else p3.draw(m.count, n, 0, first)
      }
      p3.end()
    }
    const skyRead = gatherSky(encd)
    device.queue.submit([encd.finish()])
    if (asked) asked()
    skyRead?.()
    Object.assign(stats, { glass: [glass.size, onGlass.length], land: land3 ? [land3.count, land3.waiting] : 0, things, meshes: meshes.size, draws: opaque.length + blended.length, space, parts: [...parts.values()].filter(Boolean).length, fallbacks: [...parts.values()].filter((p) => p?.fallback).length, problems: problems.length, stubbed: [...stubbed] })
  }
  const zeroBuf = device.createBuffer({ size: 256, usage: GPUBufferUsage.VERTEX })
  // (a phone draws as soon as there is ground and sky, and each thing from when it is made)
  let allIn = false
  const rest = Promise.all([ready, scatterReady]).then(() => { allIn = true })
  rest.catch((e) => { allIn = true; report('making', String(e?.message || e).slice(0, 200)) })
  await Promise.all([landReady, fsReady, ...(phone && !serial ? [] : [rest])])
  // (for looking into: what meshes are kept, by key, and how many corners each)
  const kept = () => [...meshes].map(([k, m]) => [k.slice(0, 300), m ? m.count : 0])
  const solidBytes = () => { let n = 0; for (const a of solidTris.values()) n += a?.byteLength || 0; return n }
  // (while the cover is up: everyone there is made at once, one a picture; made: none is left to make)
  return { get people() { return `people ${able ? apart.state : apart?.state || 'here'}, ${filesRead} read, ${madeHere} here, ${making.size + coming.size} coming${apart?.said ? '\n' + apart.said : ''}` }, set costly(v) { costly = v }, set idle(v) { idle = v }, set hurry(v) { hurry = v }, set calm(v) { eased = v }, get shading() { return laterBusy }, get made() { return allIn && !pressing && !(landPart && land3?.waiting) && (able ? !missing && !thinning : !unmade) }, get later() { return [later.size, shadeWanted.size, laterBusy, pressing, frameNo] }, frame, rayAt, unpointed, stats, problems, device, kept, readsOf, solidBytes }
}

function num(v) { return typeof v === 'number' ? v : typeof v === 'boolean' ? +v : Number(v) || 0 }

// perspective * view (column-major for WGSL, depth 0..1) and its inverse
// a compiler's error in the words the fixes read (Chrome's): Safari says a call's argument count without its
// name ("funtion call has too many arguments: expected 1, found 2", its own spelling): the name is the call's at
// the error, or the first on its line
function saidAs(e, code) {
  const line = code.split('\n')[e.lineNum - 1] || '', pos = Math.max(0, (e.linePos || 1) - 1)
  const skip = /^(if|for|while|switch|return|vec[234][fiuh]?|mat\dx\d[fh]?|array|f32|u32|i32|bool|select|fract|min|max|clamp|mix|abs|floor|ceil|sin|cos|pow|sqrt|normalize|length|dot|cross|smoothstep|step|exp|log)$/
  const calls = (t) => [...t.matchAll(/([A-Za-z_]\w*)\s*\(/g)].map((c) => c[1]).filter((n) => !skip.test(n))
  // the call whose parentheses hold the place at pos
  const around = () => { let depth = 0; for (let i = pos - 1; i >= 0; i--) { const c = line[i]; if (c === ')') depth++; else if (c === '(') { if (depth) depth--; else { const m = /([A-Za-z_]\w*)\s*$/.exec(line.slice(0, i)); if (m && !skip.test(m[1])) return m[1] } } } return calls(line)[0] }
  let m = /fu?n?c?tion call has too (many|few) arguments: expected (\d+), found (\d+)/i.exec(e.message)
  if (m) { const at = calls(line.slice(pos))[0] || calls(line)[0]; return at ? `too ${m[1]} arguments in call to '${at}', expected ${m[2]}, got ${m[3]}` : e.message }
  m = /type in function call does not match parameter type: expected '([^']+)', found '([^']+)'/.exec(e.message)
  if (m) { const at = around(); return at ? `type mismatch for argument 1 in call to '${at}', expected '${m[1]}', got '${m[2]}'` : e.message }
  // Safari names a missing value and a missing type alike: 'unresolved identifier'
  m = /unresolved identifier '(\w+)'/.exec(e.message)
  if (m) return `unresolved value '${m[1]}'`
  return e.message
}

function viewProj(at, rot, fov, aspect, tall = 0) {
  const R = rotYXZ(rot[0], rot[1], rot[2])
  const rx = [R[0], R[4], R[8]], uy = [R[1], R[5], R[9]], bz = [R[2], R[6], R[10]]
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const V = [rx[0], rx[1], rx[2], -dot(rx, at), uy[0], uy[1], uy[2], -dot(uy, at), bz[0], bz[1], bz[2], -dot(bz, at), 0, 0, 0, 1]
  const near = 0.05, far = 9000, f = 1 / Math.tan(fov / 2)
  const P = [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, far / (near - far), (near * far) / (near - far), 0, 0, -1, 0]
  if (tall) { const deep = 2000; P.splice(0, 16, 2 / (tall * aspect), 0, 0, 0, 0, 2 / tall, 0, 0, 0, 0, -1 / (2 * deep), 0.5, 0, 0, 0, 1) }
  const M = mul4(P, V)
  return { vp: colMajor(M), inv: colMajor(invert4(M)), R }
}
function mul4(A, B) { const M = new Array(16); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { let s = 0; for (let k = 0; k < 4; k++) s += A[r * 4 + k] * B[k * 4 + c]; M[r * 4 + c] = s } return M }
function colMajor(M) { const o = new Array(16); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[c * 4 + r] = M[r * 4 + c]; return o }
function invert4(m) {
  const a = m.slice(), inv = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  for (let c = 0; c < 4; c++) {
    let p = c; for (let r = c + 1; r < 4; r++) if (Math.abs(a[r * 4 + c]) > Math.abs(a[p * 4 + c])) p = r
    for (let k = 0; k < 4; k++) { [a[c * 4 + k], a[p * 4 + k]] = [a[p * 4 + k], a[c * 4 + k]];[inv[c * 4 + k], inv[p * 4 + k]] = [inv[p * 4 + k], inv[c * 4 + k]] }
    const d = a[c * 4 + c] || 1e-12
    for (let k = 0; k < 4; k++) { a[c * 4 + k] /= d; inv[c * 4 + k] /= d }
    for (let r = 0; r < 4; r++) if (r !== c) { const f = a[r * 4 + c]; for (let k = 0; k < 4; k++) { a[r * 4 + k] -= f * a[c * 4 + k]; inv[r * 4 + k] -= f * inv[c * 4 + k] } }
  }
  return inv
}
