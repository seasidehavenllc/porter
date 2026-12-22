// lib/avatar/dice, the porter's own: someone rolled from a number, and no one at all
import { rolled } from './person.js'
export const roll = (seed = 0) => JSON.parse(rolled(Number(seed) || 0))
export const nobody = JSON.stringify({ skin: { tone: '#d8d4cc' }, wear: [], hair: { style: 'none' } })
