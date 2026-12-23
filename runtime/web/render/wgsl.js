// Composes a game's shader strings into WebGPU modules, by the reference's shader contract:
// functions, structs, consts and vars are shared by name across every shader string; vertex, fragment,
// keep, overlay and VertexOutput belong to each file. The porter supplies the documented built-ins
// (camera, things' fields, toWorld, rotate, tint, hash, quad, ...) and its own lib/light and lib/mesh
// material. All of this is the porter's own WGSL.

const OWN = new Set(['vertex', 'fragment', 'keep', 'overlay', 'VertexOutput'])

// ---- a small WGSL top-level parser -----------------------------------------------------------------
export function stripComments(s) {
  let out = '', i = 0
  while (i < s.length) {
    if (s[i] === '/' && s[i + 1] === '/') { while (i < s.length && s[i] !== '\n') i++; continue }
    if (s[i] === '/' && s[i + 1] === '*') { let d = 1; i += 2; while (i < s.length && d) { if (s[i] === '/' && s[i + 1] === '*') { d++; i += 2 } else if (s[i] === '*' && s[i + 1] === '/') { d--; i += 2 } else i++ } out += ' '; continue }
    out += s[i++]
  }
  return out
}
// -> [{ kind, name, text }]
export function topLevel(src) {
  const s = stripComments(src), items = []
  let i = 0
  const ws = () => { while (i < s.length && /\s|;/.test(s[i])) i++ }
  while (true) {
    ws()
    if (i >= s.length) break
    const start = i
    // attributes
    while (s[i] === '@') { i++; while (/\w/.test(s[i])) i++; ws0(); if (s[i] === '(') i = matchParen(s, i, '(', ')') + 1; ws0() }
    const m = /^(fn|struct|const|var|override|alias|enable|requires|diagnostic|let)\b/.exec(s.slice(i, i + 12))
    if (!m) { // unknown text: skip to the next ; or }
      while (i < s.length && s[i] !== ';' && s[i] !== '}') i++
      i++
      continue
    }
    const kind = m[1]
    let name = ''
    if (kind === 'fn' || kind === 'struct') {
      const nm = /^(?:fn|struct)\s+([A-Za-z_]\w*)/.exec(s.slice(i))
      name = nm?.[1] || ''
      const b = s.indexOf('{', i)
      if (b < 0) break
      i = matchParen(s, b, '{', '}') + 1
    } else {
      const nm = /^(?:const|var(?:\s*<[^>]*>)?|override|alias|let)\s+([A-Za-z_]\w*)/.exec(s.slice(i))
      name = nm?.[1] || ''
      let d = 0
      while (i < s.length) { const ch = s[i]; if (ch === '(' || ch === '{' || ch === '[') d++; else if (ch === ')' || ch === '}' || ch === ']') d--; else if (ch === ';' && d <= 0) break; i++ }
      i++
    }
    items.push({ kind: kind === 'let' ? 'const' : kind, name, text: s.slice(start, i).trim().replace(/^let\b/, 'const') })
    function ws0() { while (i < s.length && /\s/.test(s[i])) i++ }
  }
  return items
}
export function matchParen(s, i, open, close) {
  let d = 0
  for (; i < s.length; i++) { if (s[i] === open) d++; else if (s[i] === close && --d === 0) return i }
  return s.length - 1
}
const IDENT = /[A-Za-z_]\w*/g
export const idents = (t) => new Set(t.match(IDENT) || [])

export function structFields(text) {
  const b = text.indexOf('{'), e = text.lastIndexOf('}')
  const body = text.slice(b + 1, e)
  const out = []
  let d = 0, cur = ''
  for (const ch of body) { if (ch === '<' || ch === '(') d++; if (ch === '>' || ch === ')') d--; if (ch === ',' && d === 0) { out.push(cur); cur = '' } else cur += ch }
  out.push(cur)
  return out.map((f) => f.replace(/@\w+(\([^)]*\))?/g, '').trim()).filter(Boolean).map((f) => { const k = f.indexOf(':'); return { name: f.slice(0, k).trim(), type: f.slice(k + 1).trim() } })
}
function fnSig(text) {
  const m = /^fn\s+\w+\s*\(([^)]*)\)\s*(?:->\s*([^{]+))?\{/.exec(text.replace(/@\w+(\([^)]*\))?/g, '').trim())
  return m ? { params: m[1].split(',').map((p) => p.trim()).filter(Boolean), ret: (m[2] || '').trim() } : null
}

// ---- the porter's built-ins -----------------------------------------------------------------------
export const CAMERA_STRUCT = `struct Camera_ { matrix: mat4x4f, inverse: mat4x4f, at: vec3f, time: f32, forward: vec3f, dt: f32, right: vec3f, fov: f32, up: vec3f, space: f32, resolution: vec2f, detail: f32, peak: f32, viewport: vec4f, display: f32, me: f32, lamps: u32, sun: vec4f, sunColor: vec4f, origin: vec3i, slot: u32, thing: Thing }`
// thing is last: in a uniform buffer a struct member needs 16 bytes to itself (WebKit enforces it; so does the spec)
export const CAMERA_FLOATS = 16 + 16 + 4 + 4 + 4 + 4 + 4 + 4 + 4 + 4 + 4 + 4 + 4 // 76

