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
import fs from 'node:fs'
import path from 'node:path'

const frontmatter = (md) => md.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? ''
const scalar = (fm, key) => fm.match(new RegExp(`^${key}:[ \\t]*["']?([^"'\\r\\n#]*?)["']?[ \\t]*(?:#.*)?$`, 'm'))?.[1]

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

// Returns { entries: [{ name, path, category, via, ...overrides }], warnings: [string], errors: [string] }
export function selectSkills(sourceDir, config) {
  const categories = config.categories ?? {}
  const overrides = config.skills ?? []
  const errors = [], warnings = []
  const used = new Set()
  const overrideFor = (name, rel) => {
    const i = overrides.findIndex((o) => o?.name === name || o?.path === rel)
    if (i >= 0) used.add(i)
    return overrides[i]
  }
  const entries = []
  const add = (name, rel, category, o) => {
    if (!categories[category]) { errors.push(`${rel}: unknown category "${category}" (mirror.yml categories: ${Object.keys(categories).join(', ') || 'none'})`); return }
    const { exclude, name: _n, path: _p, category: _c, ...rest } = o ?? {}
    entries.push({ name, path: rel, category, ...rest })
  }

  for (const rel of sourceSkillPaths(sourceDir)) {
    const flags = readFlags(fs.readFileSync(path.join(sourceDir, rel, 'SKILL.md'), 'utf8'))
    const name = flags.name ?? path.posix.basename(rel)
    const o = overrideFor(name, rel)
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
