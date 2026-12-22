// lib/sound/core, the porter's own: the audio context and where all of it goes out, made when first asked for
import { core, played } from '../sound.js'
const later = (get) => new Proxy({}, { get(_, k) { const o = get(), v = o?.[k]; return typeof v === 'function' ? v.bind(o) : v === undefined && !o ? () => {} : v }, set(_, k, v) { const o = get(); if (o) o[k] = v; return true }, has: (_, k) => k in (get() || {}) })
export const context = core.context || later(() => core.context)
export const output = core.output || later(() => core.output)
export const place = { rt: 0.4, open: 0.5 }
export const groups = new Proxy({}, { get: (_, n) => (typeof n === 'string' ? core.group(n) || { gain: { value: 1 } } : undefined) })
export function hearing() { const h = played[played.length - 1]; return h ? { name: h.name, thing: h.where?.__raw ? h.where : null, level: h.gain, meters: 0, right: 0, behind: 0, how: h, once: !h.loop } : null }
