// Whether a game is ready to be an app: it is run without a screen for a few seconds, and what it uses is held against
// what an app of its own can do. Three lists: what works on its own, what works differently, what can't.
// `short` says no name of the game's, for a log others may read.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { strays } from '../runtime/strays.js'
import { LOCAL_JOBS } from '../runtime/jobs.js'
const PORTER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

// [what it is, how a game's text shows it, what becomes of it]
const NEVER = [
  ['AI answers (a model that writes, judges or speaks)', /\bjob\s*=[^;]{0,400}\b(prompt|odds|voice|savi)\s*:/, 'they come from the Spawn site; the job ends as "blocked"'],
  ['Buying things inside the game', /\b(page|me)\.(buy|sell|owns)\s*\(/, 'nothing can be bought, and nothing counts as owned'],
  ['Doors to other games', /\bpage\.cross\s*\(|portal\/game/, 'the door stays shut'],
  ['Friends and invites', /\bpage\.(invite|invited)\b|\broom\.invite\b/, 'nobody is invited; joining is by room'],
]
const DIFFERS = [
  ['Leaderboards', /\bjob\s*=[^;]{0,400}\bscore\s*:/, "a device's own best, not everyone's"],
  ['Achievements', /\bjob\s*=[^;]{0,400}\bmilestone\s*:/, 'kept on the device, not in the store\'s own list'],
  ['A database', /\bjob\s*=[^;]{0,400}\bsql\s*:/, 'one for each device, not one for all players'],
  ['Clips of a moment', /\bpage\.moment\s*\(/, 'no clip is made'],
  ["Drawing passes of the game's own", /export\s+const\s+passes\b/, 'those that fill a buffer or a texture run; one with a camera of its own (a mirror, a map from above) is missing'],
  ["Effects written for lib/fx", /fx\/effects/, "not drawn yet; fire, smoke, mist, dust and glow are"],
  ['A light that bounces (lib/light/indirect)', /lib\/light\/indirect/, 'plain light from the sky instead'],
  ['Doorways of the library', /lib\/portal\b/, 'they take you through, but show no view of the other side'],
  ['Paper, pixel or anime people', /lib\/avatar\/(paper|pixel|anime)\b/, "drawn as Porter's block people"],
  ['Water of the library', /lib\/water\b/, 'plain water: it does not flow or splash'],
]

export function ready(root, { seconds = 4 } = {}) {
  const texts = [], visit = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name.startsWith('.') || ['node_modules', 'standalone'].includes(e.name)) continue; const p = path.join(d, e.name); if (e.isDirectory()) visit(p); else if (/\.(m?js|ya?ml)$/.test(p)) { const t = fs.readFileSync(p, 'utf8'); if (!/ejected from library\//.test(t.slice(0, 600))) texts.push(t) } } }
  visit(root)
  const uses = (list) => list.filter(([, re]) => texts.some((t) => re.test(t))).map(([what, , then]) => [what, then])
  const env = { ...process.env }; for (const k in env) if (/TOKEN|KEY|SECRET/i.test(k)) delete env[k]
  const r = spawnSync(process.execPath, ['--import', './runtime/register.js', 'runtime/headless.js', path.resolve(root), String(seconds)], { cwd: PORTER, env, encoding: 'utf8', timeout: 90000 })
  const said = r.stdout || '', errors = Number(/Distinct errors: (\d+)/.exec(said)?.[1] ?? -1), loaded = /Loaded (\d+)\/(\d+) files/.exec(said)
  return { ran: r.status === 0 && errors >= 0, errors, loaded: loaded ? [+loaded[1], +loaded[2]] : [0, 0], detail: said.split('\n').slice(said.split('\n').findIndex((l) => /Distinct errors/.test(l))).filter(Boolean), never: uses(NEVER), differs: [...(strays(path.resolve(root)).size ? [["Characters", "drawn by Porter's own builder, so close to Spawn's but not the same (the game holds only some of the library's character files; with all of them it uses those)"]] : []), ...uses(DIFFERS), ['Shadows', 'the sun casts them on a computer; a phone goes without, to stay fast']] }
}
export const verdict = (r) => (!r.ran ? 'It does not start.' : r.errors || r.loaded[0] < r.loaded[1] ? `It runs, with ${r.errors} kind${r.errors === 1 ? '' : 's'} of error.` : 'It runs with no errors.')
export const short = (r) => [verdict(r), ...r.differs.map(([w, t]) => `Different: ${w}: ${t}.`), ...r.never.map(([w, t]) => `Not in an app: ${w}: ${t}.`)]
export const long = (r) => ['# Is it ready?', '', verdict(r), ...(r.errors > 0 ? ['', '```', ...r.detail.slice(0, 30), '```'] : []), ...(r.differs.length ? ['', '## Works differently', '', ...r.differs.map(([w, t]) => `- ${w}: ${t}.`)] : []), ...(r.never.length ? ['', '## Not possible off Spawn', '', ...r.never.map(([w, t]) => `- ${w}: ${t}.`)] : [])].join('\n')
if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(long(ready(process.argv[2])))
