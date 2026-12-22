import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { addModel } from '../runtime/models.js'
import { stored } from '../runtime/lib/motion/stored.js'
import { play } from '../runtime/lib/motion.js'
import { bonesOfRig, rigFloats } from '../runtime/web/render/bones.js'
import { time } from '../runtime/things.js'
import { hullOf } from '../runtime/web/render/geometry.js'
import { createBuilder } from '../runtime/web/render/geometry.js'
const near = (a, b, e = 0.02) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`)
test('a stored model: its size, bones and clip', () => {
  const p = 'cdn/model-tower.glb', M = addModel(p, fs.readFileSync(new URL('./games/draw/cdn/model-tower.glb', import.meta.url)))
  assert.equal(M.tall, 2); assert.deepEqual(M.rig.names, ['Base', 'Top']); assert.deepEqual(stored(p).clips, ['Lean']); assert.equal(stored(p).bones.Top, 1)
  const ys = M.parts[0].at.filter((_, i) => i % 3 === 1); near(Math.min(...ys), 0); near(Math.max(...ys), 1)
  const t = { at: [0, 0, 0, 0], size: [1, 4, 1], rotation: [0, 0, 0] }, out = new Float32Array(rigFloats(M.rig))
  time.now = 10; play(t, stored(p).motion('lean'), { fade: 0, start: 9 })
  bonesOfRig(t, M.rig, time.now, out, 0)
  near(out[9], 2) // the upper bone, half way up four meters
  // a quarter turn about the file's +z is one about the thing's -z
  near(out[14], -Math.SQRT1_2); near(out[15], Math.SQRT1_2)
})
test('a hull and a beveled plate with a hole', () => {
  const cube = []; for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) cube.push([x, y, z]); cube.push([0.5, 0.5, 0.5])
  assert.equal(hullOf(cube).length, 12)
  let v = 0; for (const [a, b, c] of hullOf(cube)) v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
  near(v, 1)
  const P = []; createBuilder({ push20: (x) => P.push(x) }).extrude([[-1, -1], [1, -1], [1, 1], [-1, 1]], 0.5, 0, [[[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]])
  let area = 0; for (let i = 0; i < P.length; i += 3) if ([0, 1, 2].every((k) => Math.abs(P[i + k][2] - 0.25) < 1e-6)) { const [a, b, c] = [P[i], P[i + 1], P[i + 2]]; area += ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2 }
  near(area, 3)
})