export let PRELUDE = `
struct Thing { slot: u32 }
${CAMERA_STRUCT}
@group(0) @binding(0) var<uniform> camera: Camera_;
@group(0) @binding(1) var<storage, read> things_: array<f32>;
@group(0) @binding(2) var<uniform> lamps_: array<vec4f, 141>;
@group(0) @binding(3) var repeatSampler: sampler;
@group(0) @binding(4) var clampSampler: sampler;
@group(0) @binding(9) var linearSampler: sampler;
@group(0) @binding(10) var nearestSampler: sampler;
@group(0) @binding(5) var<storage, read> bones_: array<vec4f>;
@group(0) @binding(6) var surfColor_: texture_2d_array<f32>;
@group(0) @binding(7) var surfNormal_: texture_2d_array<f32>;
@group(0) @binding(8) var surfOrm_: texture_2d_array<f32>;
`
// The sun's own picture of depth, where this device can carry it: two more things every shader is given.
// how tall the body is that a game's own people are made on, in meters, as its shaders reckon with it
export function tall(m) { PRELUDE = PRELUDE.replace(/const avatarTall = [\d.]+;/, `const avatarTall = ${m > 0 ? Number(m).toFixed(4) : '1.8'};`) }
export function withShadows() { if (!PRELUDE.includes('shadowMap_')) PRELUDE += '@group(0) @binding(11) var shadowMap_: texture_depth_2d;\n@group(0) @binding(12) var shadowSampler: sampler_comparison;\n' }
// size: that picture's own, taps: how many places round one are asked (each is four corners, smoothed)
// (near: how far before a thing its shadow starts, of 400 m. Little on what lies flat, so a shadow meets the feet that
// throw it; more on a body, whose own shape would else speckle it)
export const sunReachOf = (size, taps) => `fn sunReach(at: vec3f) -> f32 { return sunNear_(at, .0002); }
fn sunNear_(at: vec3f, near: f32) -> f32 {
  let m = mat4x4f(lamps_[137], lamps_[138], lamps_[139], lamps_[140]); let p = (m * vec4f(at, 1.)).xyz;
  let edge = max(abs(p.x), abs(p.y)); if (lamps_[136].z < .5 || edge > .99 || p.z > 1. || p.z < 0.) { return 1.; }
  let uv = vec2f(p.x * .5 + .5, .5 - p.y * .5); var lit = 0.; let t = 1. / ${size}.;
  ${taps === 1 ? 'lit = 4. * textureSampleCompareLevel(shadowMap_, shadowSampler, uv, p.z - near);' : 'for (var i = 0u; i < 4u; i++) { let o = vec2f(f32(i & 1u) - .5, f32(i >> 1u) - .5) * t * 1.6; lit += textureSampleCompareLevel(shadowMap_, shadowSampler, uv + o, p.z - near); }'}
  return mix(lit * .25, 1., smoothstep(.8, .99, edge));
}`
// shared built-in functions, pulled in by name when referenced (SLOT_ and THINGS_ are filled in per frame layout)
export function builtins(slotSize) {
  return `
const SLOT_: u32 = ${slotSize}u;
fn F_(k: Thing, o: u32) -> f32 { let i = k.slot * SLOT_ + o; if (k.slot == 0xffffffffu || i >= arrayLength(&things_)) { return 0.; } return things_[i]; }
fn T_(f: f32) -> Thing { if (f < 0.) { return Thing(0xffffffffu); } return Thing(u32(f + .5)); }
fn at_space(k: Thing) -> f32 { return F_(k, 0u); }
fn at_x(k: Thing) -> f32 { return F_(k, 1u); }
fn at_y(k: Thing) -> f32 { return F_(k, 2u); }
fn at_z(k: Thing) -> f32 { return F_(k, 3u); }
fn size_x(k: Thing) -> f32 { return F_(k, 4u); }
fn size_y(k: Thing) -> f32 { return F_(k, 5u); }
fn size_z(k: Thing) -> f32 { return F_(k, 6u); }
fn rotation_x(k: Thing) -> f32 { return F_(k, 7u); }
fn rotation_y(k: Thing) -> f32 { return F_(k, 8u); }
fn rotation_z(k: Thing) -> f32 { return F_(k, 9u); }
fn color_l(k: Thing) -> f32 { return F_(k, 10u); }
fn color_c(k: Thing) -> f32 { return F_(k, 11u); }
fn color_h(k: Thing) -> f32 { return F_(k, 12u); }
fn tint(k: Thing) -> vec3f { return vec3f(F_(k, 13u), F_(k, 14u), F_(k, 15u)); }
fn player(k: Thing) -> f32 { return F_(k, 16u); }
fn velocity_x(k: Thing) -> f32 { return F_(k, 17u); }
fn velocity_y(k: Thing) -> f32 { return F_(k, 18u); }
fn velocity_z(k: Thing) -> f32 { return F_(k, 19u); }
fn me() -> f32 { return camera.me; }
// a picture of depth alone (a shadow's) asks less of a shader: the porter draws every picture in full
const isDepth_ = false;
fn has(t: Thing) -> bool { return t.slot != 0xffffffffu; }
fn same(a: Thing, b: Thing) -> bool { return a.slot == b.slot; }
fn rotate(v: vec3f, k: Thing) -> vec3f {
  let x = rotation_x(k); let y = rotation_y(k); let z = rotation_z(k);
  let cz = cos(z); let sz = sin(z); var p = vec3f(v.x * cz - v.y * sz, v.x * sz + v.y * cz, v.z);
  let cx = cos(x); let sx = sin(x); p = vec3f(p.x, p.y * cx - p.z * sx, p.y * sx + p.z * cx);
  let cy = cos(y); let sy = sin(y); return vec3f(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);
}
// (a file drawn once is of no thing: its places are meters)
fn toWorld(p: vec3f, k: Thing) -> vec3f { if (k.slot == 0xffffffffu) { return p; } return rotate(p * vec3f(size_x(k), size_y(k), size_z(k)), k) + vec3f(at_x(k), at_y(k), at_z(k)); }
fn worldNormal(n: vec3f, k: Thing) -> vec3f { return normalize(rotate(n / max(abs(vec3f(size_x(k), size_y(k), size_z(k))), vec3f(1e-6)), k)); }
// what shapes and paints everyone, until a game says its own
fn avatarAt(at: vec3f, k: Thing, rest: vec3f, worn: f32) -> vec3f { return at; }
fn avatarOver(color: vec3f, k: Thing, rest: vec3f, facing: f32, pixel: vec2f) -> vec3f { return color; }
const avatarTall = 1.8;
// lib/noise in a shader, as its JavaScript: -1 to 1
fn latticeN_(p: vec3i) -> f32 { var n = p.x * 374761393 + p.y * 668265263 + p.z * 1440662683; n = (n ^ i32(u32(n) >> 13u)) * 1274126177; return f32(u32(n) ^ (u32(n) >> 16u)) / 4294967295.; }
fn noise2(x: f32, y: f32) -> f32 { let t = fract(vec2f(x, y)); let f = round(vec2f(x, y) - t); let s = t * t * (3. - 2. * t); let i = vec3i(vec2i(f), 0);
  return mix(mix(latticeN_(i), latticeN_(i + vec3i(1, 0, 0)), s.x), mix(latticeN_(i + vec3i(0, 1, 0)), latticeN_(i + vec3i(1, 1, 0)), s.x), s.y) * 2. - 1.; }
fn noise3(x: f32, y: f32, z: f32) -> f32 { let t = fract(vec3f(x, y, z)); let f = round(vec3f(x, y, z) - t); let s = t * t * (3. - 2. * t); let i = vec3i(f);
  let a = mix(mix(latticeN_(i), latticeN_(i + vec3i(1, 0, 0)), s.x), mix(latticeN_(i + vec3i(0, 1, 0)), latticeN_(i + vec3i(1, 1, 0)), s.x), s.y);
  let b = mix(mix(latticeN_(i + vec3i(0, 0, 1)), latticeN_(i + vec3i(1, 0, 1)), s.x), mix(latticeN_(i + vec3i(0, 1, 1)), latticeN_(i + vec3i(1, 1, 1)), s.x), s.y); return mix(a, b, s.z) * 2. - 1.; }
fn hash(a: u32, b: u32) -> vec4f {
  var v = vec4u(a, b, a ^ 0x9e3779b9u, b + 0x7f4a7c15u) * 1664525u + 1013904223u;
  v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
  v = v ^ (v >> vec4u(16u));
  v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
  return vec4f(v >> vec4u(8u)) / 16777216.;
}
fn quad(i: u32) -> vec2f { let c = array<vec2f, 6>(vec2f(0., 0.), vec2f(1., 0.), vec2f(1., 1.), vec2f(0., 0.), vec2f(1., 1.), vec2f(0., 1.)); return c[i % 6u]; }
fn fullscreen(i: u32) -> vec4f { let c = array<vec2f, 3>(vec2f(-1., -1.), vec2f(3., -1.), vec2f(-1., 3.)); return vec4f(c[i % 3u], 0., 1.); }
fn pixels(length: f32, at: vec3f) -> f32 { if (camera.fov <= 0.) { return length * camera.resolution.y * abs(camera.matrix[0][0] * camera.right.x + camera.matrix[1][0] * camera.right.y + camera.matrix[2][0] * camera.right.z) * .5 * camera.resolution.x / camera.resolution.y; } return length * camera.resolution.y / (2. * tan(camera.fov * .5) * max(distance(at, camera.at), 1e-3)); }
fn hidden(at: vec3f) -> bool { return false; }
fn fogged(color: vec3f, at: vec3f) -> vec3f { return color; }
fn scene(uv: vec2f) -> vec4f { return vec4f(0.); }
fn depth(uv: vec2f) -> f32 { return 1e4; }
fn afloat(p: vec3f, k: Thing) -> vec3f { return p; }
fn blackout(k: Thing) -> f32 { return 0.; }
// lib/avatar's bones: a person's joints in the world and their turns, from the porter's motion
fn boneBase_(k: Thing) -> i32 { return i32(F_(k, 20u)); }
// lib/motion's body: over 0 once the thing has posed bones this picture
fn motion_body_first(k: Thing) -> f32 { return select(0., 1., boneBase_(k) >= 0); }
fn boneBox_(k: Thing) -> f32 { let b = boneBase_(k); if (b < 0) { return 1.; } let w = bones_[u32(b)].w; return select(max(w, 1e-3), 1., w < 0.); }
// a skeleton of the game's own says how many bones it has as less than nothing; a person has 18
fn boneOwn_(k: Thing) -> bool { let b = boneBase_(k); if (b < 0) { return false; } return bones_[u32(b)].w < 0.; }
fn boneCount_(k: Thing) -> u32 { let b = boneBase_(k); if (b < 0) { return 18u; } let w = bones_[u32(b)].w; return select(18u, u32(-w + .5), w < 0.); }
fn boneAt(k: Thing, i: u32) -> vec3f { let b = boneBase_(k); if (b < 0) { return vec3f(at_x(k), at_y(k), at_z(k)); } return bones_[u32(b) + i * 2u].xyz; }
// a bone's turn as the world sees it; boneTurn, the contract's, is in the body's own frame: a shader
// turns it into the world with rotate(q.xyz, k), as games do
fn boneTurnWorld_(k: Thing, i: u32) -> vec4f { let b = boneBase_(k); if (b < 0) { return vec4f(0., 0., 0., 1.); } return bones_[u32(b) + i * 2u + 1u]; }
fn quatMul_(a: vec4f, b: vec4f) -> vec4f { return vec4f(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz)); }
fn turnOf_(k: Thing) -> vec4f {
  let x = rotation_x(k) * .5; let y = rotation_y(k) * .5; let z = rotation_z(k) * .5;
  return quatMul_(quatMul_(vec4f(0., sin(y), 0., cos(y)), vec4f(sin(x), 0., 0., cos(x))), vec4f(0., 0., sin(z), cos(z)));
}
fn boneTurn(k: Thing, i: u32) -> vec4f { let b = boneBase_(k); if (b < 0) { return vec4f(0., 0., 0., 1.); } let t = turnOf_(k); return quatMul_(vec4f(-t.xyz, t.w), bones_[u32(b) + i * 2u + 1u]); }
fn motionTurns(q: vec4f, v: vec3f) -> vec3f { let t = 2. * cross(q.xyz, v); return v + q.w * t + cross(q.xyz, t); }
// lib/motion's skin, the porter's: a point of a person's body at rest (box units, feet at y -.5, facing -z),
// carried by its bones as they are posed this picture, back in the same units. The rest skeleton is a
// player's own rig in a 1.8 m box.
const restJoints_ = array<vec3f, 18>(vec3f(0, 0, 0), vec3f(0, 0.9834, 0), vec3f(0, 1.0957, 0), vec3f(0, 1.2531, 0), vec3f(0, 1.5341, 0), vec3f(0, 1.6304, 0), vec3f(-0.1771, 1.4122, 0), vec3f(-0.351, 1.2383, 0), vec3f(-0.5036, 1.0857, 0), vec3f(0.1771, 1.4122, 0), vec3f(0.351, 1.2383, 0), vec3f(0.5036, 1.0857, 0), vec3f(-0.1168, 0.9569, 0), vec3f(-0.1168, 0.5415, 0), vec3f(-0.1001, 0.0909, 0), vec3f(0.1168, 0.9569, 0), vec3f(0.1168, 0.5415, 0), vec3f(0.1001, 0.0909, 0));
fn unrotate_(v: vec3f, k: Thing) -> vec3f {
  let x = rotation_x(k); let y = rotation_y(k); let z = rotation_z(k);
  let cy = cos(y); let sy = sin(y); var p = vec3f(v.x * cy - v.z * sy, v.y, v.x * sy + v.z * cy);
  let cx = cos(x); let sx = sin(x); p = vec3f(p.x, p.y * cx + p.z * sx, -p.y * sx + p.z * cx);
  let cz = cos(z); let sz = sin(z); return vec3f(p.x * cz + p.y * sz, -p.x * sz + p.y * cz, p.z);
}
fn boneRest_(k: Thing, i: u32) -> vec3f { let b = boneBase_(k); if (b < 0) { return restJoints_[min(i, 17u)]; } return bones_[u32(b) + boneCount_(k) * 2u + i].xyz; }
struct MotionSkin { at: vec3f, normal: vec3f }
// lib/motion/skin's: the thing's own size, each way (meters a box unit), by which a skinned point at rest is a point in meters
fn motionSize(k: Thing) -> vec3f { return max(vec3f(size_x(k), size_y(k), size_z(k)), vec3f(1e-9)); }
fn motionSkin(p: vec3f, n: vec3f, b: vec4u, w: vec4f, k: Thing) -> MotionSkin {
  var s: MotionSkin; s.at = p; s.normal = n;
  if (boneBase_(k) < 0) { return s; }
  let own = boneOwn_(k); let count = boneCount_(k);
  let rest = select(vec3f(p.x, p.y + .5, p.z) * 1.8, p, own);
  let meters = select(vec3f(boneBox_(k)), motionSize(k), own);
  var at = vec3f(0.); var nn = vec3f(0.); var total = 0.;
  for (var i = 0u; i < 4u; i++) {
    let wi = w[i]; if (wi <= 0.) { continue; }
    let bi = select(min(1u, count - 1u), b[i], b[i] < count);
    let q = boneTurnWorld_(k, bi);
    at += wi * (boneAt(k, bi) + motionTurns(q, (rest - boneRest_(k, bi)) * meters));
    nn += wi * motionTurns(q, n);
    total += wi;
  }
  if (total <= 0.) { return s; }
  let world = at / total;
  let size = max(abs(vec3f(size_x(k), size_y(k), size_z(k))), vec3f(1e-6));
  s.at = unrotate_(world - vec3f(at_x(k), at_y(k), at_z(k)), k) / size;
  s.normal = normalize(unrotate_(nn, k));
  return s;
}
// lib/motion's: a point or a normal of a body at rest, carried by one bone or by up to four
fn boned(p: vec3f, bone: u32, k: Thing) -> vec3f { return motionSkin(p, vec3f(0., 1., 0.), vec4u(bone, 0u, 0u, 0u), vec4f(1., 0., 0., 0.), k).at; }
fn bonedNormal(n: vec3f, bone: u32, k: Thing) -> vec3f { return motionSkin(vec3f(0.), n, vec4u(bone, 0u, 0u, 0u), vec4f(1., 0., 0., 0.), k).normal; }
fn skinned(p: vec3f, b: vec4u, w: vec4f, k: Thing) -> vec3f { return motionSkin(p, vec3f(0., 1., 0.), b, w, k).at; }
fn skinnedNormal(n: vec3f, b: vec4u, w: vec4f, k: Thing) -> vec3f { return motionSkin(vec3f(0.), n, b, w, k).normal; }
fn faceNormal(n: vec3f) { }
fn outGlass_(c: vec3f) -> vec3f { let x = clamp(c, vec3f(0.), vec3f(1.)); return select(1.055 * pow(x, vec3f(1. / 2.4)) - .055, x * 12.92, x <= vec3f(.0031308)); }
fn srgbIn_(c: vec3f) -> vec3f { return pow(max(c, vec3f(0.)), vec3f(2.2)); }
fn faceView_(n: vec3f, at: vec3f) -> vec3f { let m = normalize(n); return select(-m, m, dot(m, select(camera.at - at, -camera.forward, camera.fov <= 0.)) >= 0.); }
// a store surface, laid on in world space from three sides, every 'meters'; no derivatives, so it
// can be read anywhere in a fragment: its level comes from the distance
struct Surface { color: vec3f, normal: vec3f, roughness: f32, metalness: f32, height: f32 }
fn surfaceAt_(name: u32, at: vec3f, n0: vec3f, meters: f32) -> Surface { return surfaceNear_(name, at, n0, meters, distance(at, camera.at)); }
fn surfaceNear_(name: u32, at: vec3f, n0: vec3f, meters: f32, away: f32) -> Surface {
  let n = normalize(n0);
  var w = pow(abs(n), vec3f(4.)); w = w / max(w.x + w.y + w.z, 1e-4);
  let layer = i32(min(name, textureNumLayers(surfColor_) - 1u));
  let m = max(meters, 1e-3);
  let foot = away * 2. * tan(camera.fov * .5) / max(camera.resolution.y, 1.) / m * 512.;
  let lod = clamp(log2(max(foot, 1e-4)), 0., 9.);
  let ux = at.zy / m; let uy = at.xz / m; let uz = at.xy / m;
  let c = textureSampleLevel(surfColor_, repeatSampler, ux, layer, lod).rgb * w.x + textureSampleLevel(surfColor_, repeatSampler, uy, layer, lod).rgb * w.y + textureSampleLevel(surfColor_, repeatSampler, uz, layer, lod).rgb * w.z;
  let o = textureSampleLevel(surfOrm_, repeatSampler, ux, layer, lod).rgb * w.x + textureSampleLevel(surfOrm_, repeatSampler, uy, layer, lod).rgb * w.y + textureSampleLevel(surfOrm_, repeatSampler, uz, layer, lod).rgb * w.z;
  let tx = textureSampleLevel(surfNormal_, repeatSampler, ux, layer, lod).xy * 2. - 1.;
  let ty = textureSampleLevel(surfNormal_, repeatSampler, uy, layer, lod).xy * 2. - 1.;
  let tz = textureSampleLevel(surfNormal_, repeatSampler, uz, layer, lod).xy * 2. - 1.;
  var s: Surface;
  s.color = c;
  s.normal = normalize(n + vec3f(0., tx.y, tx.x) * w.x * sign(n.x) + vec3f(ty.x, 0., ty.y) * w.y * sign(n.y) + vec3f(tz.x, tz.y, 0.) * w.z * sign(n.z));
  s.roughness = o.r; s.metalness = o.g; s.height = o.b;
  return s;
}
// the same laid on a thing itself, turning with it: its tiles stay in line on every side
fn surfaceTiled(name: u32, c: VertexOutput, at: vec3f, meters: f32) -> Surface {
  var s = surfaceNear_(name, at, unrotate_(faceView_(c.normal, c.at), c.thing), meters, distance(c.at, camera.at));
  s.normal = rotate(s.normal, c.thing);
  return s;
}
// two surfaces, the higher of them showing, over a seam as wide as said
fn blend(a: Surface, b: Surface, t: f32, seam: f32) -> Surface {
  let k = clamp((b.height + t * 2. - 1. - a.height) / max(seam, 1e-3) * .5 + .5, 0., 1.) * step(1e-4, t); let m = select(k, 1., t >= 1.);
  return Surface(mix(a.color, b.color, m), normalize(mix(a.normal, b.normal, m)), mix(a.roughness, b.roughness, m), mix(a.metalness, b.metalness, m), mix(a.height, b.height, m));
}
// lib/light, the porter's own: a sun from a light/sun thing, lamps from light/lamp things
fn sunDirection() -> vec3f { return normalize(camera.sun.xyz); }
fn sunlight(at: vec3f, normal: vec3f) -> vec3f { return camera.sunColor.rgb * max(dot(normal, sunDirection()), 0.) * sunNear_(at + normal * .03 * (1. - smoothstep(.6, .9, normal.y)), mix(.0004, .00004, smoothstep(.6, .9, normal.y))); }
fn sunReach(at: vec3f) -> f32 { return 1.; }
fn sunNear_(at: vec3f, near: f32) -> f32 { return 1.; }
// how much of a light one way a surface sends back along another: a spot, small where it is smooth
fn glint(way: vec3f, to: vec3f, rough: f32) -> f32 { let tight = 2. / max(rough * rough, .0005); return pow(max(dot(normalize(way), normalize(to)), 0.), tight) * min(tight * .02 + .1, 4.); }
// what a surface sends back of the lamps along a way, the narrower the smoother it is
fn lampsAt(at: vec3f, normal: vec3f, way: vec3f, rough: f32) -> vec3f {
  var sum = vec3f(0.); let tight = 2. / max(rough * rough, .0005);
  for (var i = 0u; i < min(camera.lamps, 64u); i++) {
    let p = lamps_[i * 2u]; let c = lamps_[i * 2u + 1u]; let d = p.xyz - at; if (dot(d, d) >= p.w * p.w) { continue; } let r = length(d); let l = d / max(r, 1e-3);
    let fall = clamp(1. - pow(r / max(p.w, .01), 4.), 0., 1.);
    sum += c.rgb * step(0., dot(normal, l)) * pow(max(dot(way, l), 0.), tight) * min(tight * .02 + .1, 4.) * fall * fall / (r * r + 1.);
  }
  return sum;
}
fn lamplight(at: vec3f, normal: vec3f) -> vec3f {
  var sum = vec3f(0.);
  for (var i = 0u; i < min(camera.lamps, 64u); i++) {
    let p = lamps_[i * 2u]; let c = lamps_[i * 2u + 1u];
    let d = p.xyz - at; if (dot(d, d) >= p.w * p.w) { continue; } let r = length(d);
    let fall = clamp(1. - pow(r / max(p.w, .01), 4.), 0., 1.);
    sum += c.rgb * max(dot(normal, d / max(r, 1e-3)), 0.) * fall * fall / (r * r + 1.);
  }
  return sum;
}
// the light of the game's own sky (its fn environment, else fn sky), gathered from six sides now and then; the last six of lamps_
fn skyCube_(n: vec3f) -> vec3f { let w = n * n; return lamps_[select(131u, 130u, n.x >= 0.)].rgb * w.x + lamps_[select(133u, 132u, n.y >= 0.)].rgb * w.y + lamps_[select(135u, 134u, n.z >= 0.)].rgb * w.z; }
fn ambient(at: vec3f, normal: vec3f) -> vec3f { if (lamps_[130].w > .5) { return skyCube_(normalize(normal)); } return mix(vec3f(.02, .022, .028), vec3f(.07, .09, .13), normal.y * .5 + .5) * (1. + .5 * camera.sunColor.a); }
fn specular(at: vec3f, normal: vec3f, roughness: f32, f0: vec3f) -> vec3f {
  let v = normalize(camera.at - at); let l = sunDirection(); let h = normalize(l + v);
  let a = max(roughness * roughness, .002); let nh = max(dot(normal, h), 0.); let nl = max(dot(normal, l), 0.);
  let dd = nh * nh * (a * a - 1.) + 1.; let D = a * a / (3.14159 * dd * dd);
  let F = f0 + (1. - f0) * pow(1. - max(dot(h, v), 0.), 5.);
  return F * D * nl * camera.sunColor.rgb * .25 + F * ambient(at, reflect(-v, normal)) * (1. - roughness);
}
`
}
export const DEFAULT_LIT = `struct Lit { color: vec3f, at: vec3f, normal: vec3f, roughness: f32, metalness: f32, emissive: vec3f }
fn lit(s: Lit) -> vec4f { return vec4f(s.color + s.emissive, 1.); }`

