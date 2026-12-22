// lib/motion/parts, the porter's own: a body from numbers: { bones, how } for lib/motion's rig
export function parts({ legs = 2, arms = 0, neck = 1, tail = 0, leg = 0.4, wings = 0 } = {}) {
  const bones = { hips: { at: [0, -0.5 + leg, 0] }, chest: { parent: 'hips', at: [0, -0.5 + leg + 0.1, -0.2] } }, how = { legs: [], arms: [], neck: [], tail: [], wings: [] }
  let on = 'chest'
  for (let i = 0; i < Math.max(1, neck); i++) { const n = 'neck' + (i || ''); bones[n] = { parent: on, at: [0, -0.5 + leg + 0.15 + (i + 1) * 0.12, -0.25 - i * 0.05] }; how.neck.push(n); on = n }
  bones.head = { parent: on, at: [0, Math.min(0.4, -0.5 + leg + 0.25 + neck * 0.12), -0.35] }
  for (let i = 0; i < legs; i++) { const s = i % 2 ? 1 : -1, z = legs > 2 ? -0.3 + (0.6 * Math.floor(i / 2)) / Math.max(1, Math.ceil(legs / 2) - 1) : 0, L = ['upper', 'lower', 'foot'].map((k) => 'leg' + i + k); bones[L[0]] = { parent: z > 0 || legs <= 2 ? 'hips' : 'chest', at: [s * 0.2, -0.5 + leg, z] }; bones[L[1]] = { parent: L[0], at: [s * 0.2, -0.5 + leg / 2, z] }; bones[L[2]] = { parent: L[1], at: [s * 0.2, -0.48, z] }; how.legs.push(L) }
  for (let i = 0; i < arms; i++) { const s = i % 2 ? 1 : -1, L = ['upper', 'lower', 'hand'].map((k) => 'arm' + i + k); bones[L[0]] = { parent: 'chest', at: [s * 0.25, 0.2, 0] }; bones[L[1]] = { parent: L[0], at: [s * 0.3, 0, 0] }; bones[L[2]] = { parent: L[1], at: [s * 0.32, -0.2, 0] }; how.arms.push(L) }
  on = 'hips'
  for (let i = 0; i < tail; i++) { const n = 'tail' + i; bones[n] = { parent: on, at: [0, -0.5 + leg, 0.25 + 0.08 * i], loose: 0.1 }; how.tail.push(n); on = n }
  for (let i = 0; i < wings; i++) { const s = i % 2 ? 1 : -1, n = 'wing' + i; bones[n] = { parent: 'chest', at: [s * 0.15, 0.1, 0] }; how.wings.push([n]) }
  return { bones, how }
}
