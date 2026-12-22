// A game's textures = { name: { source, cell, size, format } }: a picture of the store, a list of them (a layer
// each), a canvas drawn on, or an array of numbers. cell: [w, h] cuts one picture into layers, row by row.
const BYTES = { r8unorm: 1, r8snorm: 1, r8uint: 1, rg8unorm: 2, rg8snorm: 2, r16float: 2, rgba8unorm: 4, 'rgba8unorm-srgb': 4, rgba8snorm: 4, bgra8unorm: 4, rg16float: 4, r32float: 4, r32uint: 4, rgb10a2unorm: 4, rg11b10ufloat: 4, rgba16float: 8, rg32float: 8, rgba16uint: 8, rgba32float: 16, rgba32uint: 16 }
export const bytesOfFormat = (f) => BYTES[f] || 4
export const layered = (spec) => Array.isArray(spec?.source) || Array.isArray(spec?.cell) || (Array.isArray(spec?.size) && spec.size[2] > 1)
export const isPicture = (spec) => typeof spec?.source === 'string' || (Array.isArray(spec?.source) && typeof spec.source[0] === 'string')
export const unfiltered = (f) => /32float$/.test(f || '')
export const wgslTexture = (spec) => { const f = spec?.format || '', t = /uint/.test(f) ? 'u32' : /sint/.test(f) ? 'i32' : 'f32'; return `texture_2d${layered(spec) ? '_array' : ''}<${t}>` }

// name(uv) and name(uv, layer) as the shader function name_t: one of layers asked for with no layer is asked for its first
export function callTextures(text, defs) {
  for (const [n, spec] of defs) {
    const re = new RegExp(`(?<![\\w.])(fn\\s+)?${n}\\s*\\(`, 'g')
    let out = '', last = 0, m
    while ((m = re.exec(text))) {
      const open = re.lastIndex - 1
      if (m[1]) continue
      let d = 0, i = open, commas = 0, any = false
      for (; i < text.length; i++) { const c = text[i]; if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) { if (--d === 0) break } else if (c === ',' && d === 1) commas++; else if (d >= 1 && /\S/.test(c)) any = true }
      out += text.slice(last, m.index) + n + '_t('
      last = open + 1
      if (layered(spec) && any && commas === 0 && i < text.length) { out += callTextures(text.slice(last, i), defs) + ', 0u'; last = i; re.lastIndex = i }
    }
    text = out + text.slice(last)
  }
  return text
}

export async function makeTexture(device, spec, onError) {
  const U = GPUTextureUsage, usage = U.TEXTURE_BINDING | U.COPY_DST | U.COPY_SRC | (spec?.target ? U.RENDER_ATTACHMENT : 0), many = layered(spec)
  const view = { dimension: many ? '2d-array' : '2d' }
  const src = spec?.source
  try {
    if ((ArrayBuffer.isView(src) || src == null) && Array.isArray(spec?.size)) {
      const [w, h, d = 1] = spec.size, format = spec.format || 'rgba8unorm', bpp = bytesOfFormat(format)
      const tex = device.createTexture({ size: [w, h, d], format, usage })
      if (src) device.queue.writeTexture({ texture: tex }, src, { bytesPerRow: w * bpp, rowsPerImage: h }, [w, h, d])
      return { tex, view, source: src, size: [w, h, d], bpp }
    }
    const list = Array.isArray(src) ? src : [src]
    if (list.length && list.every((s) => s && (typeof s === 'string' || 'width' in s))) {
      const pics = await Promise.all(list.map(async (s) => {
        if (typeof s !== 'string') return s
        const r = await fetch(/^(https?:|data:|blob:|\/)/.test(s) ? s : encodeURI(s))
        if (!r.ok) throw new Error(r.status + ' ' + s)
        return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
      }))
      const [cw, ch] = spec.cell || [], P = pics[0]
      let w = cw || P.width, h = ch || P.height
      const cuts = [] // [picture, x, y]
      for (const p of pics) if (cw) { for (let y = 0; y + ch <= p.height; y += ch) for (let x = 0; x + cw <= p.width; x += cw) cuts.push([p, x, y]) } else cuts.push([p, 0, 0])
      if (!cuts.length) cuts.push([P, 0, 0])
      const sw = w, sh = h, most = Math.min(4096, device.limits.maxTextureDimension2D), k = Math.min(1, most / Math.max(w, h))
      w = Math.max(1, Math.floor(w * k)); h = Math.max(1, Math.floor(h * k))
      const n = Math.min(cuts.length, device.limits.maxTextureArrayLayers), photos = typeof list[0] === 'string' || spec.mips
      const levels = photos ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1
      const format = /^(rgba8unorm|bgra8unorm)(-srgb)?$|^rgba16float$/.test(spec.format || '') ? spec.format : 'rgba8unorm'
      const tex = device.createTexture({ size: [w, h, n], format, mipLevelCount: levels, usage: usage | U.RENDER_ATTACHMENT })
      for (let i = 0; i < n; i++) {
        const [p, x, y] = cuts[i]
        if (levels === 1 && !cw && p.width === w && p.height === h) { device.queue.copyExternalImageToTexture({ source: p }, { texture: tex, origin: [0, 0, i] }, [w, h]); continue }
        const fullW = cw ? sw : p.width, fullH = cw ? sh : p.height
        for (let l = 0; l < levels; l++) {
          const lw = Math.max(1, w >> l), lh = Math.max(1, h >> l)
          const b = await createImageBitmap(p, x, y, fullW, fullH, { resizeWidth: lw, resizeHeight: lh, resizeQuality: lw === fullW && lh === fullH ? 'pixelated' : 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
          device.queue.copyExternalImageToTexture({ source: b }, { texture: tex, origin: [0, 0, i], mipLevel: l }, [lw, lh])
          b.close?.()
        }
      }
      for (const p of pics) if (typeof ImageBitmap !== 'undefined' && p instanceof ImageBitmap && !list.includes(p)) p.close()
      return { tex, view, source: src, size: [w, h, n], bpp: 4 }
    }
  } catch (e) { onError(e.message) }
  // nothing to show yet: one clear texel of the kind the shader expects
  const format = /uint|sint/.test(spec?.format || '') ? spec.format : 'rgba8unorm', bpp = bytesOfFormat(format)
  const tex = device.createTexture({ size: [1, 1, 1], format, usage })
  device.queue.writeTexture({ texture: tex }, new Uint8Array(bpp).fill(isPicture(spec) ? 0 : 255), { bytesPerRow: bpp }, [1, 1])
  return { tex, view, size: [1, 1, 1], bpp }
}
