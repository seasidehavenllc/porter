// Runs a game with a save kept in a file, printing what its player has: run it twice to see what came back.
//   node --import ./runtime/register.js test/twice.js <game> <save file> [seconds] [property to print]
import fs from 'node:fs'
import { boot } from '../runtime/headless.js'
import * as T from '../runtime/things.js'
const [game, file, seconds = 6, show = ''] = process.argv.slice(2)
let before
const { engine } = await boot(game, { seconds: +seconds, quiet: true, store: { get: () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''), set: (v) => fs.writeFileSync(file, v) },
  onLoaded: () => { before = show ? JSON.parse(JSON.stringify([...T.having(show)][0]?.[show] ?? null)) : null } })
engine.saver.save()
const s = JSON.parse(fs.readFileSync(file, 'utf8'))
console.log(JSON.stringify({ bytes: fs.statSync(file).size, things: s.things.length, props: [...new Set(s.things.flatMap((t) => Object.keys(t[2])))], before, errors: [...engine.errors] }))
