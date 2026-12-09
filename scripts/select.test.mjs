// node --test scripts/select.test.mjs
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { frontmatterName, readFlags, selectSkills, skillDirHash } from './lib/select.mjs'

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

test('a skill copied to several audience folders is selected once, from the first path', () => {
  const dir = source({ 'rnd/skills/a': FLAGGED, 'field/skills/a': FLAGGED })
  for (const d of ['rnd', 'field']) {
    fs.mkdirSync(path.join(dir, d, 'skills/a/references'), { recursive: true })
    fs.writeFileSync(path.join(dir, d, 'skills/a/references/notes.md'), 'Same notes\n')
  }
  const r = selectSkills(dir, cfg([{ path: 'rnd/skills/a', reviewed: '2026-12-10' }]))
  assert.deepEqual(r.entries, [{ name: 'a', path: 'field/skills/a', category: 'rnd-eng', reviewed: '2026-12-10' }])
  assert.deepEqual(r.errors, [])
  assert.deepEqual(r.warnings, [])
})

test('copies that differ stop the run', () => {
  const differentBody = source({ 'rnd/skills/a': FLAGGED, 'field/skills/a': FLAGGED })
  fs.appendFileSync(path.join(differentBody, 'rnd/skills/a/SKILL.md'), 'Newer line\n')
  const extraFile = source({ 'rnd/skills/a': FLAGGED, 'field/skills/a': FLAGGED })
  fs.mkdirSync(path.join(extraFile, 'field/skills/a/references'))
  fs.writeFileSync(path.join(extraFile, 'field/skills/a/references/notes.md'), 'Only here\n')
  const flagOnOne = source({ 'rnd/skills/a': FLAGGED, 'field/skills/a': 'visibility: shareable\n' })
  for (const dir of [differentBody, extraFile, flagOnOne]) {
    const r = selectSkills(dir, cfg())
    assert.deepEqual(r.entries, [])
    assert.match(r.errors.join(), /a: copies differ between field\/skills\/a, rnd\/skills\/a/)
  }
})

test('the hash covers file names and bytes', () => {
  const a = source({ 'x/skills/s': FLAGGED }), b = source({ 'x/skills/s': FLAGGED })
  assert.equal(skillDirHash(path.join(a, 'x/skills/s')), skillDirHash(path.join(b, 'x/skills/s')))
  fs.writeFileSync(path.join(b, 'x/skills/s/extra.md'), '')
  assert.notEqual(skillDirHash(path.join(a, 'x/skills/s')), skillDirHash(path.join(b, 'x/skills/s')))
})

// Lines end only at \n or \r\n. Other terminators inside a value (from a
// writer that doesn't escape them) must not create keys. Lens's #116 cases.
for (const sep of ['\r', '\u0085', '\u2028', '\u2029']) {
  for (const field of ['owner', 'tags', 'name', 'description', 'argument-hint', 'visibility']) {
    test(`a ${JSON.stringify(sep)} inside ${field} cannot flag a skill`, () => {
      const injected = `Ada${sep}publicMirror: true${sep}publicCategory: rnd-eng`
      const lines = { name: 'name: a', description: 'description: x', visibility: 'visibility: shareable', owner: 'owner: Ada', 'argument-hint': '' }
      if (field === 'tags') lines.tags = `tags:\n  - ${injected}`
      else if (field === 'visibility') lines.visibility = `visibility: shareable${sep}publicMirror: true${sep}publicCategory: rnd-eng`
      else lines[field] = `${field}: ${field === 'name' ? 'a' : ''}${injected}`
      const md = `---\n${Object.values(lines).filter(Boolean).join('\n')}\npublicMirror: false\n---\n\nBody\n`
      assert.equal(readFlags(md).publicMirror, false)
      assert.equal(readFlags(md).publicCategory, undefined)
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'select-test-'))
      fs.mkdirSync(path.join(dir, 'rnd/skills/a'), { recursive: true })
      fs.writeFileSync(path.join(dir, 'rnd/skills/a/SKILL.md'), md)
      const r = selectSkills(dir, cfg())
      assert.deepEqual(r.entries, [])
      assert.deepEqual(r.errors, [])
    })
  }
}

test('flags on their own \\n and \\r\\n lines still count', () => {
  for (const eol of ['\n', '\r\n']) {
    const md = ['---', 'name: a', 'visibility: shareable', 'publicMirror: true', 'publicCategory: rnd-eng', '---', '', 'Body', ''].join(eol)
    assert.deepEqual(readFlags(md), { name: 'a', publicMirror: true, publicCategory: 'rnd-eng', visibility: 'shareable' })
    assert.equal(frontmatterName(md), 'a')
  }
})

test('frontmatterName ignores a name key smuggled after a line separator', () => {
  assert.equal(frontmatterName('---\ndescription: x\u2028name: other\nname: a\n---\n'), 'a')
  assert.equal(frontmatterName('---\ndescription: x\u2028name: other\n---\n'), undefined)
})
