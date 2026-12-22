// One game run without a screen for the survey: each error told by its line, the game's own names masked.
import fs from 'node:fs'
import path from 'node:path'
import { boot, gameFiles } from '../runtime/headless.js'
const root = path.resolve(process.argv[2])
const KEEP = new Set('const let var if else for of in return new null undefined true false this function typeof await async export import from Math Object Array Float32Array Uint8Array time me room having spawn gpu files page canvas pointer mainCamera Worker document window navigator globalThis self'.split(' '))
function masked(file, line, at = 0) {
  const src = fs.readFileSync(file, 'utf8'), names = new Set(KEEP)
  for (const m of src.matchAll(/import\s+([^'"]+?)\s+from\s+['"](lib\/[^'"]+)['"]/g)) for (const n of m[1].matchAll(/[\w$]+/g)) names.add(n[0])
  return (src.split('\n')[line - 1] || '').slice(at).trim().slice(0, 400).replace(/\/\/.*$/, '').replace(/(['"`])(?:(?!\1).)*\1/g, "''").replace(/(\.?)([A-Za-z_$][\w$]*)/g, (m, dot, n) => (dot || names.has(n) ? m : '_')).slice(0, 220)
}
// where the names in that line came from: each one's last declaration over it, masked the same
function origins(file, line) {
  const lines = fs.readFileSync(file, 'utf8').split('\n'), here = (lines[line - 1] || '').slice(0, 400), seen = new Set(), o = []
  for (const m of here.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)/g)) {
    if (KEEP.has(m[1]) || seen.has(m[1])) continue
    seen.add(m[1])
    const re = new RegExp('(?:const|let|var|,)\\s*' + m[1].replace(/\$/g, '\\$') + '\\s*=(?![=>])|(?:function\\s*[\\w$]*\\s*|=\\s*)\\([^)]*\\b' + m[1].replace(/\$/g, '\\$') + '\\b[^)]*\\)|(?:import|const|let)\\s*\\{[^}]*\\b' + m[1].replace(/\$/g, '\\$') + '\\b')
    for (let i = line - 1; i >= Math.max(0, line - 400); i--) if (re.test(lines[i])) { const at = re.exec(lines[i]).index, t = masked(file, i + 1, at); if (t && !o.includes(t)) o.push(t); break }
    if (o.length > 3) break
  }
  return o.map((t) => ' <= ' + t.slice(0, 130)).join('')
}
// the kinds of the fields a line reads, as the game's own schemas say them, and who called the line
const kinds = (text) => { const o = new Set(), defs = globalThis.__porter?.world?.defs; for (const m of text.matchAll(/\.([a-z]\w*)/g)) for (const [, d] of defs || []) { const k = d.schema && typeof d.schema === 'object' ? d.schema[m[1]] : undefined; if (k !== undefined) o.add('.' + m[1] + ': ' + (typeof k === 'string' ? k : 'a choice')) } return o.size ? ' {' + [...o].slice(0, 6).join(', ') + '}' : '' }
// a field no schema names: the lines anywhere in the game that write it, and how the things that hold it were made
let lastFile = '', lastLine = 0
const unnamed = (text) => {
  const defs = [...(globalThis.__porter?.world?.defs || [])], o = []
  for (const f of new Set([...text.matchAll(/\.(own|practice|at)\b/g)].map((m) => m[1]))) {
    if (f === 'at' || defs.some(([, d]) => d.schema && typeof d.schema === 'object' && f in d.schema)) { if (f !== 'at') o.push(' [' + f + ' is in a schema]'); continue }
    let n = 0
    for (const file of gameFiles(root).js) fs.readFileSync(file, 'utf8').split('\n').forEach((l, i) => { if (n < 7 && new RegExp('\\b' + f + '\\b').test(l.replace(/\/\/.*$/, '')) && !(file === lastFile && i + 1 === lastLine)) { n++; o.push(' [' + f + ' written: ' + masked(file, i + 1).slice(0, 160) + ']') } })
    if (!n) o.push(' [' + f + ' never written]')
  }
  return o.join('')
}
// what a value was asked of: the function's own lines, wherever in the game it stands
const askedOf = (file, line) => {
  const o = [], l = fs.readFileSync(file, 'utf8').split('\n')[line - 1] || ''
  for (const m of l.matchAll(/=\s*([A-Za-z_$][\w$]*)\s*\(/g)) for (const f of gameFiles(root).js) {
    const t = fs.readFileSync(f, 'utf8').split('\n'), i = t.findIndex((x) => new RegExp('(function\\s+|const\\s+|let\\s+)' + m[1].replace(/\$/g, '\\$') + '\\s*[=(]').test(x)); if (i < 0) continue
    o.push(' [asked of: ' + [0, 1, 2, 3].map((k) => masked(f, i + 1 + k)).join(' / ').slice(0, 420) + ']'); break
  }
  return o.slice(0, 2).join('')
}
// a value of another file's: how that file makes it, and every line there and here that puts one in its place
const madeAt = (file, line) => {
  const o = [], here = fs.readFileSync(file, 'utf8').split('\n'), names = new Set(), q = (x) => x.replace(/\$/g, '\\$')
  const add = (t) => { for (const m of t.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)/g)) if (!KEEP.has(m[1])) names.add(m[1]) }
  add(here[line - 1] || '')
  for (const n of [...names]) { const t = here.find((l) => new RegExp('(?:const|let|var)\\s+' + q(n) + '\\s*=').test(l)); if (t) add(t) }
  for (const n of names) for (const f of gameFiles(root).js) {
    const t = fs.readFileSync(f, 'utf8').split('\n'), re = new RegExp('export\\s+(?:const|let|var|function)\\s+' + q(n) + '\\b'), i = t.findIndex((l) => re.test(l)); if (i < 0) continue
    o.push(' [made: ' + masked(f, i + 1, Math.max(0, t[i].search(re))).slice(0, 260) + (t.some((l, k) => k !== i && new RegExp('(?<![.\\w$])' + q(n) + '\\s*=(?!=)').test(l)) ? ' and put anew later' : '') + ']'); break
  }
  return o.slice(0, 5).join('')
}
// where a local came from when it is a field of something: the head of the function it stands in, and who calls that
const heldFrom = (file, line) => {
  const t = fs.readFileSync(file, 'utf8').split('\n'), used = new Set([...(t[line - 1] || '').matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)/g)].map((m) => m[1]).filter((n) => !KEEP.has(n))), o = []
  for (let i = line - 1; i >= Math.max(0, line - 200) && o.length < 2; i--) {
    const m = /(?:let|const|var)\s+([A-Za-z_$][\w$]*)\s*=\s*([A-Za-z_$][\w$]*)\.[A-Za-z_$][\w$]*/.exec(t[i]); if (!m || !used.has(m[1])) continue
    let k = i; while (k > 0 && !/\bfunction\b|=>/.test(t[k])) k--
    const head = t[k], param = new RegExp('\\([^)]*\\b' + m[2].replace(/\$/g, '\\$') + '\\b[^)]*\\)').test(head), made = t.findIndex((l) => new RegExp('(?:const|let|var|import)\\b[^;]*\\b' + m[2].replace(/\$/g, '\\$') + '\\b').test(l))
    o.push(' [held of ' + (param ? 'an argument' : KEEP.has(m[2]) ? m[2] : made >= 0 ? masked(file, made + 1).slice(0, 200) : 'a name nothing here makes') + '; in ' + masked(file, k + 1).slice(0, 140) + ']')
    const fn = /function\s+([\w$]+)/.exec(head)?.[1]
    if (fn && param) for (const f of gameFiles(root).js) fs.readFileSync(f, 'utf8').split('\n').forEach((l, j) => { const c = l.search(new RegExp('(?<!function )(?<![.\\w$])' + fn.replace(/\$/g, '\\$') + '\\(')); if (c >= 0 && o.length < 5) o.push(' [called: ' + masked(f, j + 1, Math.max(0, c - 60)).slice(0, 200) + ']') })
  }
  return o.join('')
}
const callers = (mine, g) => mine.filter((m) => m[1].startsWith(root + '/') && m !== g).slice(0, 2).map((m) => ' ^^ ' + masked(m[1], +m[2]) + askedOf(m[1], +m[2]) + madeAt(m[1], +m[2]) + heldFrom(m[1], +m[2]) + origins(m[1], +m[2])).join('')
const out = new Set()
const tell = (where, e) => {
  const frames = String(e?.stack || '').split('\n').slice(1), mine = frames.map((l) => /(?:file:\/\/)?(\/[^\s):]+\.m?js)(?:\?[^:]*)?:(\d+)/.exec(l)).filter(Boolean)
  const g = mine.find((m) => m[1].startsWith(root + '/')), first = mine[0]
  const engine = first && !first[1].startsWith(root) ? ' in ' + path.basename(first[1]) + ':' + first[2] : ''
  const msg = String(e?.message || e).replace(/'[^']*'/g, (m) => (/reading|export named/.test(String(e?.message)) ? m : "''")).replace(/^[\w$.()[\]]+(?= is not)/, (m) => '…' + (/\.[\w$]+$/.exec(m)?.[0] || (/^(on|post|import|self|Audio|Offscreen|URL|Worker|fetch|document|window|local|world)/.test(m) ? m : ''))).slice(0, 140)
  out.add(`${msg}${engine}${g ? ' :: ' + masked(g[1], +g[2]) + origins(g[1], +g[2]) + kinds(masked(g[1], +g[2]) + origins(g[1], +g[2])) + callers(mine, g) + unnamed((lastFile = g[1], lastLine = +g[2], masked)(g[1], +g[2]) + origins(g[1], +g[2])) : ' :: ' + (/library|physics|save|net/.test(where) ? where : 'no line')}`)
}
const { engine } = await boot(root, { seconds: +process.argv[3] || 4, quiet: true, onError: tell })
const times = [...engine.errors.values()]
console.log('TIMES ' + times.map((n) => (n > 100 ? 'every picture' : n > 1 ? 'some' : 'once')).join(', '))
for (const l of out) console.log('ERR ' + l)
process.exit(0)
