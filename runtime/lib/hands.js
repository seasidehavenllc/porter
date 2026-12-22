// lib/hands, the porter's own: hand(thing, side, held) has a hand hold a passable thing by its grip; null lets go
import { BI } from './avatar/person.js'
export const poses = { open: {}, fist: {}, point: {}, grip: {}, pinch: {}, rest: {} }
const holds = new WeakMap() // thing -> { left, right }
export function hand(t, side = 'right', held = null) {
  if (!t) return
  let h = holds.get(t.__raw || t); if (!h) holds.set(t.__raw || t, (h = {}))
  const s = side === 'left' || side === -1 || side === 0 ? 'left' : 'right', was = h[s]
  if (was === held) return
  if (was && was.__alive && was.worn?.by === t) delete was.worn
  h[s] = held?.__raw ? held : null
  if (h[s]) held.worn = { by: t, on: s + 'Hand', grip: held.grip || [0, 0, 0] }
}
export const handBone = (side) => BI[side === 'left' ? 'leftHand' : 'rightHand']
