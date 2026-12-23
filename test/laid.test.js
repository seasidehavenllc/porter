import test from 'node:test'
import assert from 'node:assert/strict'
import { half, small, lying, markOf, SMALL } from '../runtime/web/render/laid.js'
const back = (h) => { const s = h >> 15 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023; return e ? s * 2 ** (e - 15) * (1 + m / 1024) : s * 2 ** -14 * (m / 1024) }
test('a small number says what a large one said', () => { for (const v of [0, 1, -1, 0.5, 0.0431, 3.25, 17, 255, 1023, 2.4, 1e-5, -0.33]) assert.ok(Math.abs(back(half(v)) - v) <= Math.abs(v) / 1500 + 6e-8, v + ' ' + back(half(v))); assert.ok(back(half(1e9)) > 65000) })
const corner = (x, y) => { const a = new Array(20).fill(0); a[0] = x; a[1] = y; a[5] = 1; a[6] = 0.25; a[18] = x; return a }
const square = new Float32Array([corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 0), corner(1, 1), corner(0, 1)].flat())
test('a square is four corners and its triangles are where they were', () => { const l = lying(square, 80, true); assert.equal(l.verts.byteLength, 4 * SMALL); assert.equal(l.index.length, 6); const f = new Float32Array(l.verts.buffer); const at = [...l.index].map((i) => [f[i * 13], f[i * 13 + 1]]); assert.deepEqual(at, [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) })
test('corners asked for by number stay in their order', () => { const l = lying(square, 80, true, false); assert.equal(l.index, null); assert.equal(l.verts.byteLength, 6 * SMALL) })
test('one shape twice has one mark, another its own', () => { const b = square.slice(); assert.equal(markOf(square), markOf(b)); b[7] = 0.1; assert.notEqual(markOf(square), markOf(b)) })
