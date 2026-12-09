// Decide which internal skills the mirror publishes.
//
// The source of truth is the skill itself: Skills Studio writes
//   publicMirror: true
//   publicCategory: <category>
// into SKILL.md frontmatter when someone flags a skill for the public mirror.
// Fail closed: a skill is published only when its frontmatter has BOTH
// publicMirror: true and visibility: shareable. Nothing in mirror.yml can add
// a skill that lacks either; the flag is the owner's consent.
// mirror.yml `skills:` entries are overrides, matched by `name` or `path`:
//   exclude: true                                  keep a flagged skill out
//   allowPrivateMentions, reviewed, renamedFrom    gate overrides (see sync-mirror.mjs)
//   category                                       must agree with publicCategory if both are set
//
// A skill with several audiences is written to one folder per audience
// (field/skills/x and rnd/skills/x). Identical copies are one skill: the
// first path in sort order is used, so the lock's path stays stable. Copies
// that differ mean a sync to internal-skills is half done; that stops the run.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const frontmatter = (md) => md.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? ''
// Top-level keys, one per line. Lines end only at \n or \r\n, the way YAML
// writers emit them. A JS regex with the m flag would also break lines at \r,
// U+2028 and U+2029, so a value containing one could add a key such as
// publicMirror: true. Anything after such a character stays part of the value.
const scalar = (fm, key) => {
  const re = new RegExp(`^${key}:[ \\t]*["']?([^"'\\r\\n\\u0085\\u2028\\u2029#]*?)["']?[ \\t]*(?:#.*)?$`)
  for (const line of fm.split(/\r?\n/)) {
    const m = line.match(re)
    if (m) return m[1]
  }
}

/** The skill's frontmatter `name`, read line-safely (see scalar). */
export const frontmatterName = (md) => scalar(frontmatter(md), 'name') || undefined

export function readFlags(md) {
  const fm = frontmatter(md)
  return {
    name: scalar(fm, 'name'),
    publicMirror: scalar(fm, 'publicMirror') === 'true',
    publicCategory: scalar(fm, 'publicCategory') || undefined,
    visibility: scalar(fm, 'visibility'),
  }
}

// Every <area>/skills/<name>/SKILL.md and skills/<name>/SKILL.md in the source, as repo-relative paths.
export function sourceSkillPaths(sourceDir) {
  const out = []
  const scan = (rel) => {
    const dir = path.join(sourceDir, rel)
    if (!fs.existsSync(dir)) return
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory() && fs.existsSync(path.join(dir, e.name, 'SKILL.md'))) out.push(path.posix.join(rel, e.name))
    }
  }
  scan('skills')
  for (const e of fs.readdirSync(sourceDir, { withFileTypes: true })) {
    if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') scan(path.posix.join(e.name, 'skills'))
  }
  return out.sort()
}

// Hash of a skill folder: every file's relative path and bytes, in sorted order.
export function skillDirHash(dir) {
  const h = createHash('sha256')
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const r = path.posix.join(rel, e.name)
      if (e.isDirectory()) walk(r)
      else if (e.isSymbolicLink()) h.update(`link\0${r}\0${fs.readlinkSync(path.join(dir, r))}\0`)
      else {
        const buf = fs.readFileSync(path.join(dir, r))
        h.update(`file\0${r}\0${buf.length}\0`).update(buf)
      }
    }
  }
  walk('')
  return h.digest('hex')
}

// Returns { entries: [{ name, path, category, via, ...overrides }], warnings: [string], errors: [string] }
export function selectSkills(sourceDir, config) {
  const categories = config.categories ?? {}
  const overrides = config.skills ?? []
  const errors = [], warnings = []
  const used = new Set()
  const overrideFor = (name, rel) => {
    const rels = [].concat(rel)
    const i = overrides.findIndex((o) => o?.name === name || rels.includes(o?.path))
    if (i >= 0) used.add(i)
    return overrides[i]
  }
  const entries = []
  const add = (name, rel, category, o) => {
    if (!categories[category]) { errors.push(`${rel}: unknown category "${category}" (mirror.yml categories: ${Object.keys(categories).join(', ') || 'none'})`); return }
    const { exclude, name: _n, path: _p, category: _c, ...rest } = o ?? {}
    entries.push({ name, path: rel, category, ...rest })
  }

  // Group the copies of each skill by name (sorted paths, so the first is stable).
  const copies = new Map()
  for (const rel of sourceSkillPaths(sourceDir)) {
    const flags = readFlags(fs.readFileSync(path.join(sourceDir, rel, 'SKILL.md'), 'utf8'))
    const name = flags.name ?? path.posix.basename(rel)
    if (!copies.has(name)) copies.set(name, [])
    copies.get(name).push({ rel, flags })
  }

  for (const [name, group] of copies) {
    const { rel, flags } = group[0]
    const o = overrideFor(name, group.map((c) => c.rel))
    if (group.length > 1 && group.some((c) => c.flags.publicMirror)) {
      const hashes = new Set(group.map((c) => skillDirHash(path.join(sourceDir, c.rel))))
      if (hashes.size > 1) {
        errors.push(`${name}: copies differ between ${group.map((c) => c.rel).join(', ')}. A sync to the source is probably half done; run again once they match.`)
        continue
      }
    }
    if (!flags.publicMirror || flags.visibility !== 'shareable') {
      if (o && !o.exclude) {
        const why = !flags.publicMirror ? 'not flagged publicMirror' : `visibility is "${flags.visibility ?? 'unset'}", not shareable`
        warnings.push(`${name} is listed in mirror.yml but ${why} in Skills Studio; not published`)
      }
      continue
    }
    if (o?.exclude) { warnings.push(`${name} is flagged publicMirror but excluded in mirror.yml`); continue }
    if (!flags.publicCategory && !o?.category) { errors.push(`${rel}: flagged publicMirror without publicCategory`); continue }
    if (flags.publicCategory && o?.category && o.category !== flags.publicCategory) {
      errors.push(`${rel}: publicCategory "${flags.publicCategory}" in Studio, but "${o.category}" in mirror.yml. Remove the category from mirror.yml or change it in Studio.`)
      continue
    }
    add(name, rel, flags.publicCategory ?? o.category, o)
  }

  overrides.forEach((o, i) => {
    if (used.has(i)) return
    const what = o?.name ?? o?.path ?? JSON.stringify(o)
    warnings.push(`mirror.yml entry ${what} matches no skill in the source`)
  })
  return { entries, warnings, errors }
}
