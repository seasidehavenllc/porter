// What this device keeps and can do for a game: saves, its own files, links, a tap felt in the hand.
globalThis.open_ ||= globalThis.open?.bind(globalThis) // the page's own, before a game's open() stands in its place
// A ported app is alone at its address; one of several on a site keeps apart by the path it is served from.
const HERE = 'porter:' + (location.protocol.startsWith('http') && !/^(localhost|127\.|\[::1\])/.test(location.hostname) ? location.pathname.replace(/index\.html$/, '') : '/') + ':'

export function store(name) {
  const k = HERE + name
  return { get: () => { try { return localStorage.getItem(k) || '' } catch { return '' } }, set: (v) => { v ? localStorage.setItem(k, v) : localStorage.removeItem(k) } }
}
// the player's lasting id on this device
export function playerKey() {
  let key = localStorage.getItem('porter.id')
  if (!key) localStorage.setItem('porter.id', (key = crypto.randomUUID()))
  return key
}
// larger things: IndexedDB
const idb = () => new Promise((ok, no) => { const r = indexedDB.open(HERE + 'files', 1); r.onupgradeneeded = () => r.result.createObjectStore('f'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
const ask = async (mode, fn) => { const db = await idb(); try { return await new Promise((ok, no) => { const q = fn(db.transaction('f', mode).objectStore('f')); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error) }) } finally { db.close() } }
export const blobs = { read: (k) => ask('readonly', (s) => s.get(k)).then((v) => v ?? null), write: (k, v) => ask('readwrite', (s) => (v == null ? s.delete(k) : s.put(v, k))) }
export const storage = { read: (k) => blobs.read('s:' + k), write: (k, v) => blobs.write('s:' + k, v) }

export function openLink(what) {
  const s = String(what || '')
  if (/^https:\/\//.test(s)) { globalThis.open_?.(s, '_blank', 'noopener'); return }
  if (/^spawn:share/.test(s)) navigator.share?.({ title: document.title, url: location.protocol.startsWith('http') ? location.href : undefined }).catch(() => {})
  else console.info('porter: only Spawn has', s.split('/')[0])
}
export function createPage(canvas) {
  const query = Object.fromEntries(new URLSearchParams(new URLSearchParams(location.search).get('linkQuery') || ''))
  return { query, invited: null, ended: false, lowMemory: false, get online() { return navigator.onLine !== false }, moment() {}, open() {}, cross() {}, back() { if (history.length > 1) history.back() }, canvas }
}
export function createFiles() {
  const pick = (accept) => new Promise((ok) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = Array.isArray(accept) ? accept.join(',') : accept || ''
    i.onchange = () => ok(i.files[0] || null); i.oncancel = () => ok(null); i.click()
  })
  const files = {
    bytes: async (p) => { const r = await fetch(String(p)); if (!r.ok) return null; return new Uint8Array(await r.arrayBuffer()) },
    async open(accept) {
      const f = await pick(accept); if (!f) { files.open.why = 'closed'; return null }
      return { name: f.name, size: f.size, slice: (a, b) => f.slice(a, b), bytes: f.size > 248 * 1048576 ? null : new Uint8Array(await f.arrayBuffer()) }
    },
    // a picture, sound or video of the player's own, for as long as this page stands
    async upload(kind) {
      if (kind === 'drop' || kind === 'paste') { files.upload.why = 'blocked'; return null }
      const f = await pick(kind === 'video' ? 'video/*' : kind === 'sound' ? 'audio/*' : kind === 'model' ? '.glb' : 'image/*')
      if (!f) { files.upload.why = 'closed'; return null }
      return URL.createObjectURL(f)
    },
    list: async () => [], source: () => [],
  }
  return files
}
export function createHaptic() {
  const MS = { light: 8, soft: 8, medium: 14, rigid: 12, heavy: 24, success: 20, warning: 28, error: 36, selection: 6 }
  return (what = 'light') => {
    const H = globalThis.Capacitor?.Plugins?.Haptics
    if (H) { typeof what === 'number' ? H.vibrate({ duration: what }) : H.impact({ style: what === 'heavy' ? 'HEAVY' : what === 'medium' ? 'MEDIUM' : 'LIGHT' }); return }
    try { navigator.vibrate?.(typeof what === 'number' ? what : MS[what] || 10) } catch { /* no motor */ }
  }
}
