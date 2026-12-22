// The land, from a game's land/ground.js: a function of a place, asked for where it is needed. One of three:
//   blocks  voxel(x, y, z, column, up, space): a cube's surface, or null for air
//   smooth  land(x, y, z, column, cell, space): meters under the ground, negative in the air, never further from
//           0 than the surface straight up or down (so a column is searched in strides of that many meters)
//   columns column(x, z, space) alone: flat-topped columns of cubes
// over it lies what players dug and built (change). Drawing, bodies and rays all read this one land.
import { having, spawn, world } from './things.js'

export const N = 16 // cells a chunk, each way
const num = (v) => (Number.isFinite(v) ? v : 0)

export function createLand(mod) {
  const smooth = typeof mod.land === 'function', blocks = !smooth && typeof mod.voxel === 'function'
  const names = mod.surfaces && typeof mod.surfaces === 'object' ? Object.keys(mod.surfaces) : []
  const cell0 = smooth ? Math.max(0.125, (Number(mod.chunkSize) || 8) / 8) : 1
  const column = typeof mod.column === 'function' ? (x, z, s) => { const c = mod.column(x, z, s); return typeof c === 'number' ? num(c) : c } : () => 0
  const edits = [], buckets = new Map(), heard = new Set()
  const B = 16, bkey = (s, x, y, z) => s + ',' + x + ',' + y + ',' + z
  function edit(e) {
    edits.push(e)
    const h = e.half
    for (let x = Math.floor((e.at[0] - h[0] - 1) / B); x <= Math.floor((e.at[0] + h[0] + 1) / B); x++) for (let y = Math.floor((e.at[1] - h[1] - 1) / B); y <= Math.floor((e.at[1] + h[1] + 1) / B); y++) for (let z = Math.floor((e.at[2] - h[2] - 1) / B); z <= Math.floor((e.at[2] + h[2] + 1) / B); z++) {
      const k = bkey(e.space, x, y, z); let l = buckets.get(k); if (!l) buckets.set(k, (l = [])); l.push(e)
    }
    for (const f of heard) f(e.space, e.at.map((v, i) => v - h[i] - 2), e.at.map((v, i) => v + h[i] + 2))
  }
  const near = (s, x, y, z) => (edits.length ? buckets.get(bkey(s, Math.floor(x / B), Math.floor(y / B), Math.floor(z / B))) : undefined)
  // meters inside an edit's ball or box, negative outside
  const into = (e, x, y, z) => { const a = Math.abs(x - e.at[0]), b = Math.abs(y - e.at[1]), c = Math.abs(z - e.at[2]); return e.round ? e.half[0] - Math.hypot(a, b, c) : Math.min(e.half[0] - a, e.half[1] - b, e.half[2] - c) }

  function raw(s, x, y, z, col, cell) { const d = mod.land(x, y, z, col, cell, s); return Number.isFinite(d) ? d : -1 }
  function depthAt(s, x, y, z, col, cell = cell0) {
    let d = raw(s, x, y, z, col, cell)
    const l = near(s, x, y, z)
    if (l) for (const e of l) if (!e.gone) { const i = into(e, x, y, z); d = e.made === null ? Math.min(d, -i) : Math.max(d, i) }
    return d
  }
  // what the block with this middle is: a surface's name, or null
  function blockAt(s, x, y, z, col) {
    let v = blocks ? mod.voxel(x, y, z, col, 1, s) : y < Math.floor(num(col)) ? names[0] || '' : null
    if (v === undefined || v === false) v = null
    const l = near(s, x, y, z)
    if (l) for (const e of l) if (!e.gone && into(e, x, y, z) >= -1e-6) v = e.made
    return v
  }
  const mid = (v) => Math.floor(v) + 0.5
  // is this place in the ground
  const solid = (s, x, y, z) => (smooth ? depthAt(s, x, y, z, column(x, z, s)) > 0 : blockAt(s, mid(x), mid(y), mid(z), column(mid(x), mid(z), s)) !== null)
  // meters under the ground's face straight up or down; negative in the air (to `most`)
  function depth(s, x, y, z, most = 64) {
    if (smooth) return depthAt(s, x, y, z, column(x, z, s))
    const is = solid(s, x, y, z), base = Math.floor(y)
    for (let i = 0; i < most; i++) {
      if (solid(s, x, base + 1 + i + 0.5, z) !== is) return is ? base + 1 + i - y : is === false ? -(Math.max(0, base + 1 + i - y)) : 0
      if (solid(s, x, base - 1 - i + 0.5, z) !== is) return is ? y - (base - i) : -(y - (base - i))
    }
    return is ? most : -most
  }
  // the land's top at x, z: the first ground met from above
  function height(s, x, z, from) {
    const col = column(x, z, s)
    let y = from ?? (typeof mod.top === 'function' ? num(mod.top(x, z, s)) + 1 : (typeof col === 'number' ? col : 0) + 128)
    if (!smooth) { const cx = mid(x), cz = mid(z), c = column(cx, cz, s); for (let i = 0, yy = Math.floor(y); i < 1024; i++, yy--) if (blockAt(s, cx, yy + 0.5, cz, c) !== null) return yy + 1; return -Infinity }
    let was = y
    for (let i = 0; i < 400; i++) {
      const d = depthAt(s, x, y, z, col)
      if (d > 0) { let lo = y, hi = was; for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; if (depthAt(s, x, m, z, col) > 0) lo = m; else hi = m } return lo }
      was = y; y -= Math.max(cell0 * 0.5, -d)
      if (y < -4096) break
    }
    return -Infinity
  }
  const lies = typeof mod.lies === 'function' ? mod.lies : null
  // the share of each surface at a place on the ground
  function shares(s, x, y, z, up, out) {
    out.fill(0)
    const l = near(s, x, y, z)
    if (l) { let made; for (const e of l) if (!e.gone) { const i = into(e, x, y, z); if (e.made !== null && i > -cell0) made = e.made } if (made !== undefined) { const k = names.indexOf(made); if (k >= 0) { out[Math.min(k, 7)] = 1; return out } } }
    let deep = 0
    if (l && smooth) deep = Math.max(0, raw(s, x, y, z, column(x, z, s), cell0) - 0.5)
    let v = null
    if (deep > 0 && typeof mod.deep === 'function') v = mod.deep(x, y, z, column(x, z, s), cell0, s)
    else if (lies) v = lies(x, y, z, up, deep)
    if (v && typeof v === 'object') { let sum = 0; for (let i = 0; i < 8; i++) { out[i] = Math.max(0, num(v[i])); sum += out[i] } if (sum > 0) { for (let i = 0; i < 8; i++) out[i] /= sum; return out } }
    if (names.length) out[0] = 1
    return out
  }
  function what(s, x, y, z) {
    if (!smooth) return blockAt(s, mid(x), mid(y), mid(z), column(mid(x), mid(z), s))
    if (depthAt(s, x, y, z, column(x, z, s)) < -cell0) return null
    const d = cell0 * 0.5, dd = (dx, dy, dz) => depthAt(s, x + dx, y + dy, z + dz, column(x + dx, z + dz, s))
    const g = [dd(-d, 0, 0) - dd(d, 0, 0), dd(0, -d, 0) - dd(0, d, 0), dd(0, 0, -d) - dd(0, 0, d)], w = shares(s, x, y, z, g[1] / (Math.hypot(...g) || 1), new Float32Array(8))
    let best = 0; for (let i = 1; i < 8; i++) if (w[i] > w[best]) best = i
    return names[best] ?? null
  }

  // ---- a chunk's skin: N cells of `cell` meters from corner (x0, y0, z0). Answers { n, at, normal, share } or null.
  // smooth: one corner a cell the surface passes, joined across the edges it cuts (surface nets).
  function meshSmooth(s, x0, y0, z0, cell, wrap = 0) {
    const lo = -1 - wrap, hi = N + 1 + wrap, W = hi - lo + 1, D = new Float32Array(W * W * W)
    const ix = (i, j, k) => (i - lo) + W * ((j - lo) + W * (k - lo))
    let some = false
    for (let i = lo; i <= hi; i++) for (let k = lo; k <= hi; k++) {
      const x = x0 + i * cell, z = z0 + k * cell, col = column(x, z, s)
      let j = lo, sign = 0
      while (j <= hi) {
        const d = depthAt(s, x, y0 + j * cell, z, col, cell), sg = d > 0 ? 1 : -1
        if (sign && sg !== sign) some = true
        sign = sg
        // (a dig or a build near by breaks the promise the strides rest on: then every cell is asked)
        const skip = edits.length && buckets.has(bkey(s, Math.floor(x / B), Math.floor((y0 + j * cell) / B), Math.floor(z / B))) ? 0 : Math.max(0, Math.floor(Math.abs(d) / cell) - 2)
        D[ix(i, j, k)] = d
        for (let q = 1; q <= skip && j + q <= hi; q++) D[ix(i, j + q, k)] = sg * Math.max(cell * 0.01, Math.abs(d) - q * cell)
        j += skip + 1
      }
      if (!some && i > lo) { const a = D[ix(i, lo, k)] > 0, b = D[ix(i - 1, lo, k)] > 0; if (a !== b) some = true }
      if (!some && k > lo) { const a = D[ix(i, lo, k)] > 0, b = D[ix(i, lo, k - 1)] > 0; if (a !== b) some = true }
    }
    if (!some) return null
    const vid = new Int32Array(W * W * W).fill(-1), P = [], G = [], w8 = new Float32Array(8), S = []
    const EDGE = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]
    const c = new Float32Array(8)
    for (let i = lo; i < hi; i++) for (let j = lo; j < hi; j++) for (let k = lo; k < hi; k++) {
      let mask = 0
      for (let q = 0; q < 8; q++) { c[q] = D[ix(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))]; if (c[q] > 0) mask |= 1 << q }
      if (mask === 0 || mask === 255) continue
      let px = 0, py = 0, pz = 0, n = 0
      for (const [a, b] of EDGE) { if (((mask >> a) & 1) === ((mask >> b) & 1)) continue; const t = c[a] / (c[a] - c[b]); px += (a & 1) + t * ((b & 1) - (a & 1)); py += ((a >> 1) & 1) + t * (((b >> 1) & 1) - ((a >> 1) & 1)); pz += (a >> 2) + t * ((b >> 2) - (a >> 2)); n++ }
      px /= n; py /= n; pz /= n
      // the way out of the ground: down the depth's slope
      const L = (a, b, t) => a + (b - a) * t
      let gx = L(L(c[0] - c[1], c[2] - c[3], py), L(c[4] - c[5], c[6] - c[7], py), pz), gy = L(L(c[0] - c[2], c[1] - c[3], px), L(c[4] - c[6], c[5] - c[7], px), pz), gz = L(L(c[0] - c[4], c[1] - c[5], px), L(c[2] - c[6], c[3] - c[7], px), py)
      const l = Math.hypot(gx, gy, gz) || 1
      gx /= l; gy /= l; gz /= l
      vid[ix(i, j, k)] = P.length / 3
      const x = x0 + (i + px) * cell, y = y0 + (j + py) * cell, z = z0 + (k + pz) * cell
      P.push(x, y, z); G.push(gx, gy, gz)
      shares(s, x, y, z, gy, w8); for (let q = 0; q < 8; q++) S.push(w8[q])
    }
    const idx = [], a0 = -wrap, a1 = N + wrap
    const quad = (a, b, cc, d, flip) => { if (a < 0 || b < 0 || cc < 0 || d < 0) return; flip ? idx.push(a, cc, b, a, d, cc) : idx.push(a, b, cc, a, cc, d) }
    for (let i = a0; i < a1; i++) for (let j = a0; j < a1; j++) for (let k = a0; k < a1; k++) {
      const o = D[ix(i, j, k)] > 0
      if ((D[ix(i + 1, j, k)] > 0) !== o) quad(vid[ix(i, j - 1, k - 1)], vid[ix(i, j, k - 1)], vid[ix(i, j, k)], vid[ix(i, j - 1, k)], !o)
      if ((D[ix(i, j + 1, k)] > 0) !== o) quad(vid[ix(i - 1, j, k - 1)], vid[ix(i - 1, j, k)], vid[ix(i, j, k)], vid[ix(i, j, k - 1)], !o)
      if ((D[ix(i, j, k + 1)] > 0) !== o) quad(vid[ix(i - 1, j - 1, k)], vid[ix(i, j - 1, k)], vid[ix(i, j, k)], vid[ix(i - 1, j, k)], !o)
    }
    return idx.length ? { at: P, normal: G, share: S, index: idx } : null
  }
  function meshBlocks(s, x0, y0, z0, cell) {
    const W = N + 2, V = new Int16Array(W * W * W).fill(-2), ix = (i, j, k) => i + 1 + W * (j + 1 + W * (k + 1)) // -2 air, -1 no surface's name, else its number
    let solidN = 0
    for (let i = -1; i <= N; i++) for (let k = -1; k <= N; k++) {
      const x = x0 + (i + 0.5) * cell, z = z0 + (k + 0.5) * cell, cx = cell > 1 ? mid(x) : x, cz = cell > 1 ? mid(z) : z, col = column(cx, cz, s)
      const top = typeof mod.top === 'function' && !edits.length ? num(mod.top(cx, cz, s)) : Infinity
      for (let j = -1; j <= N; j++) {
        const y = y0 + (j + 0.5) * cell, cy = cell > 1 ? mid(y) : y
        if (cy > top + cell) break
        const v = blockAt(s, cx, cy, cz, col)
        if (v !== null) { V[ix(i, j, k)] = names.indexOf(v); solidN++ }
      }
    }
    if (!solidN || solidN === W * W * W) return null
    const P = [], G = [], S = [], idx = []
    const DIR = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
    for (const n of DIR) {
      const a = n[0] ? 0 : n[1] ? 1 : 2, u = (a + 1) % 3, v = (a + 2) % 3, pos = n[a] > 0, m = new Int16Array(N * N), q = [0, 0, 0]
      for (q[a] = 0; q[a] < N; q[a]++) {
        // the faces that show in this slice, then joined into as few flat pieces as lie side by side
        for (q[v] = 0; q[v] < N; q[v]++) for (q[u] = 0; q[u] < N; q[u]++) { const h = V[ix(q[0], q[1], q[2])]; m[q[v] * N + q[u]] = h > -2 && V[ix(q[0] + n[0], q[1] + n[1], q[2] + n[2])] === -2 ? h : -2 }
        for (let jv = 0; jv < N; jv++) for (let iu = 0; iu < N;) {
          const h = m[jv * N + iu]
          if (h === -2) { iu++; continue }
          let w = 1; while (iu + w < N && m[jv * N + iu + w] === h) w++
          let t = 1; for (; jv + t < N; t++) { let ok = true; for (let e = 0; e < w; e++) if (m[(jv + t) * N + iu + e] !== h) { ok = false; break } if (!ok) break }
          for (let r = 0; r < t; r++) for (let e = 0; e < w; e++) m[(jv + r) * N + iu + e] = -2
          const base = P.length / 3, o = [x0, y0, z0], c = [0, 0, 0]
          for (const [du, dv] of [[0, 0], [w, 0], [w, t], [0, t]]) { c[a] = o[a] + (q[a] + (pos ? 1 : 0)) * cell; c[u] = o[u] + (iu + du) * cell; c[v] = o[v] + (jv + dv) * cell; P.push(c[0], c[1], c[2]); G.push(n[0], n[1], n[2]); for (let e = 0; e < 8; e++) S.push(e === Math.min(h, 7) ? 1 : 0) }
          pos ? idx.push(base, base + 1, base + 2, base, base + 2, base + 3) : idx.push(base, base + 2, base + 1, base, base + 3, base + 2)
          iu += w
        }
      }
    }
    return idx.length ? { at: P, normal: G, share: S, index: idx } : null
  }

  // ---- a ray against the ground: { distance, x, y, z, nx, ny, nz } or null
  function ray(s, ox, oy, oz, dx, dy, dz, far) {
    far = Math.min(far, 4000)
    if (!smooth) { // from cell to cell
      let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz), t = 0, side = -1
      const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1, ix = Math.abs(1 / dx), iy = Math.abs(1 / dy), iz = Math.abs(1 / dz)
      let tx = (dx > 0 ? x + 1 - ox : ox - x) * ix, ty = (dy > 0 ? y + 1 - oy : oy - y) * iy, tz = (dz > 0 ? z + 1 - oz : oz - z) * iz
      if (!dx) tx = Infinity; if (!dy) ty = Infinity; if (!dz) tz = Infinity
      let cx = NaN, cz = NaN, col
      for (let i = 0; i < 3000 && t <= far; i++) {
        if (x !== cx || z !== cz) { col = column(x + 0.5, z + 0.5, s); cx = x; cz = z }
        if (blockAt(s, x + 0.5, y + 0.5, z + 0.5, col) !== null) return { distance: t, x: ox + dx * t, y: oy + dy * t, z: oz + dz * t, nx: side === 0 ? -sx : 0, ny: side === 1 ? -sy : side < 0 ? 1 : 0, nz: side === 2 ? -sz : 0 }
        if (tx < ty && tx < tz) { t = tx; tx += ix; x += sx; side = 0 } else if (ty < tz) { t = ty; ty += iy; y += sy; side = 1 } else { t = tz; tz += iz; z += sz; side = 2 }
      }
      return null
    }
    let t = 0, was = 0
    const at = (q) => { const x = ox + dx * q, z = oz + dz * q; return depthAt(s, x, oy + dy * q, z, column(x, z, s)) }
    for (let i = 0; i < 1500 && t <= far; i++) {
      const d = at(t)
      if (d > 0) {
        let lo = was, hi = t
        for (let k = 0; k < 14; k++) { const m = (lo + hi) / 2; if (at(m) > 0) hi = m; else lo = m }
        const x = ox + dx * hi, y = oy + dy * hi, z = oz + dz * hi, e = cell0 * 0.25, dd = (a, b, c) => depthAt(s, x + a, y + b, z + c, column(x + a, z + c, s))
        const g = [dd(-e, 0, 0) - dd(e, 0, 0), dd(0, -e, 0) - dd(0, e, 0), dd(0, 0, -e) - dd(0, 0, e)], l = Math.hypot(...g) || 1
        return { distance: hi, x, y, z, nx: g[0] / l, ny: g[1] / l, nz: g[2] / l }
      }
      was = t; t += Math.max(cell0 * 0.35, Math.min(8, -d * 0.6))
    }
    return null
  }
  // Is it one flat-topped column everywhere (as most small games' is)? Then the plain column drawing serves.
  const plain = (() => {
    if (smooth) return false
    if (!blocks) return true
    if (typeof mod.column !== 'function') return false
    for (let i = 0; i < 160; i++) {
      const r = (k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v) }
      const x = Math.floor((r(1) - 0.5) * 400) + 0.5, z = Math.floor((r(2) - 0.5) * 400) + 0.5
      try { const c = mod.column(x, z, 0), h = Math.floor(c); if (!Number.isFinite(c)) return false; for (const y of [h - 0.5, h - 1.5, h - 6.5, h - 24.5]) if (mod.voxel(x, y, z, c, 1, 0) == null) return false; for (const y of [h + 0.5, h + 3.5, h + 17.5]) if (mod.voxel(x, y, z, c, 1, 0) != null) return false } catch { return false }
    }
    return true
  })()
  return { mod, smooth, blocks, names, cell: cell0, get plain() { return plain && !edits.length }, edits, edit, solid, depth, height, what, shares, ray, column,
    mesh: (s, x0, y0, z0, cell, wrap) => (smooth ? meshSmooth(s, x0, y0, z0, cell, wrap) : meshBlocks(s, x0, y0, z0, cell)),
    onChange(f) { heard.add(f) }, touched(e) { for (const f of heard) f(e.space, e.at.map((v, i) => v - e.half[i] - 2), e.at.map((v, i) => v + e.half[i] + 2)) } }
}

