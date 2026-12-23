// People made on a thread apart, for the renderer: (what is known of them, how their corners are laid) => their making.
// Nothing waits for the thread to come up: what is asked of it before then is answered once it has. A thread that
// stops is started again, and one person who can't be made there is that person's trouble alone.
// `say.state` tells how it stands. null only where there are no threads at all.
import file from './people-worker.js?worker&url'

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
    starts++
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
      if (id === 0) { if (error) return stopped(error); up = true; say.state = starts > 1 ? 'apart, start ' + starts : 'apart'; return }
      const w = waiting.get(id)
      if (!w) return
      waiting.delete(id)
      if (error) w[1](new Error(error)); else w[0](made)
    }
    mine.onerror = (e) => { e.preventDefault?.(); stopped(e.message || 'the thread stopped') }
    setTimeout(() => { if (!up) stopped('the thread did not come up') }, 60000)
    mine.postMessage({ id: 0, data })
    for (const [id, w] of waiting) { w[3]++; mine.postMessage({ id, ...w[2] }) }
  }
  const say = (thing, pk) => new Promise((yes, no) => {
    if (!worker) return no(Object.assign(new Error(say.state), { gone: true }))
    const id = ++ids, m = { thing, pk }
    waiting.set(id, [yes, no, m, 1]); worker.postMessage({ id, ...m })
  })
  say.state = 'coming'
  if (typeof Worker !== 'function') return null
  start()
  return worker ? say : null
}