// Painted_, made to fit whichever Lit the game declared.
// Painted_ is what a lib/mesh material's fragment returns; litOf_ turns it into the game's Lit.
export function paintedFn(litFields) {
  const have = new Set(litFields.map((f) => f.name))
  const set = ['color', 'at', 'normal', 'roughness', 'metalness', 'emissive', 'alpha'].filter((n) => have.has(n)).map((n) => `s.${n} = p.${n};`).join(' ')
  return `struct Painted_ { color: vec3f, at: vec3f, normal: vec3f, roughness: f32, metalness: f32, emissive: vec3f, alpha: f32, solid: bool }
// a fragment may say how much of the sky reaches it (occlusion) and how its flesh lets light through
// (soft_): the porter darkens its color by the first and lets the second be
var<private> occlusion_: f32 = 1.;
fn occlusion(a: f32) { occlusion_ = clamp(a, 0., 1.); }
fn soft_(a: f32, tone: vec3f) { }
fn litOf_(p: Painted_) -> Lit { var s: Lit; ${set}${have.has('color') ? ' s.color = s.color * occlusion_;' : ''} return s; }`
}

// ---- shared declarations from every shader string --------------------------------------------------
export function collectShared(texts) {
  const shared = new Map()
  for (const t of texts) for (const it of topLevel(t)) if (it.name && !OWN.has(it.name) && !shared.has(it.name)) shared.set(it.name, it)
  return shared
}