// The game's land, once its file is in
export let land = null
export function useLand(mod) { land = mod && (typeof mod.land === 'function' || typeof mod.voxel === 'function' || typeof mod.column === 'function') ? createLand(mod) : null; return land }

// ---- what players dig and build. Each player's is a list on a thing of theirs, so it goes to everyone in the
// room and is kept with what they have: a line a change, taken up here in the order it comes.
export const properties = { 'land/changes': { schema: { log: 'text' } } }
const read = new WeakMap() // thing -> characters of its log taken up
export function change(player, space, x, y, z, across, made = null, round = false) {
  if (!land) return null
  let own = null
  for (const t of having('land/changes')) if (t.player === player) { own = t; break }
  own ||= spawn({ player, 'land/changes': {} })
  const h = Array.isArray(across) ? across : [across, across, across]
  const line = JSON.stringify([space, +x.toFixed(3), +y.toFixed(3), +z.toFixed(3), +h[0], +(h[1] ?? h[0]), +(h[2] ?? h[0]), made ?? null, round ? 1 : 0, Date.now()]) + '\n'
  own['land/changes'].log += line
  takeUp()
  return land.edits.at(-1) || null
}
export function undo(player, count = 1) {
  if (!land) return 0
  let n = 0
  for (const t of having('land/changes')) if (t.player === player) { t['land/changes'].log += JSON.stringify(['undo', count]) + '\n'; n = count }
  takeUp()
  return n
}
export function takeUp() {
  if (!land) return
  for (const t of having('land/changes')) {
    const log = t['land/changes'].log || '', from = read.get(t.__raw) || 0
    if (log.length <= from) continue
    read.set(t.__raw, log.length)
    for (const l of log.slice(from).split('\n')) {
      if (!l) continue
      let a; try { a = JSON.parse(l) } catch { continue }
      if (a[0] === 'undo') { let left = a[1]; for (let i = land.edits.length - 1; i >= 0 && left > 0; i--) { const e = land.edits[i]; if (e.player === t.player && !e.gone) { e.gone = true; left--; land.touched(e) } } continue }
      land.edit({ space: a[0], at: [a[1], a[2], a[3]], half: [a[4] / 2, a[5] / 2, a[6] / 2], size: [a[4], a[5], a[6]], made: a[7], round: !!a[8], when: a[9], player: t.player, gone: false })
    }
  }
}
