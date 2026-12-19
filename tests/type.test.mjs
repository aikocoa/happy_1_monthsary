import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { InstancedBufferAttribute } from 'three'
import { indexText, assign } from '../src/type.ts'

function check(text) {
  const index = indexText(text)
  const minimum = 2 * index.visible.length
  const make = () => new InstancedBufferAttribute(new Float32Array(minimum * 6), 2)
  const ids = make()
  const originals = assign(index, ids, minimum)
  const copy = make()
  const replay = assign(index, copy, minimum)
  assert.ok(originals.every((id, i) => id === replay[i]))
  assert.ok(ids.array.every((n, i) => n === copy.array[i]))
  const seen = new Set()
  for (let i = 0; i < ids.count; i++) {
    const key = ids.getY(i)
    const offset = key < 0 ? -key - 1 : key
    const glyph = index.values[ids.getX(i)]
    assert.ok(text.startsWith(glyph, offset) && !/^\s+$/u.test(glyph))
    if (key >= 0) {
      assert.ok(i < minimum && !seen.has(key))
      seen.add(key)
    }
  }
  assert.equal(seen.size, index.visible.length)
  assert.ok(Array.from(originals, (i) => index.values[ids.getX(i)]).join('') === text.replace(/\s/gu, ''))
}

test('all visible graphemes map back to unique canonical offsets including combined unicode', () => {
  check('a B\r\n 7?\t e\u0301 ♡ 🙋🏽‍♀️ — …\n ')
})
test('decorative copies retain only source characters and are deterministic', () => {
  check(readFileSync(process.env.TEST_LETTER_PATH || 'fixtures/development.txt', 'utf8'))
})
