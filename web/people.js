// People made on a thread apart, for the renderer: (what is known of them, how their corners are laid) => their making.
// null where the thread does not come up (an old web view): the renderer then makes them itself.
export async function peopleApart(data) {
  let worker
  const waiting = new Map()
  let ids = 0
  const ask = (m) => new Promise((yes, no) => { const id = ++ids; waiting.set(id, [yes, no]); worker.postMessage({ id, ...m }) })
  const fail = (e) => { for (const [, no] of waiting.values()) no(e); waiting.clear() }
  try {
    worker = new Worker(new URL('./people-worker.js', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data: { id, made, error } }) => { const w = waiting.get(id); waiting.delete(id); if (w) error ? w[1](new Error(error)) : w[0](made) }
    worker.onerror = (e) => { e.preventDefault?.(); fail(new Error(e.message || 'the thread stopped')) }
    await Promise.race([ask({ data }), new Promise((_, no) => setTimeout(() => no(new Error('the thread is slow to come up')), 15000))])
    return (thing, pk) => ask({ thing, pk })
  } catch (e) { console.warn('porter: no thread apart for people: ' + (e?.message || e)); worker?.terminate(); return null }
}
