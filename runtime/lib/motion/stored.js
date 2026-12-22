// lib/motion/stored, the porter's own: a stored model's own clips. stored(model): { clips, morphs, motion(clip) }
import { modelOf } from '../../models.js'
import { motion } from '../motion.js'
export function stored(path) {
  const m = modelOf(path)
  const R = { path, id: 'model:' + path, get clips() { return m.clips.map((c) => c.name) }, get morphs() { return [] }, get bones() { return m.bones },
    motion(name) { const id = String(name ?? ''); return (R.made ||= new Map()).get(id) || (R.made.set(id, { ...motion(R, id, 1, () => {}, { loop: true }), stored: path, clipName: id }), R.made.get(id)) } }
  return R
}
export function morph() {}
