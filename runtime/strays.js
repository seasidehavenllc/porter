// A library file a game took for its own is written for the rest of Spawn's library. Of the character builder's
// files, one whose neighbours neither the game nor the porter has can't run: the porter's own builder stands in for
// it, and for whatever of the game's leans on it. A game that took all of them keeps every one.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), 'lib')
const taken = (f) => /ejected from library\//.test(fs.readFileSync(f, 'utf8').slice(0, 600))
function given(f, seen = new Set()) { // the names a file exports, or null when it can't be told
  if (seen.has(f)) return new Set(); seen.add(f)
  const t = fs.readFileSync(f, 'utf8'), o = new Set()
  for (const m of t.matchAll(/^\s*export\s+(?:async\s+)?(?:const|let|var|function\*?|class)\s+([\w$]+)/gm)) o.add(m[1])
  for (const m of t.matchAll(/^\s*export\s+(?:const|let|var)\s+([^;]*?)(?:;|$)/gm)) for (const n of m[1].matchAll(/(?:^|,)\s*([\w$]+)\s*=/g)) o.add(n[1])
  for (const m of t.matchAll(/^\s*export\s*\{([^}]*)\}/gm)) for (const n of m[1].split(',')) { const w = n.trim().split(/\s+as\s+/).pop().trim(); if (w) o.add(w) }
  for (const m of t.matchAll(/^\s*export\s*\*\s*from\s*['"](\.[^'"]+)['"]/gm)) { const g = path.resolve(path.dirname(f), m[1]); if (fs.existsSync(g)) for (const n of given(g, seen)) o.add(n) }
  if (/^\s*export\s+(?:const|let|var)\s*[{[]/m.test(t)) o.any = true
  return o
}
const known = new Map()
export function strays(root) {
  if (known.has(root)) return known.get(root)
  const out = new Set(), dir = path.join(root, 'avatar'), files = []
  known.set(root, out)
  const visit = (d) => { if (fs.existsSync(d)) for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) visit(p); else if (/\.m?js$/.test(e.name) && taken(p)) files.push(p) } }
  visit(dir)
  const find = (id, from) => {
    const name = (id.startsWith('lib/') ? id.slice(4) : path.relative(root, path.resolve(path.dirname(from), id)).replace(/\\/g, '/')).replace(/\.m?js$/, '')
    for (const g of [name + '.js', name + '.mjs']) { const f = path.join(root, g); if (fs.existsSync(f) && !out.has(f) && (!id.startsWith('lib/') || taken(f))) return f }
    return [path.join(LIB, name + '.js'), path.join(LIB, name, 'index.js')].find((f) => fs.existsSync(f)) || null
  }
  for (let more = true; more;) {
    more = false
    for (const f of files) {
      if (out.has(f)) continue
      const t = fs.readFileSync(f, 'utf8')
      for (const m of t.matchAll(/^\s*(?:import|export)\s*(?:([\w$]+)\s*,?\s*)?(?:\{([^}]*)\}|\*\s*(?:as\s+[\w$]+)?)?\s*from\s*['"]((?:lib\/|\.)[^'"]+)['"]/gm)) {
        // (only the builder's own files: what else of the library it reads the porter answers as it can)
        if (!/^(\.|lib\/avatar\/)/.test(m[3])) continue
        const g = find(m[3], f)
        if (g && !g.startsWith(LIB)) continue // the game's own copy: its business
        const has = g && given(g)
        if (!g || (m[2] && !has.any && m[2].split(',').some((n) => { const w = n.replace(/\/\*.*?\*\//g, '').trim().split(/\s+as\s+/)[0]; return w && !has.has(w) }))) { out.add(f); more = true; break }
      }
    }
  }
  return out
}
