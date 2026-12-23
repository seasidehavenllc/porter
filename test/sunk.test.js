import test from 'node:test'
import assert from 'node:assert/strict'
import { sunk } from '../runtime/web/render/land.js'
test('flat ground is never far under itself, however coarse', () => { for (const cell of [1, 16, 256]) assert.ok(sunk(cell, 0) <= 0.02) })
test('hills hide a coarse piece as before', () => { assert.equal(sunk(4, 40), 0.24) })
