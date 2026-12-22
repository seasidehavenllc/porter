// lib/land, the porter's own: the ground a game's land/ground.js says, asked about and changed.
import { land, change as put, undo as back, takeUp, properties } from '../land.js'
export { properties }
export const change = (space, x, y, z, across = 1, made = null, round = false) => put(globalThis.me, space, x, y, z, across, made, round)
export const undo = (player = globalThis.me, count = 1) => back(player, count)
export const depth = (space, x, y, z) => (land ? land.depth(space, x, y, z) : -y)
export const under = (x, y, z, space = 0) => (land ? land.depth(space, x, y, z) : -y)
export const what = (space, x, y, z) => (land ? land.what(space, x, y, z) : null)
export const height = (space, x, z) => (land ? land.height(space, x, z) : 0)
// changes(seen): what was changed since the caller last looked with the same `seen`
const looked = new WeakMap()
export function changes(seen) {
  if (!land) return []
  const from = seen && typeof seen === 'object' ? looked.get(seen) || 0 : 0
  if (seen && typeof seen === 'object') looked.set(seen, land.edits.length)
  return land.edits.slice(from).map((e) => ({ at: [e.space, ...e.at], size: e.size, made: e.made, round: e.round, player: e.player, when: e.when, get gone() { return e.gone } }))
}
export const step = () => takeUp()
