// A game that turns its picture on an upright phone may keep a strip clear along the top of it for the bar of the
// place it was made for: `Math.max(54, canvas.width - x - w)`. An app has no such bar, so there the strip is only
// what the phone itself asks for, and a hair. Only that one sum in a game's file changes.
const STRIP = /Math\.max\(\s*(\d+)\s*,\s*(canvas\.width\s*-\s*x\s*-\s*w)\s*\)/g
export const EDGE = 8
export function noBar(source) { return source.includes('canvas.safeArea') && source.search(STRIP) >= 0 ? source.replace(STRIP, (all, n, sum) => (+n > EDGE ? `Math.max(${EDGE},${sum})` : all)) : null }
