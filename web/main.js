// The porter's browser runtime: a Spawn game's files, unchanged, on the porter's engine.
import { modules, worldYml, ymls, gameName, library, data, config, keepWorld, libTools, database, models, imported, emits, pointed, peopleHere } from 'virtual:game'
import YAML from 'yaml'
import { createSaver } from '../runtime/save.js'
import { openDatabase } from '../runtime/jobs.js'
import { store, storage, blobs, playerKey, createPage, createFiles, openLink, createHaptic } from '../runtime/web/device.js'
import { createEngine } from '../runtime/engine.js'
import { createInputState, stickUse } from '../runtime/input.js'
import { createBoxes } from '../runtime/web/boxes.js'
import { attachInput, turnedPicture, menuUp, begun } from '../runtime/web/platform.js'
import { raycast } from '../runtime/physics.js'
import { having, spawn, time } from '../runtime/things.js'
import { createRenderer } from '../runtime/web/render/renderer.js'
import { peopleApart, peopleMade } from './people.js'
import { connectRoom } from '../runtime/net.js'
import { bonesOf } from '../runtime/web/render/bones.js'
import { poseOf, clipsOf } from '../runtime/lib/motion.js'
import { rigOf, BI } from '../runtime/lib/avatar/person.js'

document.title = gameName
const canvasEl = document.getElementById('view')
// (a phone or tablet is one of touch before it is first touched: a game lays itself out by this)
const touched = (navigator.maxTouchPoints || 0) > 0 && !!globalThis.matchMedia?.('(hover: none) and (pointer: coarse)').matches
const pointer = { x: 0, y: 0, dx: 0, dy: 0, down: false, buttons: 0, touch: touched, wheel: 0 }
const pointers = [pointer] // every finger on the glass, or the mouse
const canvas = { width: innerWidth, height: innerHeight, safeArea: [0, 0, innerWidth, innerHeight] }
const input = createInputState()
const boxes = createBoxes(document.getElementById('boxes'))
const status = document.getElementById('status')
// No loading screen: the game runs and shows its menu at once, and its world is drawn behind as it comes. (whole: all
// that stands there is made, and the drawing may take its time over the rest)
let whole = 0, renderer = null
const engine = createEngine({
  input, pointer, pointers, canvas,
  beforeStep: () => boxes.beforeStep(),
  afterStep: () => platform.afterStep(),
  onError: (key) => console.warn('porter:', key),
  config, storage, files: createFiles(), page: createPage(canvasEl), open: openLink, haptic: createHaptic(),
  me: { name: localStorage.getItem('porter.name') || 'PLAYER', id: 1, key: playerKey() },
  jobs: { store: store('jobs'), database: database && (async () => { const d = await database(); const db = await openDatabase({ ...d, load: () => blobs.read('database'), save: (b) => blobs.write('database', b) }); for (const p of db.problems) console.warn('porter: database.sql:', p); return db }) },
  restart: () => location.reload(), rejoin: () => location.reload(),
  // room.join: reload the game in the other room ('main' is the public one)
  roomName: new URLSearchParams(location.search).get('room') || 'main',
  joinRoom: (name) => {
    const u = new URL(location.href)
    if (name === 'main' || name === 'dev') u.searchParams.delete('room'); else u.searchParams.set('room', name)
    location.replace(u)
  },
})
const platform = attachInput(input, canvasEl, pointer, canvas, pointers)

// a folder's own yml: [folder, its tools]
const parts = ymls.filter(([f]) => f.includes('/')).map(([f, t]) => { try { return [f.slice(0, f.lastIndexOf('/')), (typeof t === 'string' ? YAML.parse(t) : t)?.tools] } catch { return [f, null] } }).filter(([, t]) => Array.isArray(t))
if (models.length) await (await import('../runtime/models.js')).loadModels(models, (e) => console.warn('porter: model ' + e))
;(window.__porter ||= {}).stage = 'the game\'s files'
await engine.load(modules, worldYml, { library: libTools, parts })
for (const [file, text] of ymls) engine.blocksFrom(file, text)
// what this player kept from the last time: read before the first step, written every few seconds and as they leave
engine.saver = createSaver(engine, { store: store('save'), keepWorld })
if (!new URLSearchParams(location.search).has('fresh')) engine.saver.restore(store('save').get())
const keep = () => engine.saver?.save()
addEventListener('pagehide', keep); addEventListener('beforeunload', keep)
document.addEventListener('visibilitychange', () => { if (document.hidden) keep() })
engine.settled('server', true)

