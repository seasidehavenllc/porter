// The porter's own f.wgsl: a game's JavaScript function of numbers as a WGSL function of the same name,
// by the reference's rule: a number is f32, [a, b, c] a vecNf; | & ^ << >> >>> and Math.imul are the same
// bits on both, and a function that returns one returns i32 (u32 for >>>). Run at build time over a game's
// files: wgslOf(file, name) answers the text a shader lays for it, the functions and tables it calls included.
import fs from 'node:fs'
import path from 'node:path'
import * as acorn from 'acorn'
import { registerHooks } from 'node:module'
import { pathToFileURL, fileURLToPath } from 'node:url'

// WHAT A GAME'S MODULES HOLD AT THE TOP, run in Node at build time: a table made by code (Array.from,
// a Float32Array, a call) is read as the module made it. Only a game's own files are run, and only to read them.
const LOCALS = (globalThis.__porterLocals ??= new Map())
let hooked = null, resolveFor = null
export async function loadLocals(files, resolve, root) {
  hooked ??= registerHooks({
    resolve(spec, ctx, next) {
      const from = ctx.parentURL?.startsWith('file:') ? fileURLToPath(ctx.parentURL.split('?')[0]) : null
      if (from && (from.startsWith(root) || spec.startsWith('lib/'))) { const r = resolveFor?.(spec, from); if (r) return { url: pathToFileURL(r).href + '?porter-locals', shortCircuit: true } }
      return next(spec, ctx)
    },
    load(url, ctx, next) {
      if (!url.endsWith('?porter-locals')) return next(url, ctx)
      const f = fileURLToPath(url.split('?')[0]), src = fs.readFileSync(f, 'utf8')
      let names = []
      try {
        const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module' })
        for (const st of ast.body) { const d = st.type === 'ExportNamedDeclaration' && st.declaration ? st.declaration : st; if (d.type === 'VariableDeclaration') for (const v of d.declarations) names.push(...patternNames(v.id)) }
      } catch {}
      const get = names.map((n) => `get ${n}() { return ${n} }`).join(', ')
      return { format: 'module', source: src + `\n;globalThis.__porterLocals.set(${JSON.stringify(f)}, { ${get} });\n`, shortCircuit: true }
    },
  })
  resolveFor = resolve
  for (const f of files) { if (LOCALS.has(f)) continue; try { await import(pathToFileURL(f).href + '?porter-locals') } catch {} }
}
// the names a declaration's pattern binds: a, { a, b: c }, [a, ...b]
export function patternNames(p) {
  if (!p) return []
  if (p.type === 'Identifier') return [p.name]
  if (p.type === 'ObjectPattern') return p.properties.flatMap((q) => patternNames(q.type === 'RestElement' ? q.argument : q.value))
  if (p.type === 'ArrayPattern') return p.elements.flatMap((q) => patternNames(q?.type === 'RestElement' ? q.argument : q))
  if (p.type === 'AssignmentPattern') return patternNames(p.left)
  return []
}
const localOf = (file, name) => { const L = LOCALS.get(file); if (!L) return undefined; try { const v = L[name]; return ArrayBuffer.isView(v) ? [...v] : v } catch { return undefined } }

// WGSL's reserved words and the builtins this writes, which a JS name may not be
const RESERVED = new Set(('NULL Self abstract active alignas alignof as asm asm_fragment async attribute auto await become cast catch class co_await co_return co_yield coherent column_major common compile compile_fragment concept const_cast consteval constexpr constinit crate debugger decltype delete demote demote_to_helper do dynamic_cast enum explicit export extends extern external fallthrough filter final finally friend from fxgroup get goto groupshared highp impl implements import inline instanceof interface layout lowp macro macro_rules match mediump meta mod module move mut mutable namespace new nil noexcept noinline nointerpolation non_coherent noncoherent noperspective null nullptr of operator package packoffset partition pass patch pixelfragment precise precision premerge priv protected pub public readonly ref regardless register reinterpret_cast require resource restrict self set shared sizeof smooth snorm static static_assert static_cast std subroutine super target template this thread_local throw trait try type typedef typeid typename typeof union unless unorm unsafe unsized use using varying virtual volatile wgsl where with writeonly yield ' +
  'alias bitcast bool break case const const_assert continue continuing default diagnostic discard else enable false fn for f16 f32 i32 if let loop override requires return struct switch true u32 var while ' +
  'array atomic mat2x2 mat3x3 mat4x4 ptr sampler texture vec2 vec3 vec4 vec2f vec3f vec4f vec2i vec3i vec4i vec2u vec3u vec4u ' +
  'abs acos asin atan atan2 ceil clamp cos cosh cross degrees distance dot exp exp2 floor fract inverseSqrt length log log2 max min mix normalize pow radians round select sign sin sinh smoothstep sqrt step tan tanh trunc fma modf frexp ldexp').split(/\s+/))
export const wgslName = (n) => (RESERVED.has(n) ? n + '_' : n)

