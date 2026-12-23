import test from 'node:test'
import assert from 'node:assert/strict'
import { reachOf, stepAt, STEPS, WAYS } from '../runtime/web/render/farsight.js'
const air = (thick) => Float32Array.from({ length: STEPS * WAYS }, (_, i) => 12 * Math.exp(-thick * stepAt(i % STEPS)))
test('clear air hides nothing', () => assert.equal(reachOf(air(0)), Infinity))
test('thick air hides what is past it, never what can still be told', () => { const r = reachOf(air(0.029)); assert.ok(r > 252 && r < 320, String(r)) })
test('one clear way is enough to see far', () => { const a = air(0.029); a[3 * STEPS + STEPS - 1] = 1; assert.equal(reachOf(a), Infinity) })
test('an answer that is no number hides nothing', () => { const a = air(0.029); a[STEPS - 1] = NaN; assert.equal(reachOf(a), Infinity) })