// Multiplayer: ?room=<name> joins a room (on ?server=, the build's PORTER_ROOMS, or this page's
// own host at /rooms when it is served from one). A build made with PORTER_ROOMS joins 'public'
// unless ?solo. Without a server (the store apps when no PORTER_ROOMS) the room is local: the game
// still sees its name, so a custom match plays solo with bots.
const q = new URLSearchParams(location.search)
const baked = typeof __PORTER_ROOMS__ === 'string' ? __PORTER_ROOMS__ : ''
const native = !!globalThis.Capacitor?.isNativePlatform?.() || location.protocol === 'file:'
const roomName = q.has('solo') ? null : q.get('room') || (baked ? 'public' : null)
const server = q.get('server') || baked || (native ? '' : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/rooms`)
if (roomName && server) {
  let key = localStorage.getItem('porter.id')
  if (!key) localStorage.setItem('porter.id', (key = crypto.randomUUID()))
  engine.me.name = q.get('name') || localStorage.getItem('porter.name') || engine.me.name
  let hide = 0
  engine.net = connectRoom(engine, { url: server, room: roomName, id: key, onStatus: (s) => { status.textContent = s; clearTimeout(hide); hide = setTimeout(() => (status.textContent = ''), 4000) } })
}
// When the 3D view cannot start or breaks, say why on screen: on a phone there is no console to read.
const shown = new Set()
function renderProblem(m) {
  console.warn('porter render:', m)
  if (shown.size >= 4 || shown.has(m)) return
  shown.add(m)
  let el = document.getElementById('render-problem')
  if (!el) {
    el = document.createElement('div'); el.id = 'render-problem'
    el.style.cssText = 'position:fixed;left:8px;right:8px;top:40%;z-index:9;color:#ffb4a8;background:#0b0f14cc;font:12px/1.4 monospace;padding:8px;white-space:pre-wrap;pointer-events:none'
    document.body.append(el)
  }
  el.textContent += (el.textContent ? '\n' : `3D view problem (secure ${globalThis.isSecureContext}, gpu ${!!navigator.gpu}, ${location.protocol}):\n`) + m
}
async function picture() {
const libs = (await Promise.all((library || []).map(([n, load]) => load().then((m) => [n, m], () => null)))).filter(Boolean)
window.__porter.stage = 'the picture'
const apart = peopleHere ? peopleApart(data) : null, ahead = peopleHere ? peopleMade() : null
try { renderer = await createRenderer(canvasEl, { apart, ahead, mods: new Map([...[...(engine.libProps || [])].filter(([, m]) => m.shader), ...engine.mods]), libs, data, imported, emits, onError: renderProblem }); renderer.hurry = true; engine.settled('gpu') } catch (e) { renderProblem('could not start: ' + e.message) }
}

// Fixed 60 steps a second; boxes and input every frame.
const DT = 1 / 60
let last = performance.now(), acc = 0
// What the pointer is on, from the picture last drawn: its ray, and where that first meets something. A thing that
// is no solid (passable, or on the glass itself) is met by its box.
const onBox = (t, o, d) => { let near = 0, far = 1e9; const a = t.at, s = t.size || [1, 1, 1], r = t.rotation || [0, 0, 0]
  let p = [o[0] - a[1], o[1] - a[2], o[2] - a[3]], q = d
  const back = (v) => { let [x, y, z] = v, c = Math.cos(r[1]), n = Math.sin(r[1]); [x, z] = [x * c - z * n, x * n + z * c]; c = Math.cos(r[0]); n = Math.sin(r[0]); [y, z] = [y * c + z * n, -y * n + z * c]; c = Math.cos(r[2]); n = Math.sin(r[2]); return [x * c + y * n, -x * n + y * c, z] }
  p = back(p); q = back(q)
  for (let i = 0; i < 3; i++) { const h = Math.abs(s[i]) / 2; if (Math.abs(q[i]) < 1e-9) { if (Math.abs(p[i]) > h) return -1; continue } const u = (-h - p[i]) / q[i], v = (h - p[i]) / q[i]; near = Math.max(near, Math.min(u, v)); far = Math.min(far, Math.max(u, v)) }
  return near <= far ? near : -1 }
const named = (v, k) => Object.assign(v, Object.fromEntries(k.map((n, i) => [n, v[i]]))), PLACE = ['space', 'x', 'y', 'z'], WAY = ['x', 'y', 'z']
let drawnProps = null, pointedAt = '', pointedAgo = 0
function pointAt() {
  if (!pointed) return
  const ray = renderer?.rayAt(document.pointerLockElement ? innerWidth / 2 : pointer.x, document.pointerLockElement ? innerHeight / 2 : pointer.y)
  if (!ray) return
  drawnProps ||= [...engine.mods].filter(([, m]) => 'schema' in m && ('mesh' in m || 'vertexCount' in m || 'model' in m) && m.pointerEvents !== 'none').map(([n]) => n)
  const { space, origin, direction } = ray, own = mainCamera?.thing
  // (on a phone, with no finger come down or moved since: what is under it is looked for now and then, its ray always)
  const here = pointer.x + ',' + pointer.y
  if (pointer.touch && here === pointedAt && ++pointedAgo < 8) { pointer.origin = named([space, ...origin], PLACE); pointer.direction = named([...direction], WAY); return }
  pointedAt = here; pointedAgo = 0
  let hit = null
  try { hit = raycast([space, ...origin], direction, 2000, (t) => t === own || renderer.unpointed(t) || (me && t.player === me)) } catch {}
  let far = hit ? hit.distance : 2000, thing = hit?.thing || null, glass = null, top = -Infinity
  for (const name of drawnProps) for (const t of having(name)) {
    const a = t.at
    if (!a || typeof a[0] === 'object' || t === own) continue
    if (a[0] === 0) { const s = t.size || [1, 1, 1]; if (Math.abs(pointer.x - a[1]) <= s[0] / 2 && Math.abs(pointer.y - a[2]) <= s[1] / 2 && a[3] >= top) { glass = t; top = a[3] } continue }
    if (a[0] !== space || (t.passable !== true && ray.direction && thing === t)) continue
    if (me && t.player === me) continue
    const d = onBox(t, origin, direction)
    if (d >= 0 && d < far && (t.passable === true || !hit)) { far = d; thing = t }
  }
  pointer.origin = named([space, ...origin], PLACE); pointer.direction = named([...direction], WAY)
  pointer.thing = glass || thing
  pointer.at = glass ? [0, pointer.x, pointer.y, 0] : far < 2000 ? [space, origin[0] + direction[0] * far, origin[1] + direction[1] * far, origin[2] + direction[2] * far] : null
  if (pointer.at) named(pointer.at, PLACE)
  pointer.instanceIndex = 0
}
let upAt = 0, pictures = 0
// (the world comes up as one, behind the menu, once what is near stands: not piece by piece. Never long: a slow one is shown as it is)
// A menu's place as it last looked, shown at the next start until the world itself is up (index.html puts it there).
let kept = false
function keepLast() {
  kept = true
  try {
    // (a picture the game itself turns on an upright glass is kept as it is seen: wide)
    const turned = turnedPicture(), W = canvasEl.width, H = canvasEl.height, w = turned ? H : W, h = turned ? W : H, k = Math.min(1, 720 / Math.max(w, h))
    const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k)
    const g = c.getContext('2d')
    if (turned) { g.translate(0, c.height); g.rotate(-Math.PI / 2) }
    g.drawImage(canvasEl, 0, 0, turned ? c.height : c.width, turned ? c.width : c.height)
    const how = w > h ? 'wide' : 'tall'
// (at once: what is left for when the page is idle may never come while a place is still being made)
    localStorage.setItem('porter.last', how + '|' + c.toDataURL('image/jpeg', 0.75))
  } catch {}
}
let worldUp = 0
const halts = []; let doing = ''
canvasEl.style.opacity = 0; canvasEl.style.transition = 'opacity .4s'
// Where a picture's time goes, written on the glass: three fingers held a second show it and put it away
let gauge = null, lapAt = 0, laps = {}, gaugeN = 0, gaugeAt = 0, card = 0
function lap(what) { if (!gauge) return; const t = performance.now(); if (what) laps[what] = (laps[what] || 0) + t - lapAt; lapAt = t }
let worstGap = 0 // the longest wait between two pictures since the last telling
function told() {
  if (!gauge) return
  const now = performance.now(), s = renderer?.stats || {}
  if (++gaugeN % 15 === 0 && renderer) renderer.device.queue.onSubmittedWorkDone().then(() => { card += (performance.now() - now - card) * 0.3 })
  if (now - gaugeAt < 1000) return
  gauge.textContent = `${(gaugeN * 1000 / (now - gaugeAt)).toFixed(0)} a second  ${Object.entries(laps).map(([k, v]) => k + ' ' + (v / gaugeN).toFixed(1)).join('  ')}  card ${card.toFixed(0)}\n${canvasEl.width}x${canvasEl.height}  detail ${s.detail}  longest ${worstGap.toFixed(0)}  ${renderer?.people || ''}${renderer?.made ? '' : '  still making'}\nup ${(upAt / 1000).toFixed(1)} world ${(worldUp / 1000).toFixed(1)} all ${(whole / 1000).toFixed(1)}  halts ${halts.slice(-5).join(', ') || 'none'}\ndraws ${s.draws}  tris ${Math.round((s.triangles || 0) / 1000)}k\n${(s.costs || []).slice(0, 7).map(([n, [t, d, c]]) => `${n} ${Math.round(t / 1000)}k/${c}`).join('  ')}`
  gaugeAt = now; gaugeN = 0; laps = {}; worstGap = 0
}
let threeAt = 0
const three = (e) => { clearTimeout(threeAt); if (e.touches.length >= 3) threeAt = setTimeout(() => {
  if (gauge) { gauge.remove(); gauge = null } else { gauge = document.createElement('pre'); gauge.id = 'gauge'; gauge.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%) rotate(' + (innerHeight > innerWidth ? 90 : 0) + 'deg);margin:0;z-index:9;pointer-events:none;font:11px/1.35 ui-monospace,monospace;color:#fff;background:#000b;padding:6px 8px;white-space:pre'; document.body.append(gauge); gaugeAt = performance.now(); gaugeN = 0; laps = {} }
  if (renderer) renderer.costly = !!gauge
}, 1000) }
for (const k of ['touchstart', 'touchend', 'touchcancel']) addEventListener(k, three, { capture: true, passive: true })
function frame(now) {
  requestAnimationFrame(frame)
  const frameDt = Math.min(Math.max((now - last) / 1000, 0), 0.1) // the real time this picture covers
  if (gauge) worstGap = Math.max(worstGap, now - last)
  if (now - last > 300 && halts.length < 40) halts.push(`${(now / 1000).toFixed(1)}s ${Math.round(now - last)}${doing ? ' ' + doing : renderer?.shading ? ' shadows' : ''}`)
  doing = ''
  acc = Math.min(acc + (now - last) / 1000, 0.25)
  last = now
  platform.poll()
  // Lock the mouse while the game is aiming with it.
  let aim = false
  for (const [name, def] of engine.mods) if (def.schema && typeof def.schema === 'object' && Object.values(def.schema).includes('aim')) for (const t of having(name)) for (const [f, type] of Object.entries(def.schema)) if (type === 'aim' && t[name][f]?.locked) aim = true
  input.wantLock = aim
  pointAt()
  if (!aim && document.pointerLockElement) document.exitPointerLock()
  lap(null)
  while (acc >= DT) { engine.step(DT); engine.net?.tick(DT); acc -= DT }
  lap('game')
  engine.frame(now / 1000, frameDt) // games move the camera (and some, their player) by the picture's own time
  lap('frame')
  if (renderer && pointer.touch) renderer.idle = menuUp()
  try { renderer?.frame(engine.me) } catch (e) { renderProblem('stopped: ' + e.message); renderer = null }
  lap('draw')
  // (once, soon after the world is up: whoever is quick to play has it kept too)
  if (worldUp && !kept && pointer.touch && (whole || now - worldUp > 1500) && menuUp()) { doing = 'keeping the menu'; keepLast() }
  boxes.draw()
  lap('boxes')
  if (!worldUp && renderer && (whole || (upAt && now - upAt > (menuUp() && document.getElementById('last')?.style.backgroundImage.startsWith('url') ? 6000 : 2500)))) { worldUp = now; if (pointer.touch) renderer.calm = true; canvasEl.style.opacity = 1; setTimeout(() => document.getElementById('last')?.remove(), 700) }
  if (!whole && renderer) { const up = now - (upAt ||= now); if (++pictures > 2 && (up > 12000 || (renderer.stats.ready && renderer.made))) { whole = now; renderer.hurry = false } }
  stickRing()
  platform.endFrame()
  told()
}
// The stick's ring on a phone's glass, for a game with input/control: the game says where it rests
// (x, y, radius: parts of the glass's short edge, y up from the bottom; x below 0 hides it), the
// porter keeps where the walking thumb landed and where it is now, and draws a ring and a knob.
const ringEl = document.createElement('div'), knobEl = document.createElement('div')
ringEl.style.cssText = 'position:fixed;display:none;pointer-events:none;z-index:1;border-radius:50%;box-sizing:border-box;border:3px solid rgba(214,251,68,.85);background:rgba(4,12,22,.35);box-shadow:0 0 0 2px rgba(2,8,16,.8)'
knobEl.style.cssText = 'position:absolute;left:50%;top:50%;width:45%;height:45%;border-radius:50%;background:rgba(171,240,14,.7);box-shadow:0 0 0 2px rgba(2,8,16,.85);transform:translate(-50%,-50%)'
ringEl.append(knobEl); document.body.append(ringEl)
// A game that walks by a stick field but sets no ring of its own (the engine on Spawn draws one for it) gets
// one where the walking thumb lands on the left half, while it is down (so no menu wears it)
const ownStick = [...engine.mods.values()].some((m) => m && typeof m.schema === 'object' && Object.values(m.schema).includes('stick'))
const RESTING = { x: 0.24, y: 0.27, radius: 0.13, alpha: 0.6 }
let ringLaid = ''
function stickRing() {
  if (!pointer.touch) return
  let k
  if (engine.mods.has('input/control')) {
    let t = having('input/control').next().value
    if (!t) t = spawn({ 'input/control': { x: -1 } })
    k = t['input/control']
  } else if (ownStick) k = RESTING
  else return
  const st = input.stick
  input.ring = k.x >= 0 && k.radius > 0 ? { x: k.x, y: k.y, r: k.radius } : null
  k.dx = st?.dx || 0; k.dy = st?.dy || 0; k.tx = st?.tx || 0; k.ty = st?.ty || 0; k.by = st ? 1 : 0
  // the default ring rests on the glass while the game is reading its stick (play, not its menus)
  const resting = k === RESTING && !st
  if (!input.ring || (!st && !begun()) || (k === RESTING && menuUp()) || (resting && (stickUse.read < 0 || stickUse.read < stickUse.step - 1))) { ringEl.style.display = 'none'; return }
  const s = Math.min(canvas.width, canvas.height), r = k.radius * s
  let cx = (k.x + k.dx) * s, cy = canvas.height - (k.y + k.dy) * s
  // a game that turns its picture a quarter on an upright phone has its bottom left at the glass's top left
  if (resting && turnedPicture()) { cx = k.y * s; cy = k.x * s }
  let kx = k.tx * s, ky = -k.ty * s; const n = Math.hypot(kx, ky); if (n > r) { kx *= r / n; ky *= r / n }
  const laid = [cx, cy, r, kx, ky, k.alpha].join()
  if (ringEl.style.display === 'block' && laid === ringLaid) return
  ringLaid = laid
  Object.assign(ringEl.style, { display: 'block', left: cx - r + 'px', top: cy - r + 'px', width: 2 * r + 'px', height: 2 * r + 'px', opacity: String(Math.max(0.3, k.alpha || 0)) })
  knobEl.style.transform = `translate(calc(-50% + ${kx}px), calc(-50% + ${ky}px))`
}
requestAnimationFrame(frame)
picture()
window.__porter = { ...(window.__porter || {}), engine, boxes, having, bonesOf, rigOf, BI, time, spawn, poseOf, clipsOf, get renderer() { return renderer } }