const isVec = (t) => /^v[234]$/.test(t)
const vecN = (t) => Number(t[1])
const VEC = { v2: 'vec2f', v3: 'vec3f', v4: 'vec4f' }
const typeName = (t) => (t === 'f' ? 'f32' : t === 'i' ? 'i32' : t === 'u' ? 'u32' : t === 'b' ? 'bool' : VEC[t] || (t?.arr ? `array<${typeName(t.arr)}, ${t.n}>` : 'f32'))
const fnum = (v) => { if (!Number.isFinite(v)) return v > 0 ? '3.4e38' : v < 0 ? '-3.4e38' : '0.0'; const s = String(v); return /[.e]/.test(s) ? s : s + '.0' }
class Unsupported extends Error {}
const no = (what, node) => { throw new Unsupported(what + (node ? ` (${node.type})` : '')) }

// ---- the game's files, parsed once ---------------------------------------------------------------
export function makeCompiler({ resolve }) {
  const files = new Map() // file -> { ast, src, decls: Map(name -> node), imports: Map(local -> { file, name }), tag }
  const read = (file) => {
    if (files.has(file)) return files.get(file)
    let F = null
    try {
      const src = fs.readFileSync(file, 'utf8')
      const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module' })
      const decls = new Map(), imports = new Map()
      for (const s of ast.body) {
        const d = s.type === 'ExportNamedDeclaration' && s.declaration ? s.declaration : s
        if (d.type === 'FunctionDeclaration' && d.id) decls.set(d.id.name, d)
        if (d.type === 'VariableDeclaration') for (const v of d.declarations) { if (v.id.type === 'Identifier' && v.init) decls.set(v.id.name, v.init); else for (const n of patternNames(v.id)) decls.set(n, { type: 'Pattern' }) }
        if (s.type === 'ImportDeclaration') {
          const to = resolve(s.source.value, file)
          if (to) for (const sp of s.specifiers) if (sp.type === 'ImportSpecifier') imports.set(sp.local.name, { file: to, name: sp.imported.name })
        }
        if (s.type === 'ExportNamedDeclaration' && s.source) { // export { a as b } from
          const to = resolve(s.source.value, file)
          if (to) for (const sp of s.specifiers) imports.set('\0re:' + sp.exported.name, { file: to, name: sp.local.name })
        }
      }
      F = { ast, src, decls, imports, file, tag: path.basename(file).replace(/\W/g, '_').slice(0, 12) + '_' + (hash(file) % 4096).toString(36) }
    } catch { F = null }
    files.set(file, F)
    return F
  }
  // a name as the file sees it: its own declaration, or an import's, followed
  const lookup = (F, name, depth = 0) => {
    if (!F || depth > 8) return null
    if (F.decls.has(name)) return { F, node: F.decls.get(name), name }
    const im = F.imports.get(name) || F.imports.get('\0re:' + name)
    if (im) return lookup(read(im.file), im.name, depth + 1)
    return null
  }

  // ---- constants: what a module's names hold, worked out at build time ---------------------------
  const constCache = new Map()
  const constOf = (F, name) => {
    const key = F.file + '\0' + name
    if (constCache.has(key)) return constCache.get(key)
    constCache.set(key, undefined)
    const r = lookup(F, name)
    let v
    if (r && r.node.type !== 'FunctionDeclaration' && !/Function/.test(r.node.type)) { try { v = evalConst(r.F, r.node) } catch { v = localOf(r.F.file, r.name) } }
    constCache.set(key, v)
    return v
  }
  const evalConst = (F, n) => {
    switch (n.type) {
      case 'Literal': if (typeof n.value === 'number' || typeof n.value === 'boolean') return n.value; throw 0
      case 'ArrayExpression': return n.elements.map((e) => evalConst(F, e))
      case 'ObjectExpression': return Object.fromEntries(n.properties.map((p) => { if (p.type !== 'Property' || p.computed) throw 0; return [p.key.name ?? p.key.value, evalConst(F, p.value)] }))
      case 'UnaryExpression': { const a = evalConst(F, n.argument); return n.operator === '-' ? -a : n.operator === '+' ? +a : n.operator === '~' ? ~a : n.operator === '!' ? !a : (() => { throw 0 })() }
      case 'BinaryExpression': { const a = evalConst(F, n.left), b = evalConst(F, n.right); return new Function('a', 'b', `return a ${n.operator} b`)(a, b) }
      case 'Identifier': { const v = constOf(F, n.name); if (v === undefined) throw 0; return v }
      case 'MemberExpression': {
        if (n.object.type === 'Identifier' && n.object.name === 'Math' && !n.computed) { const v = Math[n.property.name]; if (typeof v === 'number') return v; throw 0 }
        const o = evalConst(F, n.object), k = n.computed ? evalConst(F, n.property) : n.property.name
        if (o == null || !(k in Object(o))) throw 0; return o[k]
      }
      case 'CallExpression': {
        if (n.callee.type === 'MemberExpression' && n.callee.object.name === 'Math') return Math[n.callee.property.name](...n.arguments.map((a) => evalConst(F, a)))
        throw 0
      }
      default: throw 0
    }
  }
  const constType = (v) => {
    if (typeof v === 'number') return 'f'
    if (typeof v === 'boolean') return 'b'
    if (Array.isArray(v) && v.length && v.every((x) => typeof x === 'number')) return v.length <= 4 && v.length >= 2 ? 'v' + v.length : { arr: 'f', n: v.length }
    if (Array.isArray(v) && v.length && v.every((x) => Array.isArray(x) && x.length >= 1 && x.length <= 4 && x.every((y) => typeof y === 'number'))) return { arr: 'v' + Math.max(2, ...v.map((x) => x.length)), n: v.length }
    return null
  }
  const constText = (v, t) => (t === 'f' ? fnum(v) : t === 'b' ? String(v) : isVec(t) ? `${VEC[t]}(${[...v, 0, 0, 0, 0].slice(0, vecN(t)).map(fnum).join(', ')})` : `array<${typeName(t.arr)}, ${t.n}>(${v.map((x) => constText(x, t.arr)).join(', ')})`)

  // ---- functions ------------------------------------------------------------------------------------
  const made = new Map() // key -> { name, text, deps: [keys], ret, params } | { error }
  const compiling = new Set()
  // param types each function is asked with, from its own uses
  function compileFn(F, node, name, key, outer) {
    if (made.has(key)) return made.get(key)
    if (compiling.has(key)) return { name, ret: 'f', params: null, pending: true }
    compiling.add(key)
    let res
    try { res = new Fn(F, node, name, key).run() } catch (e) { res = { error: e instanceof Unsupported ? e.message : String(e?.message || e), name } }
    compiling.delete(key)
    made.set(key, res)
    return res
  }

  class Fn {
    constructor(F, node, name, key) {
      this.F = F; this.node = node; this.name = name; this.key = key
      this.deps = new Set(); this.tables = new Map(); this.helpers = []
      this.scopes = [new Map()]
    }
    run() {
      const n = this.node
      if (n.async || n.generator) no('async or generator')
      const params = n.params.map((p) => { if (p.type === 'AssignmentPattern' && p.left.type === 'Identifier') p = p.left; if (p.type !== 'Identifier') no('a parameter that is not a name', p); return p.name })
      // a parameter's default: what a call that leaves it out hands it
      this.defaults = n.params.map((p) => { if (p.type !== 'AssignmentPattern') return null; try { const v = evalConst(this.F, p.right); return typeof v === 'number' ? { code: fnum(v), t: 'L', v } : typeof v === 'boolean' ? { code: String(v), t: 'b' } : null } catch { return null } })
      // a parameter indexed by a whole number is a vector as long as its highest index; else a number
      const ptypes = params.map((p) => this.paramType(p))
      this.params = params.map((p, i) => ({ js: p, t: ptypes[i] }))
      const assigned = this.assignedNames(n.body)
      for (const p of this.params) this.declare(p.js, p.t, assigned.has(p.js) ? 'p_' + wgslName(p.js) : wgslName(p.js))
      this.rets = []
      let body
      if (n.body.type === 'BlockStatement') body = this.block(n.body.body, 1)
      else { let e = this.expr(n.body); if (e.t === 'L') e = { code: fnum(e.v), t: 'f' }; this.rets.push(e.t); body = `  return \u0001R\u0001${e.code}\u0001E${typeof e.t === 'string' ? e.t : 'f'}\u0001;\n` }
      const ret = this.unify(this.rets)
      if (!ret) no('a function that returns nothing')
      // returns of another kind are made the one kind
      body = body.replace(/\u0001R\u0001([\s\S]*?)\u0001E(\w+)\u0001/g, (_, code, t) => (ret?.arr ? code : this.coerce({ code, t }, ret).code))
      const head = this.params.map((p) => `${this.scopes[0].get(p.js).w}: ${typeName(p.t)}`).join(', ')
      const copies = this.params.filter((p) => assigned.has(p.js)).map((p) => `  var ${wgslName(p.js)} = p_${wgslName(p.js)};\n`).join('')
      // the copies are named as the JS names them: the scope says so
      for (const p of this.params) if (assigned.has(p.js)) this.scopes[0].get(p.js).w = wgslName(p.js)
      const text = `fn ${wgslName(this.name)}(${head}) -> ${typeName(ret)} {\n${copies}${body}}`
      return { name: this.name, text, ret, params: ptypes, defaults: this.defaults, deps: [...this.deps], tables: [...this.tables.values()], helpers: this.helpers }
    }
    paramType(p) {
      let hi = -1, scalar = false
      const visit = (x, parent) => {
        if (!x || typeof x !== 'object') return
        if (x.type === 'MemberExpression' && x.object.type === 'Identifier' && x.object.name === p) {
          if (x.computed && x.property.type === 'Literal' && typeof x.property.value === 'number') hi = Math.max(hi, x.property.value)
          else if (!x.computed && /^[xyzw]$/.test(x.property.name)) hi = Math.max(hi, 'xyzw'.indexOf(x.property.name))
          else if (x.computed) hi = Math.max(hi, 3)
        }
        for (const k in x) { if (k === 'parent') continue; const c = x[k]; if (Array.isArray(c)) c.forEach((y) => visit(y, x)); else if (c && typeof c === 'object' && c.type) visit(c, x) }
      }
      visit(this.node.body)
      if (hi >= 0) return 'v' + Math.min(4, Math.max(2, hi + 1))
      return scalar ? 'f' : 'f'
    }
    assignedNames(body) {
      const s = new Set()
      const visit = (x) => {
        if (!x || typeof x !== 'object') return
        if (x.type === 'AssignmentExpression' && x.left.type === 'Identifier') s.add(x.left.name)
        if (x.type === 'UpdateExpression' && x.argument.type === 'Identifier') s.add(x.argument.name)
        for (const k in x) { const c = x[k]; if (Array.isArray(c)) c.forEach(visit); else if (c && typeof c === 'object' && c.type) visit(c) }
      }
      visit(body)
      return s
    }
    declare(js, t, w) { this.scopes.at(-1).set(js, { t, w: w || wgslName(js) }) }
    find(js) { for (let i = this.scopes.length - 1; i >= 0; i--) if (this.scopes[i].has(js)) return this.scopes[i].get(js); return null }
    unify(ts) {
      const a = ts.filter(Boolean)
      if (!a.length) return null
      const arr = a.find((t) => t?.arr)
      if (arr) return arr
      if (a.some((t) => isVec(t))) return 'v' + Math.max(...a.filter(isVec).map(vecN))
      if (a.every((t) => t === 'b')) return 'b'
      if (a.every((t) => t === 'i' || t === 'L')) return a.includes('i') ? 'i' : 'f'
      if (a.every((t) => t === 'u' || t === 'L')) return 'u'
      return 'f'
    }

    // ---- statements ----
    block(stmts, depth) {
      this.scopes.push(new Map())
      let out = ''
      for (const s of stmts) out += this.stmt(s, depth)
      this.scopes.pop()
      return out
    }
    stmt(s, d) {
      const ind = '  '.repeat(d)
      switch (s.type) {
        case 'EmptyStatement': return ''
        case 'BlockStatement': return `${ind}{\n${this.block(s.body, d + 1)}${ind}}\n`
        case 'ExpressionStatement': return this.exprStmt(s.expression, ind)
        case 'VariableDeclaration': {
          let out = ''
          for (const v of s.declarations) out += this.varDecl(v, ind)
          return out
        }
        case 'FunctionDeclaration': this.helper(s.id.name, s); return ''
        case 'ReturnStatement': {
          if (!s.argument) no('return of nothing')
          let e = this.expr(s.argument)
          if (e.t === 'L') e = { code: fnum(e.v), t: 'f' }
          this.rets.push(e.t)
          return `${ind}return \u0001R\u0001${e.code}\u0001E${typeof e.t === 'string' ? e.t : 'A'}\u0001;\n`
        }
        case 'IfStatement': {
          const c = this.truth(this.expr(s.test))
          let out = `${ind}if (${c}) {\n${this.body(s.consequent, d + 1)}${ind}}`
          if (s.alternate) out += ` else {\n${this.body(s.alternate, d + 1)}${ind}}`
          return out + '\n'
        }
        case 'ForStatement': {
          this.scopes.push(new Map())
          let init = ''
          if (s.init) init = s.init.type === 'VariableDeclaration' ? s.init.declarations.map((v) => this.varDecl(v, ind)).join('') : this.exprStmt(s.init, ind)
          const test = s.test ? this.truth(this.expr(s.test)) : 'true'
          const upd = s.update ? this.exprStmt(s.update, '').trim().replace(/;$/, '') : ''
          const body = this.body(s.body, d + 2)
          this.scopes.pop()
          return `${ind}{\n${init.replace(/^/gm, '  ')}${ind}  for (; ${test}; ${upd}) {\n${body}${ind}  }\n${ind}}\n`
        }
        case 'WhileStatement': return `${ind}while (${this.truth(this.expr(s.test))}) {\n${this.body(s.body, d + 1)}${ind}}\n`
        case 'DoWhileStatement': return `${ind}loop {\n${this.body(s.body, d + 1)}${ind}  if (!(${this.truth(this.expr(s.test))})) { break; }\n${ind}}\n`
        case 'BreakStatement': if (s.label) no('a labelled break'); return `${ind}break;\n`
        case 'ContinueStatement': if (s.label) no('a labelled continue'); return `${ind}continue;\n`
        default: no('a statement', s)
      }
    }
    body(s, d) { return s.type === 'BlockStatement' ? this.block(s.body, d) : this.block([s], d) }
    varDecl(v, ind) {
      if (!v.init) {
        if (v.id.type !== 'Identifier') no('a pattern with nothing in it')
        this.declare(v.id.name, 'f'); return `${ind}var ${wgslName(v.id.name)} = 0.0;\n`
      }
      if (v.init.type === 'ArrowFunctionExpression' || v.init.type === 'FunctionExpression') { if (v.id.type !== 'Identifier') no('a pattern'); this.helper(v.id.name, v.init); return '' }
      if (v.id.type === 'ArrayPattern') {
        const e = this.expr(v.init), tmp = `t_${this.tmp = (this.tmp || 0) + 1}`
        let out = `${ind}let ${tmp} = ${e.code};\n`
        v.id.elements.forEach((el, i) => {
          if (!el) return
          if (el.type !== 'Identifier') no('a nested pattern')
          const t = e.t?.arr || (isVec(e.t) ? 'f' : null)
          if (!t) no('a pattern of what is not a list')
          this.declare(el.name, t)
          out += `${ind}var ${wgslName(el.name)} = ${tmp}[${i}];\n`
        })
        return out
      }
      if (v.id.type !== 'Identifier') no('a pattern', v.id)
      let e = this.expr(v.init)
      if (e.t === 'L') e = { code: fnum(e.v), t: 'f' }
      if (e.t === 'O') no('an object')
      this.declare(v.id.name, e.t)
      return `${ind}var ${wgslName(v.id.name)}${e.t?.arr ? ': ' + typeName(e.t) : ''} = ${e.code};\n`
    }
    exprStmt(x, ind) {
      if (x.type === 'SequenceExpression') return x.expressions.map((e) => this.exprStmt(e, ind)).join('')
      if (x.type === 'AssignmentExpression') {
        const L = this.lvalue(x.left)
        let R = this.expr(x.right)
        if (x.operator === '=') return `${ind}${L.code} = ${this.coerce(R, L.t).code};\n`
        const op = x.operator.slice(0, -1)
        const r = this.binary(op, L, R)
        return `${ind}${L.code} = ${this.coerce(r, L.t).code};\n`
      }
      if (x.type === 'UpdateExpression') {
        const L = this.lvalue(x.argument)
        const one = L.t === 'i' ? '1' : L.t === 'u' ? '1u' : '1.0'
        return `${ind}${L.code} = ${L.code} ${x.operator[0]} ${one};\n`
      }
      if (x.type === 'ConditionalExpression') return `${ind}if (${this.truth(this.expr(x.test))}) {\n${this.exprStmt(x.consequent, ind + '  ')}${ind}} else {\n${this.exprStmt(x.alternate, ind + '  ')}${ind}}\n`
      if (x.type === 'LogicalExpression' && x.operator === '&&') return `${ind}if (${this.truth(this.expr(x.left))}) {\n${this.exprStmt(x.right, ind + '  ')}${ind}}\n`
      if (x.type === 'CallExpression') { const e = this.expr(x); return `${ind}_ = ${e.code};\n` }
      no('an expression standing alone', x)
    }
    lvalue(x) {
      if (x.type === 'Identifier') { const v = this.find(x.name); if (!v) no('a name of the module assigned'); return { code: v.w, t: v.t } }
      if (x.type === 'MemberExpression') { const e = this.member(x); return e }
      no('a place to assign', x)
    }
    helper(name, node) {
      // a function inside: a function of its own, of what it is handed and of the names around it it reads
      const free = this.freeNames(node).filter((n) => this.find(n))
      const fake = { ...node, params: [...node.params, ...free.map((n) => ({ type: 'Identifier', name: n }))] }
      const hname = `${this.name}_${name}`
      const key = this.key + '>' + name
      const sub = new Fn(this.F, fake, hname, key)
      // the outer names keep their kinds
      const res = (() => {
        const r = sub.runWith(free.map((n) => this.find(n).t))
        return r
      })()
      this.helpers.push(res)
      this.scopes.at(-1).set('\0fn:' + name, { name: hname, ret: res.ret, params: res.params, free })
    }
    freeNames(node) {
      const own = new Set(node.params.map((p) => p.name)), out = new Set()
      const visit = (x, parentKey, parent) => {
        if (!x || typeof x !== 'object') return
        if (x.type === 'Identifier' && !(parent?.type === 'MemberExpression' && parentKey === 'property' && !parent.computed) && !(parent?.type === 'Property' && parentKey === 'key')) { if (!own.has(x.name)) out.add(x.name) }
        if (x.type === 'VariableDeclarator' && x.id.type === 'Identifier') own.add(x.id.name)
        for (const k in x) { const c = x[k]; if (Array.isArray(c)) c.forEach((y) => visit(y, k, x)); else if (c && typeof c === 'object' && c.type) visit(c, k, x) }
      }
      visit(node.body)
      return [...out]
    }

    // ---- expressions: { code, t } with t f i u b v2 v3 v4 {arr,n}, or L (a number literal, its kind decided by use) ----
    expr(x) {
      switch (x.type) {
        case 'Literal':
          if (typeof x.value === 'number') return { code: fnum(x.value), t: 'L', v: x.value }
          if (typeof x.value === 'boolean') return { code: String(x.value), t: 'b' }
          no('a literal that is not a number')
        case 'Identifier': {
          if (x.name === 'undefined' || x.name === 'Infinity' || x.name === 'NaN') { if (x.name === 'Infinity') return { code: '3.4e38', t: 'f' }; no(x.name) }
          const v = this.find(x.name)
          if (v) return { code: v.w, t: v.t }
          return this.moduleName(x.name)
        }
        case 'ParenthesizedExpression': return this.expr(x.expression)
        case 'UnaryExpression': {
          const a = this.expr(x.argument)
          if (x.operator === '-') return a.t === 'L' ? { code: fnum(-a.v), t: 'L', v: -a.v } : { code: `(-${a.code})`, t: a.t }
          if (x.operator === '+') return this.num(a)
          if (x.operator === '!') return { code: `!(${this.truth(a)})`, t: 'b' }
          if (x.operator === '~') return { code: `(~${this.int(a).code})`, t: 'i' }
          no('the operator ' + x.operator)
        }
        case 'BinaryExpression': return this.binary(x.operator, this.expr(x.left), this.expr(x.right))
        case 'LogicalExpression': {
          if (x.operator === '??') return this.expr(x.left)
          const a = this.expr(x.left), b = this.expr(x.right)
          if (a.t === 'b' && b.t === 'b') return { code: `(${a.code} ${x.operator} ${b.code})`, t: 'b' }
          // a number's || and &&: which of the two it is
          const t = this.unify([a.t === 'L' ? 'f' : a.t, b.t === 'L' ? 'f' : b.t])
          const A = this.coerce(a, t), B = this.coerce(b, t), c = this.truth(a)
          return x.operator === '||' ? { code: `select(${B.code}, ${A.code}, ${c})`, t } : { code: `select(${A.code}, ${B.code}, ${c})`, t }
        }
        case 'ConditionalExpression': {
          const c = this.truth(this.expr(x.test)), a = this.expr(x.consequent), b = this.expr(x.alternate)
          if (a.t === 'L' && b.t === 'L') return { code: `select(${b.code}, ${a.code}, ${c})`, t: 'f' }
          const t = this.unify([a.t === 'L' ? null : a.t, b.t === 'L' ? null : b.t]) || 'f'
          return { code: `select(${this.coerce(b, t).code}, ${this.coerce(a, t).code}, ${c})`, t }
        }
        case 'ArrayExpression': {
          const els = x.elements.map((e) => { if (!e || e.type === 'SpreadElement') no('a list with a gap or a spread'); return this.expr(e) })
          if (els.every((e) => this.scalarish(e.t)) && els.length >= 2 && els.length <= 4) return { code: `vec${els.length}f(${els.map((e) => this.num(e).code).join(', ')})`, t: 'v' + els.length }
          if (els.every((e) => this.scalarish(e.t))) return { code: `array<f32, ${els.length}>(${els.map((e) => this.num(e).code).join(', ')})`, t: { arr: 'f', n: els.length } }
          const t = this.unify(els.map((e) => e.t))
          if (isVec(t)) return { code: `array<${VEC[t]}, ${els.length}>(${els.map((e) => this.coerce(e, t).code).join(', ')})`, t: { arr: t, n: els.length } }
          no('a list of lists')
        }
        case 'MemberExpression': return this.member(x)
        case 'CallExpression': return this.call(x)
        case 'SequenceExpression': no('a sequence')
        case 'AssignmentExpression': no('an assignment inside an expression')
        case 'UpdateExpression': no('++ inside an expression')
        default: no('an expression', x)
      }
    }
    scalarish(t) { return t === 'f' || t === 'L' || t === 'i' || t === 'u' }
    num(e) { return e.t === 'L' ? { code: fnum(e.v), t: 'f' } : e.t === 'i' || e.t === 'u' ? { code: `f32(${e.code})`, t: 'f' } : e.t === 'b' ? { code: `select(0.0, 1.0, ${e.code})`, t: 'f' } : e }
    int(e) {
      if (e.t === 'L') { const v = e.v | 0; return { code: v < 0 ? `(${v})` : String(v), t: 'i' } }
      if (e.t === 'i') return e
      if (e.t === 'u') return { code: `bitcast<i32>(${e.code})`, t: 'i' }
      if (e.t === 'b') return { code: `select(0, 1, ${e.code})`, t: 'i' }
      if (e.t === 'f') return { code: `i32(${e.code})`, t: 'i' }
      no('bits of a vector')
    }
    truth(e) { return e.t === 'b' ? e.code : e.t === 'L' ? String(e.v !== 0) : e.t === 'i' ? `(${e.code} != 0)` : e.t === 'u' ? `(${e.code} != 0u)` : isVec(e.t) ? 'true' : `(${e.code} != 0.0)` }
    coerce(e, t) {
      if (!t || e.t === t) return e.t === 'L' ? this.num(e) : e
      if (t === 'f') return this.num(e)
      if (t === 'i') return this.int(e)
      if (t === 'u') return e.t === 'L' ? { code: `${e.v >>> 0}u`, t: 'u' } : { code: `bitcast<u32>(${this.int(e).code})`, t: 'u' }
      if (t === 'b') return { code: this.truth(e), t: 'b' }
      if (isVec(t)) {
        if (this.scalarish(e.t)) return { code: `${VEC[t]}(${this.num(e).code})`, t }
        if (isVec(e.t)) return vecN(e.t) > vecN(t) ? { code: `${e.code}.${'xyzw'.slice(0, vecN(t))}`, t } : { code: `${VEC[t]}(${e.code}${', 0.0'.repeat(vecN(t) - vecN(e.t))})`, t }
      }
      return e
    }
    binary(op, a, b) {
      if (a.t === 'L' && b.t === 'L' && !['===', '!==', '==', '!='].includes(op)) { const v = new Function('a', 'b', `return a ${op} b`)(a.v, b.v); if (typeof v === 'number') return { code: fnum(v), t: 'L', v }; if (typeof v === 'boolean') return { code: String(v), t: 'b' } }
      if (['|', '&', '^', '<<', '>>'].includes(op)) {
        const A = this.int(a), B = this.int(b)
        if (op === '<<' || op === '>>') return { code: `(${A.code} ${op} u32(${B.code} & 31))`, t: 'i' }
        return { code: `(${A.code} ${op} ${B.code})`, t: 'i' }
      }
      if (op === '>>>') return { code: `(bitcast<u32>(${this.int(a).code}) >> u32(${this.int(b).code} & 31))`, t: 'u' }
      if (op === '**') {
        const A = this.num(a)
        if (b.t === 'L' && b.v === 2) return { code: `(${A.code} * ${A.code})`, t: A.t }
        if (b.t === 'L' && b.v === 0.5) return { code: `sqrt(${A.code})`, t: A.t }
        return { code: `pow(${A.code}, ${this.coerce(b, isVec(A.t) ? A.t : 'f').code})`, t: A.t }
      }
      const cmp = ['<', '>', '<=', '>=', '===', '!==', '==', '!='].includes(op)
      // the kind both are worked in
      const ta = a.t === 'L' ? null : a.t, tb = b.t === 'L' ? null : b.t
      let t
      if (isVec(ta) || isVec(tb)) t = 'v' + Math.max(isVec(ta) ? vecN(ta) : 0, isVec(tb) ? vecN(tb) : 0)
      else if ((ta === 'i' || !ta) && (tb === 'i' || !tb) && (ta || tb) && op !== '/') t = 'i'
      else if ((ta === 'u' || !ta) && (tb === 'u' || !tb) && (ta || tb) && op !== '/') t = 'u'
      else if (ta === 'b' && tb === 'b' && cmp) t = 'b'
      else t = 'f'
      if (t === 'i' && ((a.t === 'L' && !Number.isInteger(a.v)) || (b.t === 'L' && !Number.isInteger(b.v)))) t = 'f'
      if (t === 'u' && ((a.t === 'L' && !(Number.isInteger(a.v) && a.v >= 0)) || (b.t === 'L' && !(Number.isInteger(b.v) && b.v >= 0)))) t = 'f'
      if (isVec(t) && cmp) no('a comparison of vectors')
      const A = this.coerce(a, t), B = this.coerce(b, t)
      const o = op === '===' ? '==' : op === '!==' ? '!=' : op
      if (o === '%' && t === 'f') return { code: `(${A.code} - ${B.code} * trunc(${A.code} / ${B.code}))`, t }
      if (o === '%' && isVec(t)) return { code: `(${A.code} - ${B.code} * trunc(${A.code} / ${B.code}))`, t }
      return { code: `(${A.code} ${o} ${B.code})`, t: cmp ? 'b' : t }
    }
    index(obj, k) {
      // a list's place, by a whole number or a number made one
      const at = k.t === 'L' ? String(Math.trunc(k.v)) : `i32(${k.code})`
      if (isVec(obj.t)) return { code: `${obj.code}[${at}]`, t: 'f' }
      if (obj.t?.arr) return { code: `${obj.code}[${at}]`, t: obj.t.arr }
      no('an index into what is not a list')
    }
    member(x) {
      if (x.object.type === 'Identifier' && x.object.name === 'Math' && !x.computed) {
        const v = Math[x.property.name]
        if (typeof v === 'number') return { code: fnum(v), t: 'L', v }
        no('Math.' + x.property.name)
      }
      // a module's constant reached through it (PRINT.polka, TABLE[3]): its value
      try {
        const v = evalConst(this.F, x)
        const t = constType(v)
        if (typeof v === 'number') return { code: fnum(v), t: 'L', v }
        if (t) return this.table(this.constKey(x), v, t)
      } catch {}
      const o = this.expr(x.object)
      if (!x.computed) {
        if (x.property.name === 'length') { if (isVec(o.t)) return { code: fnum(vecN(o.t)), t: 'L', v: vecN(o.t) }; if (o.t?.arr) return { code: fnum(o.t.n), t: 'L', v: o.t.n } }
        if (/^[xyzw]{1,4}$/.test(x.property.name) && isVec(o.t)) return { code: `${o.code}.${x.property.name}`, t: x.property.name.length === 1 ? 'f' : 'v' + x.property.name.length }
        no('the field .' + x.property.name)
      }
      return this.index(o, this.expr(x.property))
    }
    constKey(x) { return this.F.src.slice(x.start, x.end) }
    table(src, v, t) {
      // a module's list: a private table of this file's own name
      const name = 'T_' + this.F.tag + '_' + (hash(src) % 65536).toString(36)
      if (typeof t === 'string') return { code: constText(v, t), t }
      this.tables.set(name, { name, text: `var<private> ${name}: ${typeName(t)} = ${constText(v, t)};` })
      return { code: name, t }
    }
    moduleName(name) {
      let v
      try { v = constOf(this.F, name) } catch {}
      if (v !== undefined) {
        if (typeof v === 'number') return { code: fnum(v), t: 'L', v }
        if (typeof v === 'boolean') return { code: String(v), t: 'b' }
        const t = constType(v)
        if (t) return this.table(name + '@' + this.F.file, v, t)
      }
      no('the name ' + name)
    }
    call(x) {
      const args = () => x.arguments.map((a) => { if (a.type === 'SpreadElement') no('a spread'); return this.expr(a) })
      const c = x.callee
      if (c.type === 'MemberExpression' && c.object.type === 'Identifier' && c.object.name === 'Math' && !c.computed) {
        const f = c.property.name
        if (f === 'hypot') {
          if (x.arguments.length === 1 && x.arguments[0].type === 'SpreadElement') { const e = this.expr(x.arguments[0].argument); return { code: `length(${e.code})`, t: 'f' } }
          const a = args().map((e) => this.num(e))
          if (a.length === 1) return { code: `abs(${a[0].code})`, t: 'f' }
          if (a.length <= 4) return { code: `length(vec${a.length}f(${a.map((e) => e.code).join(', ')}))`, t: 'f' }
          no('Math.hypot of more than four')
        }
        if (f === 'imul') { const [a, b] = args(); return { code: `(${this.int(a).code} * ${this.int(b).code})`, t: 'i' } }
        if (f === 'max' || f === 'min') {
          const a = args()
          if (!a.length) no('Math.' + f + '()')
          const t = this.unify(a.map((e) => (e.t === 'L' ? 'f' : e.t === 'i' || e.t === 'u' ? 'f' : e.t)))
          return a.map((e) => this.coerce(e, t)).reduce((p, e) => ({ code: `${f}(${p.code}, ${e.code})`, t }))
        }
        const one = { abs: 'abs', floor: 'floor', ceil: 'ceil', sqrt: 'sqrt', sin: 'sin', cos: 'cos', tan: 'tan', asin: 'asin', acos: 'acos', atan: 'atan', exp: 'exp', log: 'log', log2: 'log2', sign: 'sign', trunc: 'trunc', sinh: 'sinh', cosh: 'cosh', tanh: 'tanh', fround: '' }
        if (f in one) { const [a] = args(); const A = this.num(a); return { code: `${one[f]}(${A.code})`, t: A.t } }
        if (f === 'round') { const [a] = args(); const A = this.num(a); return { code: `floor(${A.code} + 0.5)`, t: A.t } }
        if (f === 'log10') { const [a] = args(); return { code: `(log2(${this.num(a).code}) * 0.30102999566)`, t: 'f' } }
        if (f === 'atan2') { const [a, b] = args(); return { code: `atan2(${this.num(a).code}, ${this.num(b).code})`, t: 'f' } }
        if (f === 'pow') { const [a, b] = args(); return this.binary('**', a, b) }
        if (f === 'cbrt') { const [a] = args(); const A = this.num(a); return { code: `(sign(${A.code}) * pow(abs(${A.code}), 1.0 / 3.0))`, t: 'f' } }
        no('Math.' + f)
      }
      if (c.type !== 'Identifier') no('a call of what is not a name')
      // a function inside this one
      const inner = this.find('\0fn:' + c.name)
      if (inner) {
        const a = args()
        const all = [...a.map((e, i) => this.coerce(e, inner.params[i] || 'f')), ...inner.free.map((n) => { const v = this.find(n); return { code: v.w, t: v.t } })]
        return { code: `${inner.name}(${all.map((e) => e.code).join(', ')})`, t: inner.ret }
      }
      const r = lookup(this.F, c.name)
      if (!r) no('the function ' + c.name)
      let node = r.node
      if (node.type !== 'FunctionDeclaration' && node.type !== 'ArrowFunctionExpression' && node.type !== 'FunctionExpression') no('a call of ' + c.name)
      const key = r.F.file + '#' + r.name
      const res = compileFn(r.F, node, r.name, key)
      if (res.error) no(`${r.name}: ${res.error}`)
      this.deps.add(key)
      const a = args()
      const ps = res.params || a.map(() => 'f')
      for (let i = a.length; i < ps.length; i++) { const d = res.defaults?.[i]; if (!d) no(`${r.name} asked with too few`); a.push(d) }
      return { code: `${wgslName(r.name)}(${a.map((e, i) => this.coerce(e, ps[i] || 'f').code).join(', ')})`, t: res.ret || 'f' }
    }
  }
  Fn.prototype.runWith = function (types) {
    // a function inside: its last params are the outer names it reads, of their kinds
    const n = this.node, k = n.params.length - types.length
    const orig = this.paramType.bind(this)
    this.paramType = (p) => { const i = n.params.findIndex((q) => q.name === p); return i >= k ? types[i - k] : orig(p) }
    return this.run()
  }

  // ---- the text a shader lays for f -----------------------------------------------------------------
  function wgslOf(file, name) {
    const F = read(file)
    if (!F) return null
    const r = lookup(F, name)
    if (!r || !/Function/.test(r.node.type)) return null
    const key = r.F.file + '#' + r.name
    const res = compileFn(r.F, r.node, r.name, key)
    if (res.error) return { error: res.error }
    const parts = [], seen = new Set()
    const lay = (k) => {
      if (seen.has(k)) return
      seen.add(k)
      const m = made.get(k)
      if (!m || m.error) return
      for (const d of m.deps) lay(d)
      const own = (x) => { for (const t of x.tables || []) parts.push(t.text); for (const h of x.helpers || []) own(h); if (x !== m) parts.push(x.text) }
      own(m)
      parts.push(m.text)
    }
    lay(key)
    return { text: [...new Set(parts)].join('\n') }
  }
  return { wgslOf, read }
}

function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) } return h >>> 0 }
