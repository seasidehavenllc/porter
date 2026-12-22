import { stored } from 'lib/motion/stored'
import { play } from 'lib/motion'
export const schema = {}
export const model = 'cdn/model-tower.glb'
export function step(t) { if (t.at[1] < -2 && !t.leans) { t.leans = true; play(t, stored(model).motion('Lean')) } }
