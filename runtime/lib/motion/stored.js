// lib/motion/stored, the porter's own: a stored model's own bones and clips.
// R = stored(path): R.motion(name) for play(), R itself for motion(R, ...), R.bones.Head, .clips .morphs
import { modelOf } from '../../models.js'
const kept = new Map()
export function stored(path) {
  path = String(path?.model || path)
  let R = kept.get(path)
  if (R) return R
  const made = new Map(), M = () => modelOf(path)
  R = {
    path, id: 'model:' + path, name: 'model:' + path,
    get bones() { return M().bones }, get names() { return M().rig?.names || [] }, get clips() { return M().clips.map((c) => c.name) }, morphs: [],
    motion(name) {
      const said = String(name ?? '')
      if (made.has(said)) return made.get(said)
      const find = () => { const c = M().clips; return c.find((x) => x.name === said) || c.find((x) => x.name.toLowerCase() === said.toLowerCase()) || c.find((x) => x.name.toLowerCase().includes(said.toLowerCase())) }
      const clip = { skeleton: R, name: said, loop: true, marks: null, get seconds() { return find()?.seconds || 1 }, pose(p, t) { find()?.pose(p, t) } }
      made.set(said, clip)
      return clip
    },
  }
  kept.set(path, R)
  return R
}
// (a face's own shapes are not made yet)
export function morph() {}
