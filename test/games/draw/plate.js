import { build, material } from 'lib/mesh'
export { attributes } from 'lib/mesh'
export const schema = {}
const pic = new OffscreenCanvas(64, 64), c = pic.getContext('2d')
c.fillStyle = '#fff'; c.fillRect(0, 0, 64, 64); c.fillStyle = '#d22'; c.fillRect(8, 8, 24, 24); c.clearRect(36, 36, 20, 20)
export const textures = { stamp: { source: pic } }
export const shader = material(null, textures)
export function mesh(m) {
  build(m, (g) => {
    const r = (n, k) => Array.from({ length: n }, (_, i) => [Math.cos(i / n * 6.283) * k, Math.sin(i / n * 6.283) * k]); g.extrude(r(6, 0.5), 0.2, 0.05, [r(12, 0.2)])
    g.color(0.95, 0, 0); g.texture('stamp'); g.quad([-0.3, 0.5, 0, 0, 1], [0.3, 0.5, 0, 1, 1], [0.3, 1.1, 0, 1, 0], [-0.3, 1.1, 0, 0, 0])
  }, null, textures)
}
