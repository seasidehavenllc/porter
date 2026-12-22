// Jobs: what a property's file asks to be done for its things, `export const job = { ... }`. A thing with
// that property whose `done` is false is waiting; its answer is written on it and `done` set, with `error`
// saying why where it could not be.
//
// The porter has no server, so each job is done on the device where it can be, and refused plainly where it
// can't: { sql } on a database of the device's own, { request } by the device itself, { milestone } { score }
// { stat } { check } { playerState } { rooms } { say } here; { prompt } { odds } { voice } { savi } ask a model
// of Spawn's, which a game off Spawn has none of: "blocked", unless the page gives porterJobs an answerer.
import * as T from './things.js'

export const LOCAL_JOBS = ['sql', 'request', 'milestone', 'score', 'stat', 'check', 'playerState', 'rooms', 'say', 'notify', 'forget']
export const REMOTE_JOBS = ['prompt', 'odds', 'voice', 'savi']

// {field} in a text: the thing's own field, {me} who made it
export const fill = (text, look) => String(text).replace(/\{([\w.]+)\}/g, (_, k) => { const v = look(k); return v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v) })
// a statement's {field}s as bound values, never as text of the statement
export function bind(statement, look) {
  const values = []
  const sql = String(statement).replace(/\{([\w.]+)\}/g, (_, k) => { const v = look(k); values.push(v === undefined ? null : typeof v === 'boolean' ? +v : v && typeof v === 'object' ? JSON.stringify(ArrayBuffer.isView(v) ? Array.from(v) : v) : v); return '?' })
  return { sql, values }
}
// a file of statements, one by one (a ; inside quotes, a comment or a trigger's body ends none)
export function statements(text) {
  const out = []
  let cur = '', q = null, begins = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i], two = text.slice(i, i + 2)
    if (q) { cur += c; if (c === q) q = null; continue }
    if (two === '--') { while (i < text.length && text[i] !== '\n') i++; cur += '\n'; continue }
    if (two === '/*') { const e = text.indexOf('*/', i + 2); i = e < 0 ? text.length : e + 1; cur += ' '; continue }
    if (c === "'" || c === '"' || c === '`') { q = c; cur += c; continue }
    if (/\bbegin$/i.test(cur) && /\s/.test(c) && /\bcreate\s+(temp\w*\s+)?trigger\b/i.test(cur)) begins = 1
    if (begins && /\bend$/i.test(cur) && (c === ';' || /\s/.test(c))) begins = 0
    if (c === ';' && !begins) { if (cur.trim()) out.push(cur.trim()); cur = ''; continue }
    cur += c
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

const table = (r) => (r?.length ? r[r.length - 1].values.map((row) => Object.fromEntries(row.map((v, i) => [r[r.length - 1].columns[i], v]))) : [])

