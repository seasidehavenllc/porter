// Boxes: things with style or text, laid out and drawn as CSS does (spawn ref, "boxes").
// Each becomes a page element over the game's canvas; `press` and `scroll` report back.
import { world, having } from '../things.js'

// a sign like \u25b6 is a letter, not a picture, unless the game asks for the picture (a phone draws the picture of its own accord)
export const plainly = (v) => String(v).replace(/(?![0-9#*\u00a9\u00ae])\p{Emoji}(?!\p{Emoji_Modifier}|[\ufe0e\ufe0f\u200d\u20e3])/gu, (c) => (/\p{Emoji_Presentation}/u.test(c) ? c : c + '\ufe0e'))
// the thing whose press a finger on this element is: the box itself, or the nearest around it that has one
// (a finger lands on a button's words, which are a box of their own)
export function pressAt(el) {
  for (let e = el?.closest?.('[class^="pb"]'); e; e = e.parentElement?.closest('[class^="pb"]')) if (e.__thing?.press !== undefined) return e.__thing
  return null
}

// does a box draw anything of its own, for a finger to land on? (its own words, a ground, a picture, an edge)
function drawn(el) {
  for (const n of el.childNodes) if (n.nodeType === 3 && n.data.trim()) return true
  const s = getComputedStyle(el), see = (c) => c && c !== 'transparent' && !/^rgba\(.*, 0\)$/.test(c)
  if (s.visibility === 'hidden' || +s.opacity === 0) return false
  return see(s.backgroundColor) || s.backgroundImage !== 'none' || (s.backdropFilter || s.webkitBackdropFilter || 'none') !== 'none' || (parseFloat(s.borderTopWidth) > 0 && see(s.borderTopColor)) || /^(IMG|VIDEO|CANVAS|INPUT)$/.test(el.tagName)
}
// the press a finger at a place is for: an empty box over a button (a frame that only lays its own children out) lets it by
export function pressUnder(el, x, y) {
  const t = pressAt(el)
  if (t || !el?.closest?.('[class^="pb"]') || !(x >= 0) || !(y >= 0)) return t
  for (const e of document.elementsFromPoint(x, y)) {
    if (!e.closest('[class^="pb"]')) return null
    const u = pressAt(e)
    if (u) return u
    if (drawn(e)) return null
  }
  return null
}

export function createBoxes(root) {
  const els = new Map() // thing -> { el, styleEl, css, text, cls }
  const sheet = document.createElement('style')
  document.head.appendChild(sheet)
  const events = [] // [thing, 'down'|'up']
  // A button whose lift went astray (it hid, or the system took the touch) lets go when nothing
  // can be holding it: the first finger lands elsewhere, or the app is sent away.
  const letGo = () => { for (const t of having('press')) if (t.press.held) events.push([t, 'up']) }
  addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' && e.isPrimary && !('ontouchstart' in window)) letGo() }, true)
  addEventListener('blur', letGo)
  // By touch where there are touch events: a button is held exactly while the finger that pressed it is
  // on the glass, by the event's own list of fingers, which mends a lift the system lost.
  const TOUCH = typeof TouchEvent !== 'undefined' && 'ontouchstart' in window
  const holding = new Map() // touch identifier -> thing
  if (TOUCH) {
    const mend = (e) => {
      const live = new Set([...e.touches].map((t) => t.identifier))
      for (const [id, t] of holding) if (!live.has(id)) { holding.delete(id); events.push([t, 'up']) }
    }
    addEventListener('touchstart', (e) => {
      mend(e)
      for (const c of e.changedTouches) {
        const t = pressUnder(c.target, c.clientX, c.clientY)
        if (t) { holding.set(c.identifier, t); events.push([t, 'down']); hear(c.target) }
      }
    }, { capture: true, passive: true })
    // a touch's events go to where it landed; a button the game remade meanwhile is out of the page,
    // so its lift is heard there too
    const heard = new WeakSet()
    const hear = (el) => { if (heard.has(el)) return; heard.add(el); el.addEventListener('touchend', mend, { passive: true }); el.addEventListener('touchcancel', mend, { passive: true }) }
    addEventListener('touchend', mend, { capture: true, passive: true })
    addEventListener('touchcancel', mend, { capture: true, passive: true })
  }
  // a mouse's button on an empty box over a button is that button's
  let through = null
  addEventListener('pointerdown', (e) => { if ((TOUCH && e.pointerType === 'touch') || pressAt(e.target)) return; const t = pressUnder(e.target, e.clientX, e.clientY); if (t) { through = t; events.push([t, 'down']) } }, true)
  for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => { if (through) { events.push([through, 'up']); through = null } }, true)
  document.addEventListener('visibilitychange', () => { if (document.hidden) letGo() })

  function make(t) {
    const el = document.createElement('div')
    const styleEl = document.createElement('style')
    document.head.appendChild(styleEl)
    const id = 'pb' + t.__id
    el.className = id
    el.__thing = t
    const byTouch = (e) => TOUCH && e.pointerType === 'touch'
    el.addEventListener('pointerdown', (e) => { if (t.press !== undefined) { e.stopPropagation(); if (byTouch(e)) return; events.push([t, 'down']); el.setPointerCapture?.(e.pointerId) } })
    el.addEventListener('pointerup', (e) => { if (t.press !== undefined) { e.stopPropagation(); if (!byTouch(e)) events.push([t, 'up']) } })
    el.addEventListener('pointercancel', (e) => { if (t.press !== undefined && !byTouch(e)) events.push([t, 'up']) })
    el.addEventListener('scroll', () => { if (t.scroll) { t.scroll.x = el.scrollLeft; t.scroll.y = el.scrollTop; t.scroll.end = el.scrollHeight - el.clientHeight } })
    const rec = { el, styleEl, id, css: null, text: null, cls: null, at: null }
    els.set(t, rec)
    return rec
  }

  // A style is declarations with nested rules (&:hover, .a > .b, @media) the browser nests itself;
  // @keyframes can't nest, so they move to the top.
  // fonts named by file: "cdn/....ttf" or a file of the game, loaded once for every box
  const fonts = new Set()
  function loadFonts(style) {
    for (const m of style.matchAll(/font(?:-family)?\s*:[^;{}]*?["']([^"']+\.(?:ttf|otf|woff2?))["']/g)) {
      const f = m[1]
      if (fonts.has(f)) continue
      fonts.add(f)
      const el = document.createElement('style')
      el.textContent = `@font-face{font-family:${JSON.stringify(f)};src:url(${JSON.stringify(f)});font-display:block}`
      document.head.appendChild(el)
    }
  }
  function compile(id, style) {
    loadFonts(style)
    const keyframes = []
    let body = ''
    let i = 0
    while (i < style.length) {
      const k = style.indexOf('@keyframes', i)
      if (k < 0) { body += style.slice(i); break }
      body += style.slice(i, k)
      let depth = 0, j = style.indexOf('{', k)
      for (; j < style.length; j++) { if (style[j] === '{') depth++; else if (style[j] === '}' && --depth === 0) break }
      keyframes.push(style.slice(k, j + 1))
      i = j + 1
    }
    return `${keyframes.join('\n')}\n.${id}{box-sizing:border-box;color:white;${body}}`
  }

  function isBox(t) {
    if (t.style === undefined && t.text === undefined) return false
    const a = t.at
    if (a && a.space !== 0) return false // stands in a place: the renderer draws it
    if (t.style === undefined && !a) return false // text alone beside a property is data
    return true
  }

  let pass = 0 // (a box is looked at once a picture, though the boxes round it each ask)
  function sync(t, rec) {
    if (rec.pass === pass) return
    rec.pass = pass
    const style = String(t.style ?? '')
    if (style !== rec.css) { rec.css = style; rec.styleEl.textContent = compile(rec.id, style) }
    const cls = t.class ? `${rec.id} ${t.class}` : rec.id
    if (cls !== rec.cls) { rec.cls = cls; rec.el.className = cls }
    const kids = Array.isArray(t.children) ? t.children : []
    const text = t.text == null ? '' : plainly(t.text)
    if (text !== rec.text || kids.length) {
      rec.text = text
      // Text first, then the children (things or plain box descriptions).
      const nodes = text ? [document.createTextNode(text)] : []
      for (const c of kids) {
        if (c && c.__raw) { const r = els.get(c) || make(c); sync(c, r); nodes.push(r.el); r.child = true }
        else if (c && typeof c === 'object') nodes.push(plainBox(c))
      }
      if (nodes.length !== rec.el.childNodes.length || nodes.some((n, i) => n !== rec.el.childNodes[i] && !(n.nodeType === 3 && rec.el.childNodes[i]?.nodeType === 3 && rec.el.childNodes[i].data === n.data))) rec.el.replaceChildren(...nodes)
    }
    const a = t.at
    const at = a ? `${a.x},${a.y}` : ''
    if (at !== rec.at) { rec.at = at; if (a) { rec.el.style.position = 'absolute'; rec.el.style.left = a.x + 'px'; rec.el.style.top = a.y + 'px' } }
  }

  function plainBox(d) {
    const el = document.createElement('div')
    if (d.style) el.setAttribute('style', String(d.style).replace(/&[^{]*\{[^}]*\}/g, ''))
    if (d.class) el.className = d.class
    if (d.text != null) el.textContent = plainly(d.text)
    for (const c of d.children || []) el.appendChild(plainBox(c))
    return el
  }

  return {
    // Before a step: presses since the last one.
    beforeStep() {
      for (const t of having('press')) { t.press.pressed = false; t.press.released = false }
      for (const [t, kind] of events.splice(0)) {
        if (!t.__alive || t.press === undefined) continue
        if (kind === 'down') { t.press.pressed = true; t.press.held = true } else { t.press.released = true; t.press.held = false }
      }
    },
    // Each frame: elements for boxes, in the order they were made.
    draw() {
      const live = new Set()
      pass++
      for (const name of ['style', 'text']) for (const t of having(name)) if (!live.has(t) && isBox(t)) live.add(t)
      // (a child with no style of its own is no box by itself: it goes when no box holds it any more)
      for (const [t, rec] of els) if (!t.__alive || (!live.has(t) && rec.pass !== pass - 1)) { rec.el.remove(); rec.styleEl.remove(); els.delete(t) }
      const order = [...live].sort((a, b) => a.__id - b.__id)
      for (const t of order) {
        const rec = els.get(t) || make(t)
        rec.child = false
      }
      for (const t of order) sync(t, els.get(t))
      for (const [t, rec] of els) if (rec.pass !== pass) { rec.el.remove(); rec.styleEl.remove(); els.delete(t) }
      for (const t of order) { const rec = els.get(t); if (!rec.child && rec.el.parentNode !== root) root.appendChild(rec.el) }
    },
    count: () => els.size,
  }
}
