// One game run without a screen for the survey: each error told by its line, the game's own names masked.
import fs from 'node:fs'
import path from 'node:path'
import { boot } from '../runtime/headless.js'
const root = path.resolve(process.argv[2])
const KEEP = new Set('const let var if else for of in return new null undefined true false this function typeof await async export import from Math Object Array Float32Array Uint8Array time me room having spawn gpu files page canvas pointer mainCamera Worker document window navigator globalThis self'.split(' '))
function masked(file, line) {
  const src = fs.readFileSync(file, 'utf8'), names = new Set(KEEP)
  for (const m of src.matchAll(/import\s+([^'"]+?)\s+from\s+['"](lib\/[^'"]+)['"]/g)) for (const n of m[1].matchAll(/[\w$]+/g)) names.add(n[0])
  return (src.split('\n')[line - 1] || '').trim().slice(0, 400).replace(/\/\/.*$/, '').replace(/(['"`])(?:(?!\1).)*\1/g, "''").replace(/(\.?)([A-Za-z_$][\w$]*)/g, (m, dot, n) => (dot || names.has(n) ? m : '_')).slice(0, 220)
}
const out = new Set()
const tell = (where, e) => {
  const frames = String(e?.stack || '').split('\n').slice(1), mine = frames.map((l) => /(?:file:\/\/)?(\/[^\s):]+\.m?js)(?:\?[^:]*)?:(\d+)/.exec(l)).filter(Boolean)
  const g = mine.find((m) => m[1].startsWith(root + '/')), first = mine[0]
  const engine = first && !first[1].startsWith(root) ? ' in ' + path.basename(first[1]) + ':' + first[2] : ''
  const msg = String(e?.message || e).replace(/'[^']*'/g, (m) => (/reading|export named/.test(String(e?.message)) ? m : "''")).replace(/^[\w$.()[\]]+(?= is not)/, (m) => '…' + (/\.[\w$]+$/.exec(m)?.[0] || (/^(on|post|import|self|Audio|Offscreen|URL|Worker|fetch|document|window|local|world)/.test(m) ? m : ''))).slice(0, 140)
  out.add(`${msg}${engine}${g ? ' :: ' + masked(g[1], +g[2]) : ' :: ' + (/library|physics|save|net/.test(where) ? where : 'no line')}`)
}
const { engine } = await boot(root, { seconds: +process.argv[3] || 4, quiet: true, onError: tell })
for (const l of out) console.log('ERR ' + l)
process.exit(0)
