// lib/physics, the porter's own (its work is in runtime/physics.js)
import { wantContacts, contacts, broken, applyImpulse, velocityAt, shatter, ground as land } from '../physics.js'
wantContacts()
export { contacts, broken, applyImpulse, velocityAt, shatter, land }
export const gravity = 9.81
export const rest = { speed: 0.05, seconds: 0.5 }
