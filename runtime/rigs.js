// Skeletons a game makes itself: rig(name, { bone: { parent, at, rotation, loose } }, { legs, wings, ... }).
// Kept by their id (their name), which is what a thing's motion/body: { rig } holds.
export const RIGS = new Map()
export function rig(name, bones = {}, how = {}) {
  const names = Object.keys(bones), index = {}
  names.forEach((n, i) => { index[n] = i })
  const parent = names.map((n) => { const p = bones[n].parent ?? bones[n].on; const i = typeof p === 'number' ? p : index[p]; return i === undefined ? -1 : i })
  const order = [], seen = new Set()
  const visit = (i, deep = 0) => { if (seen.has(i) || deep > names.length) return; if (parent[i] >= 0) visit(parent[i], deep + 1); if (!seen.has(i)) { seen.add(i); order.push(i) } }
  names.forEach((_, i) => visit(i))
  const v3 = (v, d = 0) => (Array.isArray(v) ? [Number(v[0]) || 0, Number(v[1]) || 0, Number(v[2]) || 0] : v && typeof v === 'object' ? [Number(v.x) || 0, Number(v.y) || 0, Number(v.z) || 0] : [d, d, d])
  const limbs = (list) => (Array.isArray(list) ? list : []).map((l) => (Array.isArray(l) ? l : [l]).map((b) => (typeof b === 'number' ? b : index[b])).filter((b) => b !== undefined))
  const R = {
    id: String(name), name: String(name), bones: index, names, index, parent, order,
    at: names.map((n) => v3(bones[n].at)), turn: names.map((n) => (bones[n].rotation ? v3(bones[n].rotation) : null)), loose: names.map((n) => Math.max(0, Number(bones[n].loose) || 0)),
    how, legs: limbs(how.legs).filter((l) => l.length >= 2), wings: limbs(how.wings).filter((l) => l.length),
  }
  RIGS.set(R.id, R)
  return R
}
export const rigNamed = (id) => (id == null ? undefined : RIGS.get(typeof id === 'object' ? id.id : String(id)))
// the skeleton of a thing's own that is no person's
export function rigOfThing(t) { const b = t?.['motion/body']; const id = b?.rig; return id === undefined || id === null || id === 'person' ? undefined : rigNamed(id) }
