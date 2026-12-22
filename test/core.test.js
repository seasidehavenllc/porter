import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { boot } from '../runtime/headless.js'
import * as T from '../runtime/things.js'
import { statements } from '../runtime/jobs.js'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'games/core')
test('core: folders, laws, jobs, saves', async () => {
  let saved = ''
  const store = { get: () => saved, set: (v) => { saved = v } }
  let engine
  await boot(root, { seconds: 7, quiet: true, store, onLoaded: (e) => { engine = e } })
  await new Promise((ok) => setTimeout(ok, 300))
  for (let i = 0; i < 30; i++) { engine.step(1 / 60) }
  assert.deepEqual([...engine.errors.keys()], [])
  assert.equal(globalThis.startCoins, 5)
  assert.deepEqual([...globalThis.guardSaw], ['gate'])
  assert.equal(globalThis.laterRan, true)
  const you = [...T.having('purse')][0], note = [...T.having('note')][0], ask = [...T.having('ask')][0]
  assert.equal(you.purse.coins, 15); assert.ok(you.purse.crossed >= 3, 'crossed ' + you.purse.crossed)
  you.purse.coins = 999; assert.equal(you.purse.coins, 255)
  assert.equal(note.note.done, true); assert.equal(note.note.error, ''); assert.equal(note.note.total, 1)
  assert.equal(ask.ask.error, 'blocked')
  engine.saver.save()
  const s = JSON.parse(saved), kept = s.things.find((x) => x[2].purse)
  assert.equal(kept[2].purse.coins, 255); assert.equal(kept[2].purse.note, "it's; mine")
  assert.ok(kept[2].purse.till.$n > 0 && kept[2].purse.till.$n < 60)
  assert.ok(s.things.some((x) => x[2].note))
})
test('statements are split where they end', () => {
  assert.deepEqual(statements("a 'x;y'; -- c; d\nb;"), ["a 'x;y'", 'b'])
  assert.equal(statements('CREATE TRIGGER t AFTER INSERT ON a BEGIN UPDATE a SET x=1; END; SELECT 1').length, 2)
})
test('a player finds what they had', async () => {
  const { execFileSync } = await import('node:child_process'), fs = await import('node:fs'), os = await import('node:os')
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'save-')), 's.json')
  const go = () => JSON.parse(execFileSync(process.execPath, ['--import', './runtime/register.js', 'test/twice.js', root, f, '3', 'purse'], { encoding: 'utf8', cwd: path.join(root, '../../..') }))
  const a = go(), b = go()
  assert.equal(a.before.coins, 5); assert.equal(b.before.coins, 15); assert.equal(b.before.note, "it's; mine")
  assert.ok(Math.abs(b.before.till - 57) < 3, 'a time kept as how long from now: ' + b.before.till)
  assert.deepEqual(b.errors, []); assert.ok(b.things > a.things - 1 && b.things <= a.things + 2)
})
