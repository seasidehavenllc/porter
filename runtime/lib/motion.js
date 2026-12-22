// lib/motion, the porter's own: body animation. motion(skeleton, name, seconds, pose, options) makes a
// clip; pose(p, t, u) turns bones with p.turn(bone, x, y, z) and moves them with p.move(bone, x, y, z),
// at t seconds into the clip with blend u. play(thing, clip, how) and stop(thing, clip, fade) run clips
// on a thing; limp and knock push a body around. poseOf(thing, now) gives the blended pose.
import { time } from '../things.js'
import { rig } from '../rigs.js'
export { rig }

export function motion(skeleton, name, seconds = 1, pose = () => {}, options = {}) {
  return { skeleton, name, seconds: Math.max(1e-3, Number(seconds) || 1), pose, loop: !!options.loop, marks: Array.isArray(options.marks) ? options.marks : null }
}

const runs = new WeakMap() // raw thing -> { clips: Map(clip -> run), limp, knocks }
const raw = (t) => t?.__raw || t
const stateOf = (t) => { let s = runs.get(raw(t)); if (!s) runs.set(raw(t), (s = { clips: new Map(), limp: null, knocks: [], held: new Map() })); return s }

export function play(t, clip, how = {}) {
  if (!t || !clip?.pose) return
  const s = stateOf(t), now = time.now
  let r = s.clips.get(clip)
  if (!r || r.stopAt !== null) {
    r = { began: now, start: how.start ?? now, stopAt: null, out: 0.1, fadeFrom: r && r.stopAt === null ? 1 : 0 }
    s.clips.set(clip, r)
  }
  if (how.start !== undefined) r.start = how.start
  r.rate = how.rate ?? r.rate ?? 1
  r.blend = how.blend ?? r.blend ?? 0.5
  r.weight = how.weight ?? 1
  r.fade = how.fade ?? r.fade ?? 0.1
  r.out = how.out ?? r.out
  r.here = !!how.here
  r.to = how.to
  if (how.end !== undefined) r.end = how.end
}
export function stop(t, clip, fade = 0.1) {
  const s = t && runs.get(raw(t))
  const r = s?.clips.get(clip)
  if (r && r.stopAt === null) { r.stopAt = time.now; r.out = fade }
}
// limp(thing, on, seconds): false, it gets up. Games read it back as thing.motion.limp, so it is
// kept on the thing too, or a body that fell would never be told to stand.
export function limp(t, on = true, fade = 0.3) {
  const s = stateOf(t)
  s.limp = on ? { at: time.now, fade } : null
  if (t && typeof t === 'object' && (on || t['motion/limp'])) try { t['motion/limp'] = !!on } catch { /* a thing gone */ }
}
export function knock(t, bone, push = [0, 0, 0]) {
  const s = stateOf(t)
  s.knocks.push({ bone, at: time.now, push: [Number(push[0]) || 0, Number(push[1]) || 0, Number(push[2]) || 0] })
  if (s.knocks.length > 8) s.knocks.shift()
}

// is it playing
export function playing(t, clip) { const r = t && runs.get(raw(t))?.clips.get(clip); return !!r && r.stopAt === null }
// a bone held turned, over whatever plays, until told otherwise; weight 0 lets it go
export function pose(t, bone, x = 0, y = 0, z = 0, weight = 1) { if (!t) return; const h = stateOf(t).held; if (weight > 0) h.set(bone, [x, y, z, Math.min(1, weight)]); else h.delete(bone) }
// feet set down in the last picture: { thing, bone, x, y, z }
export const footsteps = []
// the first of a thing's bones in the gpu's list of them, or -1
export const firstOf = (t) => globalThis.__porter?.renderer?.firstBone?.(t) ?? -1
export const lays = () => false
export const skins = () => {}

