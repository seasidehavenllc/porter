// lib/avatar/acts, the porter's own: act(thing, words, how) does a named act with a body; acts(thing) lists them
import { motion, play, stop } from '../motion.js'
const up = (t, a, b) => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x) }
const blow = (t, s) => up(t, 0, s * 0.3) * (1 - up(t, s * 0.65, s)) // rises, holds, goes back
const say = (name, s, f) => [name, motion('person', 'act ' + name, s, (p, t) => f(p, t, s))]
const ACTS = new Map([
  say('wave', 1.6, (p, t, s) => { const k = blow(t, s); p.turn('rightUpperArm', 0, 0, 2.3 * k); p.turn('rightLowerArm', 0, 0, (0.5 + 0.4 * Math.sin(t * 14)) * k) }),
  say('slash', 0.5, (p, t, s) => { const a = up(t, 0, s * 0.35), b = up(t, s * 0.35, s * 0.6), k = 1 - up(t, s * 0.7, s); p.turn('chest', 0, (0.5 * a - 1.1 * b) * k, 0); p.turn('rightUpperArm', (1.6 * a - 0.7 * b) * k, (-0.6 * a + 1.5 * b) * k, 0) }),
  say('punch', 0.4, (p, t, s) => { const k = blow(t, s); p.turn('chest', 0, 0.45 * k, 0); p.turn('rightUpperArm', 1.5 * k, 0.5 * k, 0) }),
  say('kick', 0.6, (p, t, s) => { const k = blow(t, s); p.turn('rightUpperLeg', 1.4 * k, 0, 0); p.turn('rightLowerLeg', -0.3 * k, 0, 0); p.turn('spine', -0.2 * k, 0, 0) }),
  say('throw', 0.7, (p, t, s) => { const a = up(t, 0, s * 0.4), b = up(t, s * 0.4, s * 0.6), k = 1 - up(t, s * 0.75, s); p.turn('rightUpperArm', (-0.9 * a + 2.8 * b) * k, 0, 0.8 * a * k); p.turn('chest', 0, (0.4 * b - 0.4 * a) * k, 0) }),
  say('point', 1.2, (p, t, s) => { const k = blow(t, s); p.turn('rightUpperArm', 1.5 * k, 0.6 * k, 0) }),
  say('nod', 0.8, (p, t, s) => p.turn('head', -0.3 * Math.abs(Math.sin((t / s) * 6.28)), 0, 0)),
  say('shake', 0.9, (p, t, s) => p.turn('head', 0, 0.4 * Math.sin((t / s) * 12.6) * (1 - t / s), 0)),
  say('bow', 1.4, (p, t, s) => { const k = blow(t, s); p.turn('spine', -0.5 * k, 0, 0); p.turn('chest', -0.3 * k, 0, 0); p.turn('head', -0.2 * k, 0, 0) }),
  say('cheer', 1.4, (p, t, s) => { const k = blow(t, s); p.turn('leftUpperArm', 0, 0, -2.4 * k); p.turn('rightUpperArm', 0, 0, 2.4 * k); p.move('hips', 0, 0.04 * Math.abs(Math.sin(t * 9)) * k, 0) }),
  say('reach', 0.8, (p, t, s) => { const k = blow(t, s); p.turn('rightUpperArm', 1.2 * k, 0.4 * k, 0); p.turn('spine', -0.15 * k, 0, 0) }),
  say('flinch', 0.4, (p, t, s) => { const k = blow(t, s); p.turn('chest', 0.25 * k, 0, 0); p.turn('head', 0.2 * k, 0, 0) }),
])
export const acts = () => [...ACTS.keys()]
export function act(thing, words, how = {}) {
  if (!words) { for (const c of ACTS.values()) stop(thing, c); return }
  const said = String(words).toLowerCase()
  const clip = ACTS.get(said) || [...ACTS].find(([n]) => said.includes(n))?.[1]
  if (clip) play(thing, clip, how)
  return clip
}
