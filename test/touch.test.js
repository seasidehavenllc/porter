import test from 'node:test'
import assert from 'node:assert/strict'
import { pressAt, plainly } from '../runtime/web/boxes.js'
import { thinner } from '../runtime/web/render/renderer.js'

// a box as the page has it: closest() finds itself, then what it is in
const box = (thing, parentElement = null) => ({ __thing: thing, parentElement, closest() { return this } })

test('a finger on a button\'s words presses the button, not nothing', () => {
  const screen = box({ press: {} }), button = box({ press: {} }, screen), words = box({ text: 'NEW RUN' }, button)
  assert.equal(pressAt(words), button.__thing)
  assert.equal(pressAt(button), button.__thing)
  assert.equal(pressAt(box({ text: 'title' })), null)
  assert.equal(pressAt(null), null)
})

test('an arrow is a letter; a picture the game asked for stays one', () => {
  assert.equal(plainly('RUN \u25b6'), 'RUN \u25b6\ufe0e')
  assert.equal(plainly('\u25b6\ufe0f 12 #1 \ud83d\ude00'), '\u25b6\ufe0f 12 #1 \ud83d\ude00')
})

test('a far shape is made of fewer triangles, each with its own look, none moved past a cell', () => {
  const N = 40, out = []
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 0], [1, 1], [0, 1]]) out.push((i + a) / N, 0, (j + b) / N, i)
  const arr = new Float32Array(out), bytes = new Uint8Array(arr.buffer), cell = 0.1
  const t = new Float32Array(thinner(bytes, 16, cell).buffer)
  assert.ok(t.length > 0 && t.length < arr.length / 4, `${t.length / 12} of ${arr.length / 12}`)
  for (let i = 0; i < t.length; i += 12) { assert.equal(t[i + 3], t[i + 7]); assert.ok(Math.abs(t[i] - t[i + 3] / N) <= cell + 1 / N) }
  const same = thinner(bytes, 16, 1e-4)
  assert.equal(same.length, arr.length)
})