// The pose now: bone -> { turn: [x, y, z], move: [x, y, z] }, weights blended over clips.
export function poseOf(t, now = time.now) {
  const s = runs.get(raw(t))
  const out = new Map()
  if (!s) return out
  const acc = []
  for (const [clip, r] of s.clips) {
    let w = r.weight ?? 1
    const into = now - r.began
    if (r.fade > 0) w *= Math.min(1, into / r.fade)
    if (r.stopAt !== null) {
      const f = r.out > 0 ? 1 - (now - r.stopAt) / r.out : 0
      if (f <= 0) { s.clips.delete(clip); continue }
      w *= f
    }
    let lt = (now - r.start) * (r.rate ?? 1)
    if (clip.loop) lt = ((lt % clip.seconds) + clip.seconds) % clip.seconds
    else if (r.end !== undefined && lt >= r.end) lt = r.end
    else if (lt > clip.seconds + 0.5 && r.stopAt === null) { r.stopAt = now; r.out = r.out || 0.1 }
    else lt = Math.max(0, Math.min(clip.seconds, lt))
    if (clip.marks) { const was = r.told ?? 0; r.told = lt; for (const [at, fn] of clip.marks) if ((was <= at && lt > at) || (lt < was && (at >= was || at < lt))) try { fn(t) } catch (e) { console.error(e) } }
    if (w <= 0) continue
    // what the clip turns and what it moves are kept apart: a clip that only turns a bone leaves where
    // it stands to the clips under it
    const pose = new Map()
    const named = clip.skeleton?.names
    const reach = [], poles = new Map(), aims = []
    const entry = (b) => { if (typeof b === 'number') b = named?.[b] ?? b; let e = pose.get(b); if (!e) pose.set(b, (e = { turn: null, move: null })); return e }
    const p = {
      turn(b, x = 0, y = 0, z = 0) { const e = entry(b); e.turn = e.turn ? [e.turn[0] + x, e.turn[1] + y, e.turn[2] + z] : [x, y, z] },
      move(b, x = 0, y = 0, z = 0) { const e = entry(b); e.move = e.move ? [e.move[0] + x, e.move[1] + y, e.move[2] + z] : [x, y, z] },
      scale() {},
      swing(b, q) { entry(b).swing = q }, // (a stored clip's: a turn from rest as the whole body stands)
      ik(b, x = 0, y = 0, z = 0, k = 1) { reach.push({ bone: named?.[b] ?? b, at: [x, y, z], k: k ?? 1 }) },
      pole(b, x = 0, y = 0, z = 0) { poles.set(named?.[b] ?? b, [x, y, z]) },
      aim(b, x = 0, y = 0, z = 0, k = 1, face = false) { aims.push({ bone: named?.[b] ?? b, at: [x, y, z], k: k ?? 1, face }) },
    }
    try { clip.pose(p, lt, r.blend ?? 0.5) } catch { continue }
    acc.push([Math.min(1, w), pose])
    for (const i of reach) (out.reach ||= []).push({ ...i, k: i.k * Math.min(1, w), pole: poles.get(i.bone), to: r.to })
    for (const i of aims) (out.aims ||= []).push({ ...i, k: i.k * Math.min(1, w), to: r.to })
  }
  // Clips lay over one another in the order they began. A turn or a move takes over, by the clip's
  // weight, from what lies under it (the crouch's stepping legs take over its standing ones), but the
  // hips' move, which carries the whole body, adds (a step's bob rides on the crouch's low hips). What
  // a clip leaves alone, it leaves.
  for (const [w, pose] of acc) for (const [b, e] of pose) {
    const o = out.get(b) || { turn: [0, 0, 0], move: [0, 0, 0] }
    for (let i = 0; i < 3; i++) {
      if (e.turn) o.turn[i] += (e.turn[i] - o.turn[i]) * w
      if (e.move) o.move[i] += b === 'hips' ? e.move[i] * w : (e.move[i] - o.move[i]) * w
    }
    if (e.swing) { const u = o.swing || [0, 0, 0, 1], d = u[0] * e.swing[0] + u[1] * e.swing[1] + u[2] * e.swing[2] + u[3] * e.swing[3] < 0 ? -1 : 1, q = u.map((v, i) => v + (e.swing[i] * d - v) * w), l = Math.hypot(...q) || 1; o.swing = q.map((v) => v / l) }
    out.set(b, o)
  }
  for (const [b, h] of s.held) { const o = out.get(b) || { turn: [0, 0, 0], move: [0, 0, 0] }; for (let i = 0; i < 3; i++) o.turn[i] += h[i] * h[3]; out.set(b, o) }
  if (s.limp) out.limp = Math.min(1, (now - s.limp.at) / Math.max(0.05, s.limp.fade * 2))
  // knocks: a quick turn away from the push, settling in half a second
  for (const k of s.knocks) {
    const a = now - k.at
    if (a > 0.6) continue
    const f = Math.sin(Math.min(1, a / 0.6) * Math.PI) * 0.35
    const o = out.get(k.bone) || { turn: [0, 0, 0], move: [0, 0, 0] }
    o.turn[0] += -k.push[2] * f; o.turn[2] += k.push[0] * f
    out.set(k.bone, o)
  }
  // limp: the body folds to the ground
  if (s.limp) {
    const f = Math.min(1, (now - s.limp.at) / Math.max(0.05, s.limp.fade * 2))
    const set = (b, x, y, z, m) => { const o = out.get(b) || { turn: [0, 0, 0], move: [0, 0, 0] }; o.turn = o.turn.map((v, i) => v * (1 - f) + [x, y, z][i] * f); if (m) o.move = o.move.map((v, i) => v * (1 - f) + m[i] * f); out.set(b, o) }
    set('hips', -1.45, 0, 0, [0, -0.75, 0])
    set('spine', 0.2, 0, 0); set('chest', 0.15, 0, 0); set('head', 0.3, 0.4, 0)
    set('leftUpperArm', -0.4, 0, -1.2); set('rightUpperArm', -0.4, 0, 1.2)
    set('leftUpperLeg', 0.15, 0, -0.1); set('rightUpperLeg', 0.1, 0, 0.12)
  }
  return out
}
// for looking into: the clips on a thing now, in the order they lie, with their weights and what each sets
export function clipsOf(t) {
  const s = runs.get(raw(t))
  if (!s) return []
  return [...s.clips].map(([clip, r]) => ({ name: clip.name, weight: r.weight, stopping: r.stopAt !== null }))
}