// Everything `seed` needs, in dependency order, from the pool.
export function closure(seedText, pool) {
  const out = [], seen = new Set()
  const visit = (name) => {
    if (seen.has(name)) return
    seen.add(name)
    const it = pool.get(name)
    if (!it) return
    for (const id of idents(it.text)) if (id !== name && pool.has(id)) visit(id)
    out.push(it)
  }
  for (const id of idents(seedText)) if (pool.has(id)) visit(id)
  return out
}

// ---- one file's module ---------------------------------------------------------------------------
// layout: [{ name, format }] the vertex attributes after `at`; info: { vertexCount, hasThirdParam }
// placed: each instance has a place of its own, three vec4s at locations 12 to 14, read as place0_, place1_, place2_
export function composeModule({ shaderText, pool, layout, vertexCount, extraOwn = '', placed = false, screen = false, corners = '' }) {
  const own = new Map()
  for (const it of topLevel(shaderText + '\n' + extraOwn)) if (OWN.has(it.name) && !own.has(it.name)) own.set(it.name, it)
  // (on the glass itself: its overlay is its pixel, and places are pixels from the top left)
  if (screen) { const o = own.get('overlay'); own.set('fragment', { ...o, name: 'fragment', text: o.text.replace(/\bfn\s+overlay\b/, 'fn fragment') }); own.delete('overlay') }
  // VertexOutput, augmented with what the contract gives every fragment
  let voText = own.get('VertexOutput')?.text || 'struct VertexOutput { at: vec3f }'
  const userFields = structFields(voText)
  const names = new Set(userFields.map((f) => f.name))
  const added = [['thing', 'Thing', 'Thing(0u)'], ['pixel', 'vec4f', 'vec4f()'], ['frontFacing', 'bool', 'false'], ['instanceIndex', 'u32', '0u'], ['flat', 'bool', 'false']]
  const addNormal = !names.has('normal')
  if (addNormal) added.push(['normal', 'vec3f', 'vec3f()'])
  const add = added.filter(([n]) => !names.has(n))
  const VO = `struct VertexOutput { ${[...userFields.map((f) => `${f.name}: ${f.type}`), ...add.map(([n, t]) => `${n}: ${t}`)].join(', ')} }`
  const fillers = add.map(([, , z]) => z).join(', ')
  const patchCtor = (t) => {
    let out = '', i = 0
    const re = /\bVertexOutput\s*\(/g
    let m
    while ((m = re.exec(t))) {
      const open = m.index + m[0].length - 1, close = matchParen(t, open, '(', ')')
      const inner = t.slice(open + 1, close)
      out += t.slice(i, open + 1) + (inner.trim() ? inner + ', ' + fillers : '') + ')'
      i = close + 1
      re.lastIndex = close + 1
    }
    return out + t.slice(i)
  }
  const ownFns = ['vertex', 'fragment', 'keep', 'overlay'].map((n) => own.get(n)).filter(Boolean).map((it) => ({ ...it, text: patchCtor(it.text) }))
  const vSig = own.get('vertex') && fnSig(own.get('vertex').text)
  const fSig = own.get('fragment') && fnSig(own.get('fragment').text)
  const ownText = ownFns.map((f) => f.text).join('\n')

  // VertexInput
  const viFields = [['at', 'vec3f'], ['vertexIndex', 'u32'], ...layout.map((a) => [a.name, wgslType(a.format)])]
  const VI = `struct VertexInput { ${viFields.map(([n, t]) => `${n}: ${t}`).join(', ')} }`


  // inter-stage struct
  const io = [], toIO = [], fromIO = []
  let loc = 0
  for (const f of userFields) {
    const flat = /^(u32|i32|vec[234][ui]|vec[234]<[ui]32>)$/.test(f.type)
    io.push(`@location(${loc}) ${flat ? '@interpolate(flat) ' : ''}u_${f.name}: ${f.type}`)
    toIO.push(`o.u_${f.name} = c.${f.name};`)
    fromIO.push(`c.${f.name} = io.u_${f.name};`)
    loc++
  }
  io.push(`@location(${loc++}) @interpolate(flat) thing_: u32`, `@location(${loc++}) @interpolate(flat) inst_: u32`)
  const IO = `struct IO_ { @builtin(position) pos_: vec4f, ${io.join(', ')} }`

  const attrs = layout.map((a, i) => `@location(${i + 1}) a${i}: ${wgslType(a.format)}`)
  const vbody = vertexCount
    ? `v.at = vec3f(quad(vi) - .5, 0.);`
    : `v.at = at_;`
  const callV = own.get('vertex')
    ? `let c = vertex(v${vSig && vSig.params.length < 2 ? '' : ', k'}${vSig && vSig.params.length >= 3 ? ', inst.y' : ''});`
    : `var c: VertexOutput; c.at = toWorld(v.at, k);`
  const vs = `
@vertex fn vs_(@builtin(vertex_index) vi: u32, @location(0) at_: vec3f, ${attrs.map((a) => a + ', ').join('')}${placed ? '@location(12) pl0: vec4f, @location(13) pl1: vec4f, @location(14) pl2: vec4f, ' : ''}@location(15) inst: vec2u) -> IO_ {
  ${placed ? 'place0_ = pl0; place1_ = pl1; place2_ = pl2;' : ''}
  var v: VertexInput; ${vbody} v.vertexIndex = ${corners || 'vi'}; ${layout.map((a, i) => `v.${a.name} = a${i};`).join(' ')}
  let k = Thing(inst.x);
  ${callV}
  var o: IO_; o.pos_ = ${screen ? 'vec4f(c.at.x / lamps_[136].x * 2. - 1., 1. - c.at.y / lamps_[136].y * 2., .5, 1.)' : 'camera.matrix * vec4f(c.at, 1.)'}; ${toIO.join(' ')} o.thing_ = inst.x; o.inst_ = inst.y;
  return o;
}`
  const ret = fSig?.ret || ''
  const fragOut = !own.get('fragment')
    ? 'return lit(litOf_(Painted_(tint(c.thing), c.at, c.normal, 1., 0., vec3f(), 1., true)));'
    : /^Painted_$/.test(ret) ? 'let p_ = fragment(c); let l_ = lit(litOf_(p_)); return vec4f(l_.rgb, l_.a * p_.alpha);'
    : /^Lit$/.test(ret) ? 'return lit(fragment(c));' : 'return fragment(c);'
  const fs = `
@fragment fn fs_(io: IO_, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  var c: VertexOutput; ${fromIO.join(' ')} c.thing = Thing(io.thing_); c.pixel = io.pos_; c.frontFacing = ff; c.instanceIndex = io.inst_;
  ${addNormal ? 'let tn_ = normalize(cross(dpdx(c.at), dpdy(c.at))); c.normal = select(-tn_, tn_, dot(tn_, camera.at - c.at) >= 0.);' : ''}
  ${own.get('keep') ? 'if (!keep(c)) { discard; }' : ''}
  ${fragOut}
}`
  const encode = screen ? fs.replace(fragOut, /^vec3f?$|^vec3<f32>$/.test(ret) ? 'let g_ = vec4f(fragment(c), 1.); return vec4f(outGlass_(g_.rgb), g_.a);' : 'let g_ = fragment(c); return vec4f(outGlass_(g_.rgb), g_.a);') : fs
  const cuts = own.get('keep') && !screen ? `
@fragment fn ks_(io: IO_, @builtin(front_facing) ff: bool) {
  var c: VertexOutput; ${fromIO.join(' ')} c.thing = Thing(io.thing_); c.pixel = io.pos_; c.frontFacing = ff; c.instanceIndex = io.inst_;
  if (!keep(c)) { discard; }
}` : ''
  // the shared declarations it reaches, lit and Painted_ included
  const deps = closure([VI, VO, ownText, vs, encode, cuts].join('\n'), pool)
  const code = [PRELUDE, placed ? 'var<private> place0_: vec4f; var<private> place1_: vec4f; var<private> place2_: vec4f;' : '', VI, VO, deps.map((d) => d.text).join('\n'), ownText, IO, vs, encode, cuts].join('\n')
  // which of the game's buffers each stage reads by itself (asked only where there are too many of them)
  const stage = (...names) => new Set(closure(names.map((n) => own.get(n)?.text || '').join('\n'), pool).filter((d) => d.kind === 'var').map((d) => d.name))
  return { code, stages: () => ({ corner: stage('vertex'), pixel: stage('fragment', 'keep') }), cuts: !!cuts, vars: deps.filter((d) => d.kind === 'var').map((d) => d.name), voFields: userFields }
}

export function wgslType(format) {
  const m = /^(float|uint|sint|unorm|snorm)(\d+)(?:x(\d))?$/.exec(format) || []
  const base = m[1] === 'uint' ? 'u32' : m[1] === 'sint' ? 'i32' : 'f32'
  const n = Number(m[3] || 1)
  return n === 1 ? base : `vec${n}${base === 'f32' ? 'f' : base === 'u32' ? 'u' : 'i'}`
}
export function formatComponents(format) { const m = /x(\d)$/.exec(format); return m ? Number(m[1]) : 1 }

// WGSL wants parentheses where bit operators meet arithmetic (a*3 ^ b): add them, as the game meant.
// WGSL's reserved words, which a game's compiler let it use as names: each made name_r_ wherever it stands
export const RESERVED = new Set('NULL Self abstract active alignas alignof as asm asm_fragment async attribute auto await become cast catch class co_await co_return co_yield coherent column_major common compile compile_fragment concept const_cast consteval constexpr constinit crate debugger decltype delete demote demote_to_helper do dynamic_cast enum explicit export extends extern external filter final finally friend from fxgroup get goto groupshared highp impl implements import inline instanceof interface layout lowp macro macro_rules match mediump meta mod module move mut mutable namespace new nil noexcept noinline nointerpolation non_coherent noncoherent noperspective null nullptr of operator package packoffset partition pass patch pixelfragment precise precision premerge priv protected pub public readonly ref regardless register reinterpret_cast require resource restrict self set shared sizeof smooth snorm static static_assert static_cast std subroutine super target template this thread_local throw trait try type typedef typeid typename typeof union unless unorm unsafe unsized use using varying virtual volatile wgsl where with writeonly yield'.split(' '))
const RESERVED_RE = new RegExp(`(?<![\\w@])(${[...RESERVED].join('|')})(?!\\w)`, 'g')
export const unreserved = (n) => (RESERVED.has(n) ? n + '_r_' : n)
// (and a word of the language itself, given to a value: `let loop = ...`, though not where it is the word: `loop {`)
const WORD = /\b(?:let|var|const)\s+(loop|while|for|switch|case|default|break|continue|continuing|discard|if|else|return|fn|struct|alias|override|enable|requires|diagnostic)\s*[:=]/g
export function renameReserved(code) {
  code = code.replace(RESERVED_RE, '$1_r_')
  for (const w of new Set([...code.matchAll(WORD)].map((m) => m[1]))) code = code.replace(new RegExp(`(?<![\\w@.])${w}\\b(?!\\s*[{(])`, 'g'), w + '_r_')
  return code
}
// WGSL's own functions: a field of the same name doesn't take their place
export const OWN_FUNCTIONS = new Set('abs acos acosh all any asin asinh atan atan2 atanh bitcast ceil clamp cos cosh cross degrees determinant distance dot dpdx dpdy exp exp2 faceForward floor fma fract frexp fwidth glint inverseSqrt ldexp length log log2 max min mix modf normalize pow quantizeToF16 radians reflect refract reverseBits round saturate select sign sin sinh smoothstep sqrt step tan tanh transpose trunc'.split(' '))

// && and || together, which WGSL wants bracketed: each run of && between ||s in brackets, as it binds
export function fixLogicMix(code) {
  if (!code.includes('||') || !code.includes('&&')) return code
  const topOps = (s) => { const r = []; let d = 0; for (let i = 0; i < s.length - 1; i++) { const c = s[i]; if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; else if (d === 0 && (c === '|' || c === '&') && s[i + 1] === c) { r.push([i, c]); i++ } } return r }
  const fixOne = (s) => {
    const ops = topOps(s)
    if (!ops.some(([, c]) => c === '|') || !ops.some(([, c]) => c === '&')) return s
    const parts = []; let last = 0
    for (const [i, c] of ops) if (c === '|') { parts.push(s.slice(last, i)); last = i + 2 }
    parts.push(s.slice(last))
    return parts.map((t) => (topOps(t).length ? t.replace(/^(\s*)(.*?)(\s*)$/s, '$1($2)$3') : t)).join('||')
  }
  const fixSpan = (s) => {
    let d = 0, parts = [], last = 0
    for (let i = 0; i < s.length; i++) { const c = s[i]; if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d = Math.max(0, d - 1); else if (c === ',' && d === 0) { parts.push(s.slice(last, i)); last = i + 1 } }
    parts.push(s.slice(last))
    return parts.map(fixOne).join(',')
  }
  const masks = []
  let out = code, changed = true, guard = 0
  while (changed && guard++ < 10000) { changed = false; out = out.replace(/\(([^()]*)\)/g, (m, inner) => { changed = true; masks.push('(' + fixSpan(inner) + ')'); return `\u0001${masks.length - 1}\u0002` }) }
  out = out.split(/(;|\{|\}|(?<![=!<>])=(?!=)|\breturn\b)/).map((p) => (/^(;|\{|\}|=|return)$/.test(p) ? p : fixSpan(p))).join('')
  let prev
  do { prev = out; out = out.replace(/\u0001(\d+)\u0002/g, (_, i) => masks[i]) } while (out !== prev)
  return out
}

export function fixBitMix(code) {
  if (!/[\^|&]/.test(code)) return code
  const isBit = (s, i) => {
    const c = s[i]
    if (c === '^') return true
    if (c !== '|' && c !== '&') return false
    if (s[i + 1] === c || s[i - 1] === c || s[i + 1] === '=') return false
    if (c === '&') { let j = i - 1; while (j >= 0 && s[j] === ' ') j--; if (j < 0 || '(,=<:'.includes(s[j])) return false } // &x: address-of
    return true
  }
  // rewrite one span's top level, after its inner groups
  const fixSpan = (s) => {
    if (s.includes(',')) { // each argument by itself
      let d = 0, parts = [], last = 0
      for (let i = 0; i < s.length; i++) { const c = s[i]; if ('([{<'.includes(c)) d++; else if (')]}>'.includes(c)) d = Math.max(0, d - 1); else if (c === ',' && d === 0) { parts.push(s.slice(last, i)); last = i + 1 } }
      if (parts.length) { parts.push(s.slice(last)); return parts.map(fixOne).join(',') }
    }
    return fixOne(s)
  }
  const fixOne = (s) => {
    let d = 0, cuts = []
    for (let i = 0; i < s.length; i++) {
      const c = s[i]
      if ('([{'.includes(c)) d++
      else if (')]}'.includes(c)) d--
      else if (d === 0 && isBit(s, i)) cuts.push(i)
    }
    if (!cuts.length) return s
    const segs = []
    let last = 0
    for (const c of cuts) { segs.push(s.slice(last, c)); segs.push(s[c]); last = c + 1 }
    segs.push(s.slice(last))
    const arith = (t) => { let dd = 0; for (let i = 0; i < t.length; i++) { const c = t[i]; if ('([{'.includes(c)) dd++; else if (')]}'.includes(c)) dd--; else if (dd === 0 && '*/%+'.includes(c)) return true; else if (dd === 0 && c === '-' && /[\w.)\]]\s*$/.test(t.slice(0, i))) return true } return false }
    return segs.map((t, i) => (i % 2 === 0 && arith(t) && t.trim() ? t.replace(/^(\s*)(.*?)(\s*)$/s, '$1($2)$3') : t)).join('')
  }
  // innermost parentheses first
  let out = code, guard = 0, changed = true
  const re = /\(([^()]*)\)/g
  // work on a copy where finished groups are masked, so each group is fixed once
  const masks = []
  while (changed && guard++ < 10000) {
    changed = false
    out = out.replace(re, (m, inner) => { changed = true; masks.push('(' + fixSpan(inner) + ')'); return `\u0001${masks.length - 1}\u0002` })
  }
  // statement level: between ; { } and = signs
  out = out.split(/(;|\{|\}|(?<![=!<>])=(?!=))/).map((p) => (/^(;|\{|\}|=)$/.test(p) ? p : fixSpan(p))).join('')
  let prev
  do { prev = out; out = out.replace(/\u0001(\d+)\u0002/g, (_, i) => masks[i]) } while (out !== prev)
  return out
}
