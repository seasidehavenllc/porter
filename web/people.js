// People made on a thread apart, for the renderer: (what is known of them, how their corners are laid) => their making.
// Nothing waits for the thread to come up: what is asked of it before then is answered once it has. A thread that
// stops is started again, and one person who can't be made there is that person's trouble alone.
// `say.state` tells how it stands. null only where there are no threads at all.
import file from './people-worker.js?worker&url'

// The people made while the game was built (web/people-ahead.js), each a file beside it: null where there are none.
// index: what there is, undefined while it is being read. ask(person): their packed corners.
export function peopleMade() {
  const at = new URL('./people-made/', document.baseURI), o = { index: undefined, ask: null }
  if (typeof DecompressionStream !== 'function') return null
  const read = async (f) => { const r = await fetch(new URL(f, at)); if (!r.ok) throw new Error('no ' + f); return r }
  read('index.json').then((r) => r.json()).then((i) => { o.index = i?.people && i.pk ? i : null }).catch(() => { o.index = null })
  o.ask = async (person) => new Uint8Array(await new Response((await read(o.index.people[person][0])).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
  return o
}

export function peopleApart(data) {
  let worker = null, ids = 0, starts = 0
  const waiting = new Map() // id -> [yes, no, what was asked, how often it was sent]
  const quit = (why) => {
    say.state = 'none: ' + why
    console.warn('porter: no thread apart for people: ' + why)
    worker?.terminate(); worker = null
    for (const [, no] of waiting.values()) no(Object.assign(new Error(why), { gone: true }))
    waiting.clear()
  }
  const start = () => {
    starts++; say.up = false
    // (where a web view will not start a thread from the app's own files, a line written here that loads them may)
    const at = new URL(file, location.href).href, from = starts % 2 ? at : URL.createObjectURL(new Blob([`import ${JSON.stringify(at)}`], { type: 'text/javascript' }))
    try { worker = new Worker(from, { type: 'module' }) } catch (e) { return starts < 4 ? start() : quit(e?.message || String(e)) }
    const mine = worker
    let up = false
    const stopped = (why) => {
      if (mine !== worker) return
      mine.terminate()
      if (starts >= 4) return quit(why)
      say.state = 'again: ' + why
      // (whoever it stopped on twice is not sent a third time)
      for (const [id, w] of waiting) if (w[3] >= 2) { waiting.delete(id); w[1](new Error(why)) }
      start()
    }
    mine.onmessage = ({ data: { id, made, error } }) => {
      if (mine !== worker) return
      if (id === 0) { if (error) return stopped(error); up = true; say.up = true; say.state = starts > 1 ? 'apart, start ' + starts : 'apart'; return }
      const w = waiting.get(id)
      if (!w) return
      waiting.delete(id)
      if (error) w[1](new Error(error)); else w[0](made)
    }
    // (an error said by a file as it is read is no end of the thread: what it says goes in the readout. One with
    // nothing to say is: the thread's own file did not load)
    mine.onerror = (e) => { e.preventDefault?.(); if (e.message) { say.said = String(e.message).slice(0, 80); console.warn('porter: the thread apart says: ' + e.message) } else if (!up) stopped('its file did not load') }
    setTimeout(() => { if (!up) stopped('the thread did not come up') }, 20000)
    mine.postMessage({ id: 0, data })
    for (const [id, w] of waiting) { w[3]++; mine.postMessage({ id, ...w[2] }) }
  }
  const say = (thing, pk) => new Promise((yes, no) => {
    if (!worker) return no(Object.assign(new Error(say.state), { gone: true }))
    const id = ++ids, m = { thing, pk }
    waiting.set(id, [yes, no, m, 1]); worker.postMessage({ id, ...m })
  })
  say.state = 'coming'; say.up = false; say.since = performance.now(); say.said = ''
  if (typeof Worker !== 'function') return null
  start()
  return worker ? say : null
}
