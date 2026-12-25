// The people a game's files describe (people/x.json), made while the game is built, so that none need be made while it
// is played: each is a file beside the game (people-made/), read when they are first to be seen (web/people.js).
//   node web/people-ahead.js <built folder> <the game's data, a JSON file>
// Each file: gzip of a person as runtime/web/render/people-packed.js packs them.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { fork } from 'node:child_process'
import { createHash } from 'node:crypto'
import { packPerson } from '../runtime/web/render/people-packed.js'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const plain = (person) => ({ at: [1, 0, 0, 0], size: [1, 1.8, 1], avatar: { person, drawn: person } })
const worker = (out) => { try { const f = fs.readdirSync(path.join(out, 'assets')).find((f) => /^people-worker.*\.js$/.test(f)); return f && path.resolve(out, 'assets', f) } catch { return null } }
export async function peopleAhead(out, data, keep = null) {
  const names = Object.keys(data).filter((n) => /^people\/[^/]+\.json$/.test(n)), file = worker(out)
  if (!file || !names.length) return null
  const packed = fs.readFileSync(new URL('../runtime/web/render/people-packed.js', import.meta.url))
  const mark = createHash('sha1').update(fs.readFileSync(file)).update(packed).update(JSON.stringify(names.map((n) => [n, data[n]]))).digest('hex').slice(0, 16), kept = keep && path.join(keep, mark)
  const dir = path.join(out, 'people-made'), told = path.join(os.tmpdir(), `people-${process.pid}.json`)
  if (kept && fs.existsSync(path.join(kept, 'index.json'))) { fs.cpSync(kept, dir, { recursive: true }); const n = Object.keys(JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')).people).length; return { n, of: names.length, size: fs.readdirSync(dir).reduce((k, f) => k + fs.statSync(path.join(dir, f)).size, 0), why: [] } }
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(told, JSON.stringify(data))
  const index = { people: {} }, why = new Map(); let next = 0, size = 0
  await Promise.all(Array.from({ length: Math.max(1, Math.min(4, os.availableParallelism())) }, () => new Promise((done) => {
    const c = fork(fileURLToPath(import.meta.url), ['--one', file, told], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] })
    let at = null
    const give = () => { at = names[next++]; if (at === undefined) c.kill(); else c.send({ name: at, dir }) }
    c.on('message', (m) => { if (m.file) { index.pk ||= m.pk; index.people[m.name] = [m.file, m.reads]; size += m.size } else if (m.error) why.set(m.error, (why.get(m.error) || 0) + 1); give() })
    c.on('exit', done); c.on('error', done); give()
  })))
  fs.rmSync(told, { force: true })
  const n = Object.keys(index.people).length
  if (!n) { fs.rmSync(dir, { recursive: true, force: true }); return { n, size, why: [...why.keys()] } }
  index.people = Object.fromEntries(Object.entries(index.people).sort(([a], [b]) => (a < b ? -1 : 1)))
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(index))
  if (kept && n === names.length) { fs.rmSync(kept, { recursive: true, force: true }); fs.cpSync(dir, kept, { recursive: true }) }
  return { n, of: names.length, size, why: [...why.keys()] }
}

if (process.argv[2] === '--one') {
  const got = new Map(); let ids = 0
  globalThis.self = globalThis; globalThis.onmessage = null; globalThis.postMessage = (m) => got.get(m.id)?.(m)
  const ask = (m) => new Promise((ok) => { const id = m.data ? 0 : ++ids; got.set(id, ok); globalThis.onmessage({ data: { ...m, id } }) })
  const up = import(pathToFileURL(process.argv[3]).href).then(() => ask({ data: JSON.parse(fs.readFileSync(process.argv[4], 'utf8')) }))
  process.on('message', async ({ name, dir }) => {
    try {
      const u = await up; if (u.error) throw new Error(u.error)
      const { made, pk, error } = await ask({ ahead: true, thing: plain(name) })
      if (error || !made.fine) throw new Error(error || 'nobody is drawn')
      const gz = zlib.gzipSync(packPerson(made, pk), { level: 9 }), file = createHash('sha1').update(gz).digest('hex').slice(0, 12) + '.bin'
      fs.writeFileSync(path.join(dir, file), gz)
      process.send({ name, file, reads: made.reads, pk, size: gz.length })
    } catch (e) { process.send({ name, error: String(e?.message || e).slice(0, 160) }) }
  })
} else if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(JSON.stringify(await peopleAhead(process.argv[2], JSON.parse(fs.readFileSync(process.argv[3], 'utf8')))))
