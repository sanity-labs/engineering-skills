import test from 'node:test'
import assert from 'node:assert/strict'
import { desiredSkills, mentions, normalizeConfig, plan, parseSource } from './plan.mjs'
import { parseYaml } from './yaml-lite.mjs'

const mp = { plugins: [{ name: 'blog', skills: ['./skills/mcp-file-uploads'] }, { name: 'rnd-eng', skills: ['./skills/product-copy', './skills/portable-text-editor'] }] }

test('parses the subscription file', () => {
  const c = normalizeConfig(parseYaml('source: sanity-labs/engineering-skills@v1.2.0\ncategories: [rnd-eng]\nskills:\n  - mcp-file-uploads\nexclude: [] # none\n'))
  assert.deepEqual(c, { repo: 'sanity-labs/engineering-skills', ref: 'v1.2.0', categories: ['rnd-eng'], skills: ['mcp-file-uploads'], exclude: [] })
  assert.equal(parseSource('a/b').ref, 'main')
  assert.equal(parseSource('a/b@pilot/mirror').ref, 'pilot/mirror')
})

test('expands categories, adds extras, applies exclude', () => {
  const c = normalizeConfig({ source: 'a/b', categories: ['rnd-eng'], skills: ['mcp-file-uploads'], exclude: ['product-copy'] })
  assert.deepEqual(desiredSkills(c, mp), ['mcp-file-uploads', 'portable-text-editor'])
})

test('unknown categories and skills fail loudly', () => {
  assert.throws(() => desiredSkills(normalizeConfig({ source: 'a/b', categories: ['nope'], skills: ['ghost'] }), mp), /unknown category "nope"[\s\S]*unknown skill "ghost"/)
})

test('plans removals and renames only for skills from this source', () => {
  const lock = { skills: { 'old-copy': { source: 'a/b' }, gone: { source: 'a/b' }, 'product-copy': { source: 'a/b' }, 'web-guidelines': { source: 'other/repo' } } }
  const r = plan({ lock, repo: 'a/b', desired: ['product-copy', 'new-copy'], renames: [{ from: 'old-copy', to: 'mid-copy' }, { from: 'mid-copy', to: 'new-copy' }] })
  assert.deepEqual(r.install, ['product-copy', 'new-copy'])
  assert.deepEqual(r.uninstall, ['old-copy', 'gone'])
  assert.deepEqual(r.renamed, [{ from: 'old-copy', to: 'new-copy' }])
  assert.deepEqual(r.removed, ['gone'])
})

test('never touches a skill that another source already installs', () => {
  const r = plan({ lock: { skills: { 'product-copy': { source: 'git@github.com:x/internal.git' } } }, repo: 'a/b', desired: ['product-copy'] })
  assert.deepEqual(r.install, [])
  assert.deepEqual(r.clash, ['product-copy'])
  assert.deepEqual(r.uninstall, [])
})

test('finds whole-word mentions in agent instructions', () => {
  const hits = mentions([{ path: 'AGENTS.md', text: 'Use the product-copy skill.\nproduct-copy-v2 is different.\n' }], ['product-copy'])
  assert.deepEqual(hits.map((h) => h.line), [1])
})
