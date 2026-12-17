// lib/avatar/figure, the porter's own: a person made of cubes from their description (a person's JSON:
// body, skin, face, hair, what they wear), on the skeleton they move by. Each cube face that shows is
// one corner set: where it is, which way it faces and which way the smooth body under it faces, its
// tone and matter, its place on the lattice (uv, a cube a unit), and the bones that carry it.
//
// figure(P, J, cube) -> [{ at, normal, smooth, tone, tone2, matter, uv, bones, weights }...] three a
// face's triangle: at in meters of the skeleton's own (feet at 0, facing -z, left on -x), J its rest
// joints in the same meters (lib/avatar/person's BONES order).

const MATTER = { skin: 0, hair: 1, cloth: 2, knit: 3, denim: 4, leather: 5, rubber: 6, plastic: 7, metal: 8, eye: 18 }
const hex = (h, d) => {
  if (typeof h !== 'string' || !/^#?[0-9a-f]{6}/i.test(h)) return d
  const s = h.replace('#', '')
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16) / 255)
}
const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d)
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const mixc = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t)
const clamp01 = (x) => Math.max(0, Math.min(1, x))
// a little noise of the cube's own, steady for a cell
const cellNoise = (i, j, k) => { let h = (i * 374761393 + j * 668265263 + k * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 }

// a rounded cone from a (radius ra) to b (radius rb), its cross-section stretched by sx (across) and sz (front to back)
function cone(p, a, b, ra, rb, sx = 1, sz = 1) {
  const q = [(p[0] - a[0]) / sx, p[1] - a[1], (p[2] - a[2]) / sz], ab = [(b[0] - a[0]) / sx, b[1] - a[1], (b[2] - a[2]) / sz]
  const l2 = dot(ab, ab) || 1e-9, t = clamp01(dot(q, ab) / l2)
  const d = [q[0] - ab[0] * t, q[1] - ab[1] * t, q[2] - ab[2] * t]
  return Math.hypot(d[0], d[1], d[2]) * Math.min(sx, sz) - (ra + (rb - ra) * t)
}
const ellipsoid = (p, c, r) => { const q = [(p[0] - c[0]) / r[0], (p[1] - c[1]) / r[1], (p[2] - c[2]) / r[2]]; const k = Math.hypot(q[0], q[1], q[2]); return (k - 1) * Math.min(r[0], r[1], r[2]) }
const box = (p, c, h, r = 0) => { const q = [Math.abs(p[0] - c[0]) - h[0] + r, Math.abs(p[1] - c[1]) - h[1] + r, Math.abs(p[2] - c[2]) - h[2] + r]; return Math.hypot(Math.max(q[0], 0), Math.max(q[1], 0), Math.max(q[2], 0)) + Math.min(Math.max(q[0], q[1], q[2]), 0) - r }

export function figure(P, J, cube = 0.026) {
  P = P || {}
  const B = P.body || {}, skin = hex(P.skin?.tone, [0.8, 0.55, 0.4]), F = P.face || {}, Hh = P.hair || {}, Hd = P.head || {}
  const wear = Array.isArray(P.wear) ? P.wear : []
  const worn = (kind) => wear.find((w) => w && w.kind === kind)
  const top = worn('top'), legs = worn('legs'), shoes = worn('shoes')
  const bulk = num(B.bulk, 1), wide = num(B.wide, 1), waist = num(B.waist, 0.16), hands = num(B.hands, 1), feet = num(B.feet, 1), neckT = num(B.neck, 1)
  const j = (i) => J[i]
  const shoulderX = Math.abs(j(6)[0]), hipX = Math.abs(j(12)[0])
  // the head: the joint at its base, its middle above it, as large as the person's own head number says
  const hr = Math.max(0.11, Math.min(0.17, 0.138 * Math.pow(num(B.head, 0.6) / 0.6, 0.3)))
  const hc = [j(5)[0], j(5)[1] + hr * 0.82, j(5)[2] - hr * 0.04]
  const HR = [hr * 0.86 * (1 + 0.25 * (num(Hd.cheeks, 0.5) - 0.5)), hr, hr * 0.95]
  const shY = j(6)[1], chest = j(3)
  const torsoX = Math.max(shoulderX * 0.88, 0.12) * (0.9 + 0.1 * wide), torsoZ = 0.1 * (0.85 + 0.15 * bulk), sz = torsoZ / torsoX
  const waistX = torsoX * (0.8 + waist * 0.4)
  const limb = 0.85 + 0.15 * bulk
  const ankle = (i) => j(i)
  // parts: [distance(p), bone, region]
  const parts = [
    [(p) => cone(p, [j(1)[0], j(1)[1] - 0.02, j(1)[2]], chest, waistX, torsoX * 0.97, 1, sz), 2, 'torso'],
    [(p) => cone(p, chest, [chest[0], shY - 0.035, chest[2]], torsoX * 0.97, torsoX * 0.9, 1, sz), 3, 'chest'],
    [(p) => cone(p, [j(1)[0], j(1)[1] + 0.03, j(1)[2]], [j(1)[0], j(1)[1] - 0.07, j(1)[2]], hipX + 0.015, hipX + 0.01, 1, 0.7), 1, 'hips'],
    [(p) => cone(p, [j(6)[0] * 0.8, shY - 0.02, j(6)[2]], [j(9)[0] * 0.8, shY - 0.02, j(9)[2]], 0.05 * limb, 0.05 * limb), 3, 'chest'],
    [(p) => cone(p, [j(4)[0], shY - 0.04, j(4)[2]], [j(5)[0], j(5)[1] + 0.03, j(5)[2]], 0.046 * (0.85 + 0.15 * neckT), 0.043), 4, 'neck'],
    [(p) => ellipsoid(p, hc, HR) + jawCut(p), 5, 'head'],
    ...[[6, 7, 8, 'left'], [9, 10, 11, 'right']].flatMap(([u, l, h, s]) => {
      const hand = j(h), way = sub(j(h), j(l)), n = Math.hypot(...way) || 1, tip = [hand[0] + (way[0] / n) * 0.075 * hands, hand[1] + (way[1] / n) * 0.075 * hands, hand[2] + (way[2] / n) * 0.075 * hands]
      return [
        [(p) => cone(p, j(u), j(l), 0.048 * limb, 0.042 * limb), u, s + 'Upper'],
        [(p) => cone(p, j(l), j(h), 0.042 * limb, 0.034 * limb), l, s + 'Lower'],
        [(p) => cone(p, hand, tip, 0.034 * hands, 0.028 * hands, 1, 0.62), h, s + 'Hand'],
      ]
    }),
    ...[[12, 13, 14, 'left'], [15, 16, 17, 'right']].flatMap(([u, l, f, s]) => {
      const a = ankle(f), toe = [a[0], 0.03, a[2] - 0.15 * feet]
      return [
        [(p) => cone(p, [j(u)[0], j(u)[1] + 0.02, j(u)[2]], j(l), 0.072 * limb, 0.056 * limb), u, s + 'Thigh'],
        [(p) => cone(p, j(l), a, 0.056 * limb, 0.044 * limb), l, s + 'Shin'],
        [(p) => Math.min(cone(p, [a[0], 0.045, a[2] + 0.02], [toe[0], 0.035, toe[2]], 0.048 * feet, 0.04 * feet, 1, 0.9), cone(p, [a[0], 0.04, a[2]], [a[0], a[1] + 0.02, a[2]], 0.046, 0.045)), f, s + 'Foot'],
      ]
    }),
  ]
  // a jaw: the head narrows under its middle, a chin as the person's own
  function jawCut(p) {
    const below = (hc[1] - p[1]) / hr
    if (below <= 0.05) return 0
    const w = 0.55 + 0.35 * num(Hd.jaw, 0.3) + 0.1 * num(Hd.chin, 0.3)
    return Math.max(0, below - 0.05) * hr * (1 - w) * Math.min(1, Math.abs(p[0] - hc[0]) / (HR[0] * 0.6))
  }
  const nose = num(Hd.nose, 0.4)
  const nosePart = [(p) => ellipsoid(p, [hc[0], hc[1] - hr * 0.2, hc[2] - HR[2] * 0.93], [0.018, 0.03 + 0.012 * nose, 0.026 + 0.02 * nose]), 5, 'head']
  parts.push(nosePart)

  // what is worn: the regions each covers, and how far over the skin it stands
  const sleeve = top?.sleeve || 'long'
  const topRegions = new Set(['torso', 'chest', 'hips', ...(sleeve === 'none' ? [] : ['leftUpper', 'rightUpper']), ...(sleeve === 'long' ? ['leftLower', 'rightLower'] : [])])
  const topTone = hex(top?.tone, [0.5, 0.5, 0.5]), trim = hex(top?.trim, topTone.map((x) => x * 0.7))
  const legTone = hex(legs?.tone, [0.3, 0.3, 0.35]), shoeTone = hex(shoes?.tone, [0.3, 0.25, 0.2]), sole = hex(shoes?.tone2, [0.15, 0.13, 0.12])
  const hipY = j(1)[1], waistY = hipY + 0.06, topHem = hipY - (top?.hem === 'waist' ? -0.04 : 0.02)
  const ankleY = (j(14)[1] + j(13)[1]) * 0.5 * 0.4 + j(14)[1] * 0.6, bootTop = j(14)[1] + (shoes?.top === 'ankle' || !shoes?.top ? 0.09 : shoes.top === 'knee' ? j(13)[1] - j(14)[1] : 0.03)
  const legHem = legs?.hem === 'knee' ? j(13)[1] - 0.04 : legs?.hem === 'shin' ? (j(13)[1] + j(14)[1]) / 2 : ankleY
  const cloth = (region, p) => {
    if (shoes && /Foot|Shin/.test(region) && p[1] < bootTop) return ['shoes', p[1] < 0.03 ? sole : shoeTone, MATTER[shoes.matter] ?? MATTER.leather, 0.012]
    if (legs && (/Thigh|Shin|Foot/.test(region) || (region === 'hips' && p[1] < waistY)) && p[1] > legHem) return ['legs', legTone, MATTER[legs.matter] ?? MATTER.denim, 0.01]
    if (legs && region === 'torso' && p[1] < waistY && p[1] < topHem) return ['legs', legTone, MATTER[legs.matter] ?? MATTER.denim, 0.01]
    if (top && (topRegions.has(region) || (region === 'hips' && p[1] > topHem)) && p[1] > topHem - 0.02) {
      // the hem, the cuffs and the neck of a top in its trim
      let t = topTone
      if (Math.abs(p[1] - topHem) < cube * 0.8 && /torso|hips/.test(region)) t = trim
      if (/Lower|Upper/.test(region) && sleeve === 'long') { const h = region.startsWith('left') ? j(8) : j(11); if (Math.hypot(...sub(p, h)) < 0.05) t = trim }
      return ['top', t, MATTER[top.matter] ?? MATTER.cloth, 0.012]
    }
    return null
  }

  // the hair: a shell on the head above its hairline, thick on top, down the back by its length
  const hairTone = hex(Hh.tone, [0.2, 0.15, 0.12]), hairThick = 0.012 + 0.25 * num(Hh.top, 0.05), hairLen = num(Hh.length, 0.05), sides = num(Hh.sides, 0.7), fringe = num(Hh.fringe, 0.5)
  const wavy = Hh.kind === 'wavy' ? 1 : Hh.kind === 'curly' ? 2 : 0, part = Hh.part === 'left' ? -1 : Hh.part === 'right' ? 1 : 0, bald = Hh.kind === 'bald' || Hh.kind === 'none'
  const hairAt = (p) => {
    if (bald) return Infinity
    const q = [(p[0] - hc[0]) / HR[0], (p[1] - hc[1]) / HR[1], (p[2] - hc[2]) / HR[2]]
    const front = -q[2], up = q[1]
    // the hairline: high on the face, at the ears on the sides, low down the back
    const line = front > 0.35 ? 0.42 - 0.35 * fringe * clamp01((front - 0.35) * 3) : front > -0.2 ? -0.1 - 0.35 * sides : -0.45 - 1.2 * hairLen
    if (up < line) return Infinity
    const wave = wavy ? 0.006 * Math.sin(p[0] * 90 + p[2] * 60) * Math.sin(p[1] * 70) * wavy : 0
    const thick = hairThick * clamp01(0.4 + up) + 0.008 + wave + (part && front > 0 ? 0.004 * Math.sign(q[0] * part) : 0)
    return ellipsoid(p, hc, HR) - thick
  }

  // the face, painted on the head's front cubes
  const E = F.eyes || {}, eyeSize = num(E.size, 1), apart = num(E.apart, 1), iris = hex(E.iris, [0.2, 0.15, 0.12])
  const browT = num(F.brows?.thick, 0.7), M = F.mouth || {}, curve = num(M.curve, 0.5), mouthW = num(M.wide, 0.5), freckles = num(F.freckles, 0)
  const eyeY = hc[1] - hr * 0.08, eyeX = HR[0] * 0.36 * apart, eyeR = hr * 0.13 * eyeSize
  const faceTone = (p, n, cube) => {
    if (n[2] > -0.35) return null
    const x = p[0] - hc[0], y = p[1]
    for (const s of [-1, 1]) {
      const dx = x - s * eyeX, dy = y - eyeY, r = Math.hypot(dx, dy * 1.1)
      if (r < eyeR) return [r < eyeR * 0.62 ? iris : [0.94, 0.93, 0.9], MATTER.eye]
      if (Math.abs(dx) < eyeR * 1.3 && dy > eyeR * 1.1 && dy < eyeR * 1.1 + cube * (0.6 + browT * 0.8) - s * dx * 0.08) return [hairTone, MATTER.hair]
    }
    const my = hc[1] - hr * 0.52 + curve * 0.6 * (x * x) / (hr * 0.2), mw = hr * (0.22 + 0.28 * mouthW)
    if (Math.abs(x) < mw && Math.abs(y - my) < cube * 0.55) return [skin.map((c) => c * 0.55), MATTER.skin]
    if (freckles > 0 && Math.abs(Math.abs(x) - hr * 0.42) < hr * 0.2 && Math.abs(y - (eyeY - hr * 0.28)) < hr * 0.12 && cellNoise(Math.round(x * 400), Math.round(y * 400), 7) < freckles * 0.35) return [skin.map((c) => c * 0.8), MATTER.skin]
    return null
  }

  const near = (p) => {
    let best = Infinity, bone = 1, region = 'torso', second = Infinity, bone2 = -1
    for (const [d, b, r] of parts) {
      const v = d(p)
      if (v < best) { if (b !== bone) { second = best; bone2 = bone } best = v; bone = b; region = r } else if (v < second && b !== bone) { second = v; bone2 = b }
    }
    return { d: best, bone, region, second, bone2 }
  }
  const out = []
  // the body in cubes of 'cube', the head and its hair in cubes half as large: a face is read closer
  const headTop = hc[1] - hr * 0.95
  lattice(cube, (p, n) => !(p[1] > headTop && (n.region === 'head' || n.region === 'neck')))
  lattice(cube / 2, (p, n) => p[1] > headTop && (n.region === 'head' || n.region === 'neck'), [hc[0] - HR[0] - 0.06, headTop, hc[2] - HR[2] - 0.07], [hc[0] + HR[0] + 0.06, hc[1] + hr + 0.07, hc[2] + HR[2] + 0.07])

  function lattice(cube, mine, lo0, hi0) {
    const lo = lo0 ? lo0.slice() : [Infinity, Infinity, Infinity], hi = hi0 ? hi0.slice() : [-Infinity, -Infinity, -Infinity]
    if (!lo0) {
      for (const p of J) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a]) }
      lo[0] -= 0.16; hi[0] += 0.16; lo[1] = 0; hi[1] = hc[1] + hr + 0.08; lo[2] -= 0.28; hi[2] += 0.2
    }
    const N = lo.map((l, a) => Math.ceil((hi[a] - l) / cube)), cells = new Map()
    const key = (i, jj, k) => (i * 4096 + jj) * 4096 + k
    for (let i = 0; i < N[0]; i++) for (let jj = 0; jj < N[1]; jj++) for (let k = 0; k < N[2]; k++) {
      const p = [lo[0] + (i + 0.5) * cube, lo[1] + (jj + 0.5) * cube, lo[2] + (k + 0.5) * cube]
      const n = near(p)
      if (n.d > 0.045 || !mine(p, n)) continue
      const c = n.d <= 0 ? cloth(n.region, p) : null, wornOver = n.d > 0 ? cloth(n.region, p) : null
      const h = hairAt(p)
      let cell = null
      if (n.d <= 0) cell = { ...n, tone: c ? c[1] : skin, matter: c ? c[2] : MATTER.skin, layer: c ? 1 : 0 }
      else if (wornOver && n.d <= wornOver[3]) cell = { ...n, tone: wornOver[1], matter: wornOver[2], layer: 1 }
      if (h <= 0 && (n.region === 'head' || (n.region === 'neck' && p[1] > hc[1] - hr * 0.6))) cell = { ...n, region: 'head', bone: 5, tone: hairTone, matter: MATTER.hair, layer: 2 }
      if (cell) { cell.p = p; cells.set(key(i, jj, k), cell) }
    }
    // the faces that show, each a quad of two triangles
    const D = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
    const grad = (p) => { const e = cube * 0.5, f = (q) => near(q).d; const g = [f([p[0] + e, p[1], p[2]]) - f([p[0] - e, p[1], p[2]]), f([p[0], p[1] + e, p[2]]) - f([p[0], p[1] - e, p[2]]), f([p[0], p[1], p[2] + e]) - f([p[0], p[1], p[2] - e])]; const l = Math.hypot(...g) || 1; return g.map((x) => x / l) }
    for (const [kk, c] of cells) {
      const k = kk % 4096, jj = Math.floor(kk / 4096) % 4096, i = Math.floor(kk / 4096 / 4096)
      let smooth = null
      for (const [dx, dy, dz] of D) {
        if (cells.has(key(i + dx, jj + dy, k + dz))) continue
        smooth ||= c.layer === 2 ? hairGrad(c.p) : grad(c.p)
        const n = [dx, dy, dz]
        let tone = c.tone, matter = c.matter
        if (c.region === 'head' && c.layer === 0) { const f = faceTone(c.p, n, cube); if (f) { tone = f[0]; matter = f[1] } }
        const v = 1 + (cellNoise(i, jj, k) - 0.5) * (matter === MATTER.hair ? 0.1 : 0.05)
        tone = tone.map((x) => Math.min(1, x * v))
        const gap = c.second - c.d, w2 = c.bone2 >= 0 && gap < 0.05 ? 0.5 * (1 - gap / 0.05) : 0
        const bones = [c.bone, Math.max(0, c.bone2), 0, 0], weights = [1 - w2, w2, 0, 0]
        const a = dx ? 0 : dy ? 1 : 2, u = (a + 1) % 3, w = (a + 2) % 3
        const base = [lo[0] + i * cube, lo[1] + jj * cube, lo[2] + k * cube]
        const pick = (su, sw) => { const q = base.slice(); q[a] += (n[a] > 0 ? 1 : 0) * cube; q[u] += su * cube; q[w] += sw * cube; return q }
        const cellIdx = [i, jj, k], uv = (su, sw) => [cellIdx[u] + su, cellIdx[w] + sw]
        const quad = n[a] > 0 ? [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]] : [[0, 0], [1, 1], [1, 0], [0, 0], [0, 1], [1, 1]]
        for (const [su, sw] of quad) out.push({ at: pick(su, sw), normal: n, smooth, tone, matter, uv: uv(su, sw), bones, weights })
      }
    }
  }
  function hairGrad(p) { const q = sub(p, hc); const g = [q[0] / (HR[0] * HR[0]), q[1] / (HR[1] * HR[1]), q[2] / (HR[2] * HR[2])]; const l = Math.hypot(...g) || 1; return g.map((x) => x / l) }
  return out
}
