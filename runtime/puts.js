// `t.shape.box = v` where the thing has nothing under shape yet: read by itself t.shape is undefined there, so
// such a write of a library property is made one of 'shape/box'. Only the text of a game's file changes, only
// where it writes one; anything that is no thing is written as it always was.
import * as acorn from 'acorn'
const NAMES = 'shape/box physics/body physics/joint physics/piece light/lamp light/sun motion/move motion/body sound/source fx/emit water/body geometry/scatter land/ground portal/to'.split(' ')
const LOOK = new RegExp('\\.(' + NAMES.map((n) => n.replace('/', '\\s*\\.\\s*')).join('|') + ')\\s*=(?!=)')
export function puts(source) {
  if (!LOOK.test(source)) return null
  let ast
  try { ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true }) } catch { return null }
  const found = []
  const walk = (n) => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(walk)
    const l = n.type === 'AssignmentExpression' && n.operator === '=' ? n.left : null
    if (l?.type === 'MemberExpression' && !l.computed && !l.optional && l.object.type === 'MemberExpression' && !l.object.computed && !l.object.optional && l.object.object.type !== 'Super' && NAMES.includes(l.object.property.name + '/' + l.property.name)) found.push([l.object.object, l, l.object.property.name, l.property.name])
    for (const k in n) if (k !== 'type' && k !== 'start' && k !== 'end') walk(n[k])
  }
  walk(ast.body)
  if (!found.length) return null
  // (only inserted text: a write within another keeps its place)
  const cuts = []
  for (const [on, l, a, b] of found) { cuts.push([on.start, on.start, '__putIn(']); cuts.push([on.end, l.end, `,'${a}','${b}').v`]) }
  cuts.sort((x, y) => x[0] - y[0] || x[1] - y[1])
  let out = '', at = 0
  for (const [s, e, t] of cuts) { out += source.slice(at, s) + t; at = Math.max(at, e) }
  // __putIn(thing, 'shape', 'box').v = value: one property set, so the value is what the expression gives
  return out + source.slice(at)
}
// (putIn is in things.js: the parser stays out of the built game)
