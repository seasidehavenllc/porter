export const shader = `
struct Lit { color: vec3f, at: vec3f, normal: vec3f, roughness: f32, metalness: f32, emissive: vec3f }
fn sky(d: vec3f) -> vec3f { return mix(vec3f(.5, .6, .75), vec3f(.15, .3, .7), saturate(d.y)); }
fn lit(s: Lit) -> vec4f { let n = normalize(s.normal); return vec4f(s.color * (.35 + .9 * max(dot(n, sunDirection()), 0.) * sunReach(s.at + n * .03)) + s.emissive, 1.); }
`
