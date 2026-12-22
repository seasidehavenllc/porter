// lib/portal, the porter's own: what goes through a doorway comes out where it leads. The view through it is not drawn.
import { having } from '../things.js'
const was = new WeakMap()
function through(door, t, dx, dz) { // which side of the door's face it is on, and whether within its frame
  const s = door.size || [1, 2, 1], y = door.rotation?.[1] || 0, c = Math.cos(y), n = Math.sin(y)
  return { side: dx * n + dz * c, x: dx * c - dz * n, wide: s[0] / 2, tall: s[1] / 2 }
}
export function step() {
  for (const door of having('portal/to', 'at')) {
    const to = door['portal/to'], a = door.at
    if (!to || typeof a[0] !== 'number' || to[0] === undefined) continue
    let seen = was.get(door)
    if (!seen) was.set(door, (seen = new Map()))
    for (const name of ['motion/move', 'physics/body']) for (const t of having(name, 'at')) {
      const p = t.at
      if (t === door || typeof p[0] !== 'number' || (name === 'physics/body' && t['motion/move'] !== undefined)) continue
      if (p[0] !== a[0]) { seen.delete(t); continue }
      const h = through(door, t, p[1] - a[1], p[3] - a[3]), old = seen.get(t)
      if (Math.abs(h.x) > h.wide || Math.abs(p[2] - a[2]) > h.tall + 0.5 || Math.abs(h.side) > 2) { seen.delete(t); continue }
      seen.set(t, h.side)
      if (old === undefined || Math.sign(old) === Math.sign(h.side) || !h.side) continue
      const turn = Number(door['portal/turn']) || 0, c = Math.cos(turn), n = Math.sin(turn), dx = p[1] - a[1], dz = p[3] - a[3], dy = p[2] - a[2]
      p[0] = to[0]; p[1] = to[1] + dx * c + dz * n; p[2] = to[2] + dy; p[3] = to[3] - dx * n + dz * c
      if (turn) { t['portal/turned'] = (t['portal/turned'] ?? 0) + turn; if (t.rotation && !t.player) t.rotation[1] += turn; const v = t.velocity; if (v) { const x = v[0], z = v[2]; v[0] = x * c + z * n; v[2] = -x * n + z * c } }
      seen.delete(t)
    }
  }
}
