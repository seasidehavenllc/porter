// The thread apart on which people are made (runtime/web/render/people.js): told what a person is, it answers their corners.
import './people-quiet.js'
import 'virtual:porter-wgsl'
import { art as load } from 'virtual:people'
import { descriptions } from '../runtime/lib/avatar/person.js'
import { cornered, ownArt, makePerson, packing } from '../runtime/web/render/people.js'
import { unreserved } from '../runtime/web/render/wgsl.js'

let ready = null
const begin = async (data) => { descriptions(data); const art = await load(); if (!cornered(art)) throw new Error('the art is not one made here'); return ownArt(art, await import('lib/avatar/person').catch(() => null)) }
onmessage = async ({ data: { id, data, thing, pk, ahead } }) => {
  if (data) { ready = begin(data); ready.then(() => postMessage({ id }), (e) => postMessage({ id, error: String(e?.message || e) })); return }
  // (when the game is built: a person as they are before anything is said of them, for web/people-ahead.js)
  if (ahead) try {
    const art = await ready, own = packing(Object.entries(art.attributes).map(([n, f]) => ({ name: unreserved(n), format: f })))
    postMessage({ id, pk: own, made: makePerson(art, thing, { pk: own, isStd: false }) }); return
  } catch (e) { postMessage({ id, error: String(e?.message || e) }); return }
  try {
    const made = makePerson(await ready, thing, pk ? { pk, isStd: false } : { isStd: true })
    postMessage({ id, made }, [made.fine, ...(made.coarse || [])].filter(Boolean).flatMap((a) => [a.verts.buffer, a.index.buffer]))
  } catch (e) { postMessage({ id, error: String(e?.message || e) }) }
}