export function createJobs(engine, { database, store, fetchImpl = globalThis.fetch?.bind(globalThis), answer } = {}) {
  const busy = new WeakSet(), kinds = []
  const kept = (() => { try { return JSON.parse(store?.get() || '{}') } catch { return {} } })()
  const keep = () => { try { store?.set(JSON.stringify(kept)) } catch (e) { engine.record('jobs', e) } }
  let db = null
  const openDb = () => (db ||= database ? database() : Promise.reject(Object.assign(new Error('no database'), { why: 'blocked' })))
  const refuse = (why) => { throw Object.assign(new Error(why), { why }) }

  for (const [name, m] of engine.mods) if (m?.job && typeof m.job === 'object') kinds.push([name, m, m.job])

  // answers go to fields of the schema's own names: one of a row's columns, or the whole as text
  function give(t, name, m, got) {
    const p = t[name], sch = m.schema && typeof m.schema === 'object' ? m.schema : {}
    for (const k in got) if (k in sch) p[k] = sch[k] === 'text' && got[k] !== null && typeof got[k] === 'object' ? JSON.stringify(got[k]) : got[k]
  }

  async function run(t, name, m, job) {
    const p = t[name]
    const look = (k) => (k === 'me' ? engine.me.key || String(engine.me.id) : k === 'me.name' ? engine.me.name : k === 'me.token' ? '' : k.startsWith('me.') ? engine.me[k.slice(3)] : p?.[k])
    if (job.sql !== undefined) {
      const d = await openDb(), list = Array.isArray(job.sql) ? job.sql : [job.sql], sch = m.schema || {}
      if (list.some((s) => s && typeof s === 'object')) refuse('refused') // another game's database
      const { rows, changes } = d.all(list.map((s) => bind(s, look)))
      const got = { rows, changes }
      if (rows[0]) for (const k in rows[0]) if (k in sch && !['done', 'error', 'rows', 'changes'].includes(k)) got[k] = rows[0][k]
      return got
    }
    if (job.request !== undefined) {
      const r = typeof job.request === 'object' ? job.request : { url: job.request }
      const url = fill(r.url, look)
      if (!/^https:\/\//.test(url)) refuse('refused')
      const headers = Object.fromEntries(Object.entries(r.headers || {}).map(([k, v]) => [k, fill(v, look)]))
      const body = r.body === undefined ? undefined : typeof r.body === 'string' ? fill(r.body, look) : fill(JSON.stringify(r.body), look)
      const res = await fetchImpl(url, { method: r.method || (body === undefined ? 'GET' : 'POST'), headers, body, signal: AbortSignal.timeout?.(30000) }).catch((e) => refuse(e?.name === 'TimeoutError' ? 'timeout' : 'blocked'))
      const text = await res.text(), got = { status: res.status, body: text }
      try { const j = JSON.parse(text); if (j && typeof j === 'object' && !Array.isArray(j)) for (const k in j) if (!(k in got)) got[k] = j[k] } catch { /* no JSON: its text alone */ }
      return got
    }
    if (job.milestone) {
      const k = p.name
      if (k && !(kept.milestones ||= {})[k]) { kept.milestones[k] = Date.now(); keep(); engine.emit('milestone', k, engine.config?.achievements?.[k]) }
      return {}
    }
    if (job.score) {
      const b = (kept.scores ||= {}), k = p.board || 'main', asc = engine.config?.leaderboards?.[k]?.direction === 'asc'
      if (!(k in b) || (asc ? p.value < b[k] : p.value > b[k])) { b[k] = p.value; keep(); engine.emit('score', k, p.value) }
      return {}
    }
    if (job.stat) { const s = (kept.stats ||= {}); s[p.name] = p.by ? (s[p.name] || 0) + Number(p.by) : p.value ?? p.vs ?? 0; keep(); return {} }
    if (job.check !== undefined) return { checked: fill(job.check, look) }
    if (job.playerState !== undefined) return { state: '', rows: '' }
    if (job.rooms !== undefined) return { rooms: JSON.stringify([{ name: engine.room.name, players: 1 }]), players: 1 }
    if (job.say !== undefined) { engine.chat?.hear({ id: 0, name: engine.config?.name || '', by: null, text: fill(job.say, look), channel: p.channel || '' }); return {} }
    if (job.notify) { engine.emit('notify', { text: p.text, after: p.after || 0, link: p.link }); return {} }
    if (job.forget !== undefined) return {}
    const outside = answer || globalThis.porterJobs
    if (typeof outside === 'function') { const got = await outside(job, look, t); if (got) return got }
    refuse('blocked')
  }

  return {
    kinds: kinds.map(([n, , j]) => [n, Object.keys(j)[0]]),
    kept,
    step() {
      for (const [name, m, job] of kinds) for (const t of T.having(name)) {
        const p = t[name]
        if (!p || typeof p !== 'object' || p.done || busy.has(t.__raw) || t.__remote) continue
        if (t.player && t.player !== engine.me) continue
        busy.add(t.__raw)
        run(t, name, m, job).then((got) => { if (t.__alive && t[name]) { give(t, name, m, got); if ('error' in t[name]) t[name].error = '' } },
          (e) => { if (t.__alive && t[name]) t[name].error = e?.why || 'refused'; if (!e?.why) engine.record(`${name}.js (job)`, e) })
          .then(() => { if (t.__alive && t[name]) t[name].done = true; busy.delete(t.__raw) })
      }
    },
  }
}

// A database of the device's own (SQLite, public domain, by sql.js), kept between plays. schema: the game's
// database.sql, whose statements run in order, each once.
export async function openDatabase({ initSqlJs, wasm, schema = '', load, save }) {
  const SQL = await initSqlJs(wasm ? { locateFile: () => wasm } : {})
  const bytes = await load?.()
  const db = bytes?.length ? new SQL.Database(bytes) : new SQL.Database()
  db.run('CREATE TABLE IF NOT EXISTS porter_ran (n INTEGER PRIMARY KEY, sql TEXT)')
  const ran = new Set(table(db.exec('SELECT sql FROM porter_ran')).map((r) => r.sql))
  const problems = []
  for (const s of statements(schema)) {
    if (ran.has(s)) continue
    try { db.run(s) } catch (e) { problems.push(`${e.message}: ${s.slice(0, 80)}`) }
    db.run('INSERT INTO porter_ran(sql) VALUES (?)', [s])
  }
  let timer = null
  const later = () => { if (!save || timer) return; timer = setTimeout(() => { timer = null; save(db.export()) }, 1000); timer.unref?.() }
  later()
  return {
    problems,
    // a list is one transaction: all of it, or none
    all(list) {
      let rows = [], changes = 0
      db.run('BEGIN')
      try {
        for (const { sql, values } of list) {
          const st = db.prepare(sql)
          try { st.bind(values); const got = []; while (st.step()) got.push(st.getAsObject()); if (got.length || /^\s*(select|with)\b/i.test(sql) || /\breturning\b/i.test(sql)) rows = got } finally { st.free() }
          if (!/^\s*(select)\b/i.test(sql)) changes += db.getRowsModified()
        }
        db.run('COMMIT')
      } catch (e) { db.run('ROLLBACK'); throw Object.assign(e, { why: 'refused' }) }
      if (changes) later()
      return { rows, changes }
    },
  }
}
