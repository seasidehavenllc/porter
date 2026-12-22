// Node module hooks: a game's files import './name' without '.js', and 'lib/<name>' from the
// engine's library. Both resolve here; the library goes to the porter's own modules.
import { strays } from './strays.js'
import { fileURLToPath, pathToFileURL } from 'node:url'
import fs from 'node:fs'
import path from 'node:path'
import * as acorn from 'acorn'
import { puts } from './puts.js'

const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), 'lib')

// where the game stands: the folder with world.yml over a file
const roots = new Map()
function rootOf(file) { let d = path.dirname(file); if (roots.has(d)) return roots.get(d); let at = d; while (at !== path.dirname(at) && !fs.existsSync(path.join(at, 'world.yml'))) at = path.dirname(at); const r = fs.existsSync(path.join(at, 'world.yml')) ? at : null; roots.set(d, r); return r }
const taken = (f) => fs.existsSync(f) && /ejected from library\//.test(fs.readFileSync(f, 'utf8').slice(0, 600)) && !stray(f)
const stray = (f) => { const r = rootOf(f); return !!r && strays(r).has(f) }
function own(name, parent) {
  const root = parent?.startsWith('file:') ? rootOf(fileURLToPath(parent)) : null
  if (!root) return null
  const last = name.split('/').pop()
  for (const g of [name + '.js', name + '.mjs', 'lib/' + name + '.mjs', 'lib/' + name + '.js', name + '/' + last + '.js', name + '/' + last + '.mjs']) if (taken(path.join(root, g))) return path.join(root, g)
  return null
}
// The names a module gives, so far as its text says (null: it passes on another's whole)
const gives = new Map()
function namesOf(file) {
  if (gives.has(file)) return gives.get(file)
  const set = new Set()
  gives.set(file, set)
  try {
    for (const n of acorn.parse(fs.readFileSync(file, 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' }).body) {
      if (n.type === 'ExportDefaultDeclaration') set.add('default')
      if (n.type === 'ExportAllDeclaration') { gives.set(file, null); return null }
      if (n.type !== 'ExportNamedDeclaration') continue
      n.specifiers.forEach((s) => set.add(s.exported.name))
      const d = n.declaration
      if (d?.id) set.add(d.id.name)
      for (const v of d?.declarations || []) { if (v.id.type === 'Identifier') set.add(v.id.name); else if (v.id.type === 'ObjectPattern') v.id.properties.forEach((p) => set.add(p.value?.name)); else v.id.elements?.forEach((p) => p && set.add(p.name)) }
    }
  } catch { gives.set(file, null); return null }
  return set
}
// A name asked of a module that has none of it is undefined, as in the web build (and on Spawn), not an error:
// `import { a, b } from 'lib/x'` where x gives no b becomes the import of a, and `const b = undefined`.
async function lenient(source, url, ask) {
  let ast
  try { ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'module' }) } catch { return source }
  let out = '', at = 0
  for (const n of ast.body) {
    if (!(n.type === 'ImportDeclaration' || (n.type === 'ExportNamedDeclaration' && n.source)) || !n.specifiers.length) continue
    let names = null
    try { const r = await ask(n.source.value, { parentURL: url }); names = r.url.startsWith('porter-missing:') ? new Set() : r.url.startsWith('file:') ? namesOf(fileURLToPath(r.url)) : null } catch { continue }
    if (!names) continue
    const wants = (s) => (s.type === 'ImportDefaultSpecifier' ? 'default' : s.type === 'ImportSpecifier' ? s.imported.name : s.type === 'ExportSpecifier' ? s.local.name : null)
    const lost = n.specifiers.filter((s) => wants(s) && !names.has(wants(s)))
    if (!lost.length) continue
    const left = n.specifiers.filter((s) => !lost.includes(s)), txt = (s) => source.slice(s.start, s.end)
    const def = left.filter((s) => s.type === 'ImportDefaultSpecifier').map(txt), star = left.filter((s) => s.type === 'ImportNamespaceSpecifier').map(txt), named = left.filter((s) => /^(Import|Export)Specifier$/.test(s.type)).map(txt)
    const from = JSON.stringify(n.source.value), word = n.type === 'ImportDeclaration' ? 'import' : 'export'
    const clause = [...def, ...star, ...(named.length ? [`{ ${named.join(', ')} }`] : [])].join(', ')
    out += source.slice(at, n.start) + (clause ? `${word} ${clause} from ${from};` : `import ${from};`)
    out += lost.map((s) => (word === 'import' ? `var ${s.local.name};` : `var __lost_${s.exported.name}; export { __lost_${s.exported.name} as ${s.exported.name} };`)).join('')
    at = n.end
  }
  return at ? out + source.slice(at) : source
}
let asking = null

export async function resolve(spec, context, next) {
  asking ||= (s, c) => resolve(s, { ...context, ...c }, next)
  if (spec.startsWith('lib/')) {
    const name = spec.slice(4)
    const mine = own(name, context.parentURL)
    if (mine) return { url: pathToFileURL(mine).href, shortCircuit: true }
    for (const f of [path.join(LIB, name + '.js'), path.join(LIB, name, 'index.js')]) if (fs.existsSync(f)) return { url: pathToFileURL(f).href, shortCircuit: true }
    return { url: 'porter-missing:' + spec, shortCircuit: true }
  }
  if ((spec.startsWith('./') || spec.startsWith('../')) && context.parentURL?.startsWith('file:') && /^(\.m?js)?$/.test(path.extname(spec)) && !(path.extname(spec) && fs.existsSync(path.resolve(path.dirname(fileURLToPath(context.parentURL)), spec)) && !stray(path.resolve(path.dirname(fileURLToPath(context.parentURL)), spec)))) {
    const base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), spec).replace(/\.m?js$/, '')
    for (const f of [base + '.js', base + '.mjs', path.join(base, 'index.js')]) if (fs.existsSync(f) && !stray(f)) return { url: pathToFileURL(f).href, shortCircuit: true }
    // an ejected file's neighbour that was not ejected: the library's
    const root = rootOf(fileURLToPath(context.parentURL))
    if (root && !path.relative(root, base).startsWith('..')) { const n = path.relative(root, base), mine = own(n, context.parentURL); for (const f of [mine, path.join(LIB, n + '.js')]) if (f && fs.existsSync(f)) return { url: pathToFileURL(f).href, shortCircuit: true }; return { url: 'porter-missing:lib/' + n, shortCircuit: true } }
  }
  return next(spec, context)
}

export async function load(url, context, next) {
  if (url.startsWith('porter-missing:')) {
    // A library module the porter has no version of yet: every name it is asked for is a no-op.
    return { format: 'module', shortCircuit: true, source: `export default new Proxy(function(){},{get:()=>()=>{}});\nconsole.warn('porter: no library module ${url.slice(15)}')` }
  }
  // Game files are ES modules whatever their folder's package.json says.
  if (url.startsWith('file:') && url.endsWith('.js') && !url.includes('/node_modules/') && !url.includes('/porter/runtime/')) {
    const r = await next(url, { ...context, format: 'module' })
    return { ...r, format: 'module', source: ((t) => puts(t) ?? t)(String(asking ? await lenient(String(r.source), url, asking) : r.source)) }
  }
  return next(url, context)
}
