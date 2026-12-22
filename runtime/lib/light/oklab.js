// lib/light/oklab, the porter's own: a color as the game says it, [lightness, chroma, hue in degrees], as light
import { oklch } from '../../web/render/geometry.js'
export const oklab = (l, c, h) => (Array.isArray(l) ? oklch(l[0], l[1], l[2]) : oklch(l, c, h))
