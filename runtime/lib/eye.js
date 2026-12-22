// lib/eye, the porter's own: where this device's camera looks, `far` meters on: [space, x, y, z]
export function focusPlace(out = [0, 0, 0, 0], far = 10) { const c = globalThis.mainCamera; if (c?.at) { const f = c.forward || [0, 0, -1]; out[0] = c.at[0]; for (let i = 0; i < 3; i++) out[i + 1] = c.at[i + 1] + f[i] * far } return out }
