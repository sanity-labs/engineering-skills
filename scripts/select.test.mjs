// node --test scripts/select.test.mjs
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFlags, selectSkills } from './lib/select.mjs'

function source(skills) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'select-test-'))
  for (const [rel, fm] of Object.entries(skills)) {
    fs.mkdirSync(path.join(dir, rel), { recursive: true })
    fs.writeFileSync(path.join(dir, rel, 'SKILL.md'), `---\nname: ${path.basename(rel)}\ndescription: x\n${fm}---\n\nBody\n`)
  }
  return dir
}
const FLAGGED = 'visibility: shareable\npublicMirror: true\npublicCategory: rnd-eng\n'
const cfg = (skills = []) => ({ categories: { 'rnd-eng': {} }, skills })

test('reads the flags from frontmatter only', () => {
  assert.deepEqual(readFlags(`---\nname: a\n${FLAGGED}---\npublicMirror: false\n`), { name: 'a', publicMirror: true, publicCategory: 'rnd-eng', visibility: 'shareable' })
  assert.equal(readFlags('---\nname: a\npublicMirror: "true"\n---\n').publicMirror, true)
  assert.equal(readFlags('---\nname: a\npublicMirror: yes\n---\n').publicMirror, false)
})

test('selects skills flagged publicMirror and shareable, with their category', () => {
  const dir = source({ 'rnd/skills/a': FLAGGED, 'rnd/skills/b': 'visibility: shareable\n', 'beta/skills/c': FLAGGED })
  const r = selectSkills(dir, cfg())
  assert.deepEqual(r.entries.map((e) => [e.name, e.path, e.category]), [['c', 'beta/skills/c', 'rnd-eng'], ['a', 'rnd/skills/a', 'rnd-eng']])
  assert.deepEqual(r.errors, [])
})

test('fails closed: a flag without visibility shareable is not published', () => {
  for (const vis of ['visibility: confidential\n', 'visibility: internal\n', '']) {
    const dir = source({ 'rnd/skills/a': `${vis}publicMirror: true\npublicCategory: rnd-eng\n` })
    assert.deepEqual(selectSkills(dir, cfg()).entries, [], vis || 'no visibility')
  }
})

test('mirror.yml cannot add a skill that is not flagged', () => {
  const dir = source({ 'rnd/skills/a': 'visibility: shareable\n' })
  const r = selectSkills(dir, cfg([{ path: 'rnd/skills/a', category: 'rnd-eng' }]))
  assert.deepEqual(r.entries, [])
  assert.match(r.warnings.join('\n'), /a is listed in mirror.yml but not flagged publicMirror/)
})

test('mirror.yml overrides attach by name or path, and exclude wins', () => {
  const dir = source({ 'rnd/skills/a': FLAGGED, 'rnd/skills/b': FLAGGED })
  const r = selectSkills(dir, cfg([
    { name: 'a', reviewed: '2026-12-10', allowPrivateMentions: [{ repo: 'canvas', reason: 'product name' }] },
    { path: 'rnd/skills/b', exclude: true },
  ]))
  assert.deepEqual(r.entries, [{ name: 'a', path: 'rnd/skills/a', category: 'rnd-eng', reviewed: '2026-12-10', allowPrivateMentions: [{ repo: 'canvas', reason: 'product name' }] }])
  assert.match(r.warnings.join('\n'), /b is flagged publicMirror but excluded/)
})

test('category errors stop the run', () => {
  const missing = selectSkills(source({ 'rnd/skills/a': 'visibility: shareable\npublicMirror: true\n' }), cfg())
  assert.match(missing.errors.join(), /without publicCategory/)
  const unknown = selectSkills(source({ 'rnd/skills/a': 'visibility: shareable\npublicMirror: true\npublicCategory: typo\n' }), cfg())
  assert.match(unknown.errors.join(), /unknown category "typo"/)
  const clash = selectSkills(source({ 'rnd/skills/a': FLAGGED }), { categories: { 'rnd-eng': {}, other: {} }, skills: [{ name: 'a', category: 'other' }] })
  assert.match(clash.errors.join(), /"rnd-eng" in Studio, but "other" in mirror.yml/)
})

test('stale overrides warn', () => {
  const r = selectSkills(source({ 'rnd/skills/a': FLAGGED }), cfg([{ name: 'gone', reviewed: '2026-12-10' }]))
  assert.match(r.warnings.join(), /entry gone matches no skill/)
  assert.deepEqual(r.errors, [])
})
