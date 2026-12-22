// What a game's shader may say loosely and a browser's compiler won't take, put the strict way, one line at a time.
const OPEN = '([{', SHUT = ')]}'
// the place an expression begins and ends around a spot, by its own parentheses, commas and semicolons
function around(line, pos) {
  let a = pos, b = pos, depth = 0
  for (a = pos - 1; a >= 0; a--) { const c = line[a]; if (SHUT.includes(c)) depth++; else if (OPEN.includes(c)) { if (!depth) break; depth-- } else if (!depth && (c === ',' || c === ';' || (c === '=' && !'=!<>'.includes(line[a - 1]) && line[a + 1] !== '='))) break }
  a++
  const r = /^\s*(return|let\s+\w+\s*:|var\s+\w+\s*:)\s/.exec(line.slice(a)); if (r) a += r[0].length
  for (depth = 0, b = pos; b < line.length; b++) { const c = line[b]; if (OPEN.includes(c)) depth++; else if (SHUT.includes(c)) { if (!depth) break; depth-- } else if (!depth && (c === ',' || c === ';')) break }
  return [a, b]
}
const OPS = ['<<=', '>>=', '<<', '>>', '&&', '||', '==', '!=', '<=', '>=', '->', '+', '-', '*', '/', '%', '&', '|', '^', '<', '>']
// the operators at the top of an expression: [operator, where]
function operators(x) {
  const o = []
  let depth = 0, value = false
  for (let i = 0; i < x.length; i++) {
    const c = x[i]
    if (OPEN.includes(c)) { depth++; value = false; continue }
    if (SHUT.includes(c)) { depth--; value = true; continue }
    if (depth || c === ' ') continue
    const n = /^(\d[\w.]*(?:[eE][-+]?\d+\w*)?|\.\d+\w*|[A-Za-z_][\w.]*|\.[A-Za-z_]\w*)/.exec(x.slice(i))
    if (n) { i += n[0].length - 1; value = true; continue }
    const op = OPS.find((k) => x.startsWith(k, i))
    if (op) { if (value) o.push([op, i]); i += op.length - 1; value = false }
  }
  return o
}
const LEVEL = { '||': 0, '&&': 1, '|': 2, '^': 3, '&': 4, '==': 5, '!=': 5, '<': 6, '>': 6, '<=': 6, '>=': 6, '<<': 7, '>>': 7, '+': 8, '-': 8, '*': 9, '/': 9, '%': 9 }
// every group an expression means by the usual order, in parentheses where two operators meet
function grouped(x) {
  const ops = operators(x)
  if (ops.length < 2) return x
  const low = Math.min(...ops.map(([o]) => LEVEL[o])), cuts = ops.filter(([o]) => LEVEL[o] === low)
  let out = '', at = 0
  for (const [o, i] of [...cuts, ['', x.length]]) { const part = x.slice(at, i), k = operators(part); out += (k.length ? part.replace(/^(\s*)([\s\S]*?)(\s*)$/, (_, p, m, q) => `${p}(${grouped(m)})${q}`) : part) + o; at = i + o.length }
  return out
}
// the operand after an operator, or before it
function operand(line, at, way) {
  if (way > 0) { const s = line.slice(at), m = /^\s*[-!~]?\s*(\d[\w.]*|\.\d+\w*|[A-Za-z_][\w.]*)?/.exec(s); let i = m[0].length; for (;;) { if (s[i] === '(' || s[i] === '[') { let d = 0; do { if (OPEN.includes(s[i])) d++; else if (SHUT.includes(s[i])) d--; i++ } while (d && i < s.length) } else { const f = /^\.\w+/.exec(s.slice(i)); if (!f) break; i += f[0].length } } const lead = /^\s*/.exec(s)[0].length; return [at + lead, at + i] }
  let i = at; while (line[i - 1] === ' ') i--
  const end = i
  for (;;) { if (line[i - 1] === ')' || line[i - 1] === ']') { let d = 0; do { i--; if (SHUT.includes(line[i])) d++; else if (OPEN.includes(line[i])) d-- } while (d && i > 0) } const w = /[\w.]+$/.exec(line.slice(0, i)); if (!w) break; i -= w[0].length; if (line[i - 1] !== ')' && line[i - 1] !== ']') break }
  return [i, end]
}
const NUM = { f32: 1, i32: 1, u32: 1 }
// one line said strictly, or null when it isn't one of these. said: the compiler's words; pos: where in the line;
// zeros(name, from): the values a struct's fields after the first `from` take
export function mendLine(line, said, pos = 0, zeros = null) {
  let m = /mixing '(\S+)' and '(\S+)' requires parenthes/.exec(said)
  if (m) { const [a, b] = around(line, pos), g = grouped(line.slice(a, b)); return g !== line.slice(a, b) ? line.slice(0, a) + g + line.slice(b) : null }
  m = /operator ?([-+*/%<>=!]=?) ?\((f32|i32|u32), ?(f32|i32|u32)\)/.exec(said)
  if (m && m[2] !== m[3]) {
    const to = m[2] === 'f32' || m[3] === 'f32' ? 'f32' : 'u32', right = m[2] === to
    // the operator meant: the first of it at or after the place told, else on the line
    const find = (from) => { for (let i = from; i < line.length; i++) if (line.startsWith(m[1], i) && !'=<>!'.includes(line[i + m[1].length] || ' ') && (m[1].length > 1 || !'=<>!'.includes(line[i - 1] || ' '))) return i; return -1 }
    let i = find(pos); if (i < 0) i = find(0); if (i < 0) return null
    const [a, b] = right ? operand(line, i + m[1].length, 1) : operand(line, i, -1), x = line.slice(a, b)
    if (!x || x.startsWith(to + '(')) return null
    return line.slice(0, a) + `${to}(${x})` + line.slice(b)
  }
  if (/returned 'Painted_', expected 'vec4<f32>'/.test(said)) { const t = /return\s+(Painted_\s*\([\s\S]*\))\s*;/.exec(line); return t ? line.replace(t[0], () => `return lit(litOf_(${t[1]}));`) : null }
  m = /type mismatch for argument \d+ in call to '(\w+)', expected '(\w+)', got '(\w+)'/.exec(said)
  // a thing kept as its number
  if (m && m[2] === 'Thing' && NUM[m[3]]) { const t = line.replace(new RegExp('\\b' + m[1] + '\\s*\\(\\s*([\\w.]+)(?=\\s*[,)])', 'g'), (a, x) => a.slice(0, a.length - x.length) + `T_(f32(${x}))`); return t === line ? null : t }
  if (m && ((m[2] === 'Thing' && m[3] === 'VertexOutput') || (NUM[m[2]] && NUM[m[3]]))) {
    let a = pos, b = pos
    if (m[2] === 'Thing') { const c = new RegExp('\\b' + m[1] + '\\s*\\(\\s*(\\w+)(?=\\s*[,)])').exec(line); if (!c) return null; b = c.index + c[0].length; return line.slice(0, b) + '.thing' + line.slice(b) }
    ;[a, b] = around(line, pos); const x = line.slice(a, b)
    return x.trim() && !x.trim().startsWith(m[2] + '(') ? line.slice(0, a) + `${m[2]}(${x.trim()})` + line.slice(b) : null
  }
  m = /(?:structure|struct)? ?constructor has too few (?:inputs|arguments): expected (\d+), found (\d+)/.exec(said)
  if (m && zeros) {
    for (const c of line.matchAll(/\b([A-Z]\w*)\s*\(/g)) {
      const rest = zeros(c[1], +m[2], +m[1]); if (!rest) continue
      let i = c.index + c[0].length, d = 1; for (; i < line.length && d; i++) { if (OPEN.includes(line[i])) d++; else if (SHUT.includes(line[i])) d-- }
      if (d) return null
      const inside = line.slice(c.index + c[0].length, i - 1); let n = 1, q = 0; for (const ch of inside) { if (OPEN.includes(ch)) q++; else if (SHUT.includes(ch)) q--; else if (ch === ',' && !q) n++ }
      if (n !== +m[2]) continue
      return line.slice(0, i - 1) + ', ' + rest.join(', ') + line.slice(i - 1)
    }
  }
  return null
}
// a struct's fields from the nth on, each with what it is when nobody says: rough for roughness, nothing for the rest
export function restOf(text, from, all) {
  const body = /struct\s+\w+\s*\{([^}]*)\}/.exec(text || '')?.[1]
  if (!body) return null
  const f = body.replace(/\/\/.*$/gm, '').split(/,(?![^<]*>)|\n|;/).map((s) => /(\w+)\s*:\s*([\w<>, ]+)/.exec(s)).filter(Boolean)
  return f.length === all ? f.slice(from).map((m) => (/rough/i.test(m[1]) ? '.9' : m[2].trim() + '()')) : null
}
