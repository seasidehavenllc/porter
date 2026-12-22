import test from 'node:test'
import assert from 'node:assert/strict'
import { mendLine, restOf } from '../runtime/web/render/mend.js'
test('shaders said loosely are put strictly', () => {
  const at = (l, s) => l.indexOf(s)
  let l = 'let a = f(n >> 8u & 255u, 2.);'
  assert.equal(mendLine(l, "mixing '>>' and '&' requires parenthesis", at(l, 'n >>')), 'let a = f((n >> 8u) & 255u, 2.);')
  l = 'if (a && b || c < 2. && !d) { return; }'
  assert.equal(mendLine(l, "mixing '&&' and '||' requires parenthesis", at(l, 'a &&')), 'if ((a && b) || ((c < 2.) && !d)) { return; }')
  l = 'x = select(0., 1., mode(k) != 2u);'
  assert.equal(mendLine(l, "no matching overload for 'operator != (f32, u32)'", at(l, 'mode')), 'x = select(0., 1., mode(k) != f32(2u));')
  l = 'let y = arr[i].n * v.x;'
  assert.equal(mendLine(l, "no matching overload for 'operator * (u32, f32)'", at(l, 'arr')), 'let y = f32(arr[i].n) * v.x;')
  l = 'let b = glow(c).rgb;'
  assert.equal(mendLine(l, "type mismatch for argument 1 in call to 'glow', expected 'Thing', got 'VertexOutput'", at(l, 'c)')), 'let b = glow(c.thing).rgb;')
  const S = 'struct Lit { color: vec3f, at: vec3f, normal: vec3f, roughness: f32, metalness: f32, emissive: vec3f }'
  l = 'return lit(Lit(g, c.at, vec3f(0., 1., 0.)));'
  assert.equal(mendLine(l, 'structure constructor has too few inputs: expected 6, found 3', 0, (n, a, b) => (n === 'Lit' ? restOf(S, a, b) : null)), 'return lit(Lit(g, c.at, vec3f(0., 1., 0.), .9, f32(), vec3f()));')
})
test('a thing kept as its number is read as the thing', () => {
  assert.equal(mendLine('let p=vec3f(at_x(w),0.,at_x(w));', "type mismatch for argument 1 in call to 'at_x', expected 'Thing', got 'f32'", 13), 'let p=vec3f(at_x(T_(f32(w))),0.,at_x(T_(f32(w))));')
})
