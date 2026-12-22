// lib/avatar/bends, the porter's own: which bones a corner goes with, and how much with each: [bones, weights]
const whole = new Map()
export function rigid(b) { let r = whole.get(b); if (!r) whole.set(b, (r = [new Uint8Array([b, 0, 0, 0]), [1, 0, 0, 0]])); return r }
export function both(a, b, t) { return t <= 0 ? rigid(a) : t >= 1 ? rigid(b) : [new Uint8Array([a, b, 0, 0]), [1 - t, t, 0, 0]] }
// bent([[place, bone]...]) -> (place) => the bones there, one easing into the next
export function bent(stops) {
  const s = [...stops].sort((a, b) => a[0] - b[0])
  return (x) => { if (!s.length) return rigid(0); if (x <= s[0][0]) return rigid(s[0][1]); for (let i = 1; i < s.length; i++) if (x <= s[i][0]) { const t = (x - s[i - 1][0]) / ((s[i][0] - s[i - 1][0]) || 1); return both(s[i - 1][1], s[i][1], t * t * (3 - 2 * t)) } return rigid(s[s.length - 1][1]) }
}
