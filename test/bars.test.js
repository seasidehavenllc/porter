import test from 'node:test'
import assert from 'node:assert'
import { noBar } from '../runtime/bars.js'
import { having, thoseWith, spawn, destroy } from '../runtime/things.js'
test('the strip kept for a bar the app does not have goes, and nothing else of the file', () => {
  const s = 'const [x,y,w,h]=canvas.safeArea;return [y,Math.max(54,canvas.width-x-w),h,Math.max(54,h)]'
  for (let i = 0; i < 2; i++) assert.equal(noBar(s), s.replace('54', '8')) // (asked twice: a pattern keeps no place)
  assert.equal(noBar('Math.max(54, canvas.width - x - w)'), null)
  assert.equal(noBar('const [x,y,w,h]=canvas.safeArea; Math.max(4,canvas.width-x-w)'), 'const [x,y,w,h]=canvas.safeArea; Math.max(4,canvas.width-x-w)')
})
test('a loop over things is true to what they have as it goes', () => {
  const a = spawn({ 't/one': {}, 't/two': {} }), b = spawn({ 't/one': {}, 't/two': {} }), c = spawn({ 't/one': {}, 't/two': {} })
  const met = []
  for (const t of having('t/one', 't/two')) { met.push(t); if (t === a) { delete b['t/two']; destroy(c) } }
  assert.deepEqual(met.map((t) => t.__id), [a.__id])
  b['t/two'] = {}
  assert.deepEqual(new Set([...having('t/one', 't/two')].map((t) => t.__id)), new Set([a.__id, b.__id]))
  assert.equal(thoseWith(['t/one', 't/none']).list.length, 0)
})
