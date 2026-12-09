#!/usr/bin/env node
// Mirror flagged skills from sanity-labs/internal-skills into skills/<name>/.
//
// Which skills: every SKILL.md whose frontmatter has publicMirror: true AND
// visibility: shareable (Skills Studio writes both). The category is its
// publicCategory. mirror.yml only overrides: exclude, allowPrivateMentions,
// reviewed, renamedFrom (scripts/lib/select.mjs).
//
//   node scripts/sync-mirror.mjs --source-dir <internal-skills checkout> --rules <gitleaks.toml>
//   node scripts/sync-mirror.mjs --check            # offline: is marketplace.json in sync?
//
// Without --source-dir it clones mirror.yml's source with GITHUB_TOKEN.
// Every run: copy -> strip owner emails -> gitleaks (blocking) -> content gates -> replace in repo.
// Content gates (scripts/lib/mirror-gates.mjs):
//   - mentions of private sanity-io/sanity-labs repos or internal codenames (--private-names <file>
//     or MIRROR_PRIVATE_NAMES, kept outside this repo) block, unless the
//     mirror.yml entry has allowPrivateMentions: [{repo, reason}]
//   - mentions of internal skills the mirror doesn't publish are warnings
//   - Jev (needs OPENROUTER_API_KEY) flags files; a flagged skill needs `reviewed: <date>`
// GitHub lookups use GITHUB_TOKEN. MIRROR_GITHUB_API and MIRROR_JEV_URL override endpoints (tests).
// Skills that lose the flag (or get excluded) are deleted; renames are appended to renames.json.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseYaml } from '../.github/actions/sync-skills/lib/yaml-lite.mjs'
import { selectSkills } from './lib/select.mjs'
import { JEV_THRESHOLDS, jevCheck, privateMentionFindings, readCodenames, sourceSkillNames, unpublishedSkillMentions } from './lib/mirror-gates.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SKILLS_DIR = path.join(ROOT, 'skills')
const LOCK = path.join(ROOT, 'mirror-lock.json')
const RENAMES = path.join(ROOT, 'renames.json')
const MARKETPLACE = path.join(ROOT, '.claude-plugin', 'marketplace.json')

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined }

const readJson = (file, fallback) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback)
const writeJson = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n')
const die = (msg) => { console.error(`sync-mirror: ${msg}`); process.exit(1) }
const loud = (lines) => console.error(['', '!'.repeat(72), ...lines.map((l) => `!! ${l}`), '!'.repeat(72), ''].join('\n'))

function listFiles(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    if (e.isSymbolicLink()) die(`symlink not allowed in a mirrored skill: ${path.relative(base, p)}`)
    return e.isDirectory() ? listFiles(p, base) : [path.relative(base, p)]
  }).sort()
}

function hashDir(dir) {
  const h = createHash('sha256')
  for (const f of listFiles(dir)) h.update(`${f}\0${fs.readFileSync(path.join(dir, f)).length}\0`).update(fs.readFileSync(path.join(dir, f)))
  return h.digest('hex')
}

// Remove owner/owners keys (and their indented continuation lines) from YAML frontmatter.
export function stripOwners(md) {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/)
  if (!m) return md
  const out = []
  let skipping = false
  for (const line of m[1].split(/\r?\n/)) {
    if (/^owners?\s*:/.test(line)) { skipping = true; continue }
    if (skipping && /^(\s+|-\s)/.test(line)) continue
    skipping = false
    out.push(line)
  }
  return `---\n${out.join('\n')}\n---\n` + md.slice(m[0].length)
}

const frontmatterName = (md) => md.match(/^---\r?\n[\s\S]*?^name:\s*["']?([^"'\r\n]+?)["']?\s*$/m)?.[1]

function gitleaks(dir, rules) {
  const report = path.join(os.tmpdir(), `gitleaks-${process.pid}-${Date.now()}.json`)
  const bin = process.env.GITLEAKS_BIN || 'gitleaks'
  try {
    execFileSync(bin, ['dir', dir, '--config', rules, '--no-banner', '--redact', '--exit-code', '0', '-f', 'json', '-r', report], { stdio: ['ignore', 'ignore', 'inherit'] })
  } catch (e) {
    die(`gitleaks failed to run (${e.message}). Set GITLEAKS_BIN or install gitleaks.`)
  }
  const hits = JSON.parse(fs.readFileSync(report, 'utf8') || '[]')
  fs.rmSync(report, { force: true })
  return hits
}

function marketplace(config, lock) {
  const mirrored = new Set(Object.keys(lock.skills))
  const local = fs.existsSync(SKILLS_DIR)
    ? fs.readdirSync(SKILLS_DIR).filter((n) => fs.existsSync(path.join(SKILLS_DIR, n, 'SKILL.md')) && !mirrored.has(n)).sort()
    : []
  const plugins = [{
    name: 'blog',
    description: 'Skills from the Sanity engineering blog. Each one links to the post it came from.',
    source: './',
    strict: false,
    skills: local.map((n) => `./skills/${n}`),
  }]
  for (const [cat, meta] of Object.entries(config.categories ?? {})) {
    plugins.push({
      name: cat,
      ...(meta?.displayName ? { displayName: meta.displayName } : {}),
      description: meta?.description ?? '',
      source: './',
      strict: false,
      skills: Object.entries(lock.skills).filter(([, s]) => s.category === cat).map(([n]) => `./skills/${n}`).sort(),
    })
  }
  return {
    name: 'sanity-engineering-skills',
    owner: { name: 'Sanity', url: 'https://www.sanity.io' },
    metadata: { description: 'Agent skills from Sanity engineering, grouped by category.' },
    plugins,
  }
}

const config = parseYaml(fs.readFileSync(path.join(ROOT, 'mirror.yml'), 'utf8'))
const prevLock = readJson(LOCK, { source: config.source, commit: null, skills: {} })

if (flag('--check')) {
  const want = JSON.stringify(marketplace(config, prevLock), null, 2) + '\n'
  const have = fs.existsSync(MARKETPLACE) ? fs.readFileSync(MARKETPLACE, 'utf8') : ''
  if (want !== have) die('.claude-plugin/marketplace.json is out of date. Run: node scripts/sync-mirror.mjs --manifest-only')
  console.log('marketplace.json is up to date')
  process.exit(0)
}
if (flag('--manifest-only')) {
  fs.mkdirSync(path.dirname(MARKETPLACE), { recursive: true })
  writeJson(MARKETPLACE, marketplace(config, prevLock))
  console.log('wrote .claude-plugin/marketplace.json')
  process.exit(0)
}

const rules = opt('--rules') ?? process.env.MIRROR_GITLEAKS_RULES
if (!rules || !fs.existsSync(rules)) die('--rules <gitleaks.toml> is required (the Sanity leak rules are kept outside this public repo)')
const privateNames = opt('--private-names') ?? process.env.MIRROR_PRIVATE_NAMES
if (!privateNames || !fs.existsSync(privateNames)) die('--private-names <file> is required (internal codenames, kept outside this public repo)')
const codenames = readCodenames(privateNames)

// 1. Get the source.
let sourceDir = opt('--source-dir')
let cleanupSource = false
if (!sourceDir) {
  const token = process.env.GITHUB_TOKEN || die('pass --source-dir or set GITHUB_TOKEN to clone the source')
  sourceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mirror-src-'))
  cleanupSource = true
  execFileSync('git', ['clone', '--quiet', '--depth', '1', '--branch', config.ref ?? 'main', `https://x-access-token:${token}@github.com/${config.source}.git`, sourceDir], { stdio: 'inherit' })
}
const commit = execFileSync('git', ['-C', sourceDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()

// 2. Select flagged skills, then stage each in a temp dir.
const selection = selectSkills(sourceDir, config)
for (const w of selection.warnings) console.error(`  WARN ${w}`)
if (selection.errors.length) {
  for (const e of selection.errors) console.error(`  ERROR ${e}`)
  die(`${selection.errors.length} selection error(s). Nothing was written.`)
}
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'mirror-stage-'))
const next = {}
const entryOf = {}
for (const entry of selection.entries) {
  const src = path.join(sourceDir, entry.path)
  if (!fs.existsSync(path.join(src, 'SKILL.md'))) die(`${entry.path}/SKILL.md not found at ${commit}`)
  const md = fs.readFileSync(path.join(src, 'SKILL.md'), 'utf8')
  const name = frontmatterName(md)
  if (!name || name !== path.basename(entry.path)) die(`${entry.path}: frontmatter name "${name}" must match its folder name`)
  if (next[name]) die(`duplicate skill name ${name}`)
  if (name === 'blog' || Object.keys(config.categories).includes(name)) die(`skill name ${name} clashes with a category name`)
  const dest = path.join(stage, name)
  fs.cpSync(src, dest, { recursive: true })
  listFiles(dest) // rejects symlinks
  fs.writeFileSync(path.join(dest, 'SKILL.md'), stripOwners(md))
  entryOf[name] = entry
  next[name] = { path: entry.path, category: entry.category, ...(entry.renamedFrom ? { renamedFrom: entry.renamedFrom } : {}), hash: hashDir(dest) }
}

// 3. Blocking leak scan of exactly what would be published.
const hits = gitleaks(stage, rules)
if (hits.length) {
  for (const h of hits) console.error(`  LEAK ${h.RuleID}  ${path.relative(stage, h.File)}:${h.StartLine}`)
  fs.rmSync(stage, { recursive: true, force: true })
  die(`${hits.length} leak-scan finding(s). Nothing was written. Fix the skill in internal-skills, or add exclude: true for it in mirror.yml.`)
}

// 3b. Content gates on the same staged copy. Nothing is written if one blocks.
const failGates = (msg) => { fs.rmSync(stage, { recursive: true, force: true }); die(msg) }
let privateHits
try {
  privateHits = await privateMentionFindings(stage, entryOf, { api: process.env.MIRROR_GITHUB_API || 'https://api.github.com', token: process.env.GITHUB_TOKEN, codenames })
} catch (e) { failGates(e.message) }
if (privateHits.length) {
  for (const h of privateHits) console.error(`  PRIVATE ${h.skill}/${h.file}: ${h.mention} (${h.why})`)
  failGates(`${privateHits.length} mention(s) of private repos or internal codenames. Nothing was written. Remove them in internal-skills, or add allowPrivateMentions: [{repo, reason}] to a mirror.yml entry with the skill's name.`)
}

const publicNames = new Set([...Object.keys(next), ...(fs.existsSync(SKILLS_DIR) ? fs.readdirSync(SKILLS_DIR) : [])])
const unpublished = unpublishedSkillMentions(stage, Object.keys(next), sourceSkillNames(sourceDir), publicNames)
for (const u of unpublished) console.error(`  WARN ${u.skill}/${u.file} mentions ${u.mention}, which isn't published here`)

const jev = { status: 'skipped', thresholds: JEV_THRESHOLDS, flagged: [], errors: [] }
if (!process.env.OPENROUTER_API_KEY) {
  loud(['Jev sensitivity check SKIPPED: OPENROUTER_API_KEY is not set.', 'Only gitleaks and the private-mention check ran on this sync.'])
} else {
  const r = await jevCheck(stage, Object.keys(next), { url: process.env.MIRROR_JEV_URL, key: process.env.OPENROUTER_API_KEY })
  jev.status = 'ran'
  jev.files = r.files
  jev.flagged = r.results.filter((x) => x.flagged).map(({ skill, file, scores, reasons }) => ({ skill, file, scores, reasons }))
  jev.errors = r.errors
  for (const x of jev.flagged) console.error(`  JEV ${x.skill}/${x.file}: ${x.reasons.join(', ')}`)
  if (r.errors.length) loud([`Jev could not check ${r.errors.length} of ${r.files} file(s):`, ...r.errors.map((e) => `${e.skill}/${e.file}: ${e.error}`), 'Those skills are treated as flagged.'])
  // A file Jev couldn't check counts as flagged: unknown is not the same as safe.
  const needsReview = [...new Set([...jev.flagged, ...r.errors].map((x) => x.skill))].filter((n) => !entryOf[n].reviewed)
  if (needsReview.length) {
    failGates(`Jev flagged ${needsReview.join(', ')}. Nothing was written. Read the flagged files; if they're fine to publish, add reviewed: <YYYY-MM-DD> to a mirror.yml entry with the skill's name. Thresholds are uncalibrated.`)
  }
}

// 4. Guard: never overwrite a skill this script doesn't own.
for (const name of Object.keys(next)) {
  if (!prevLock.skills[name] && fs.existsSync(path.join(SKILLS_DIR, name))) die(`skills/${name} exists and is not mirrored; refusing to overwrite`)
}

// 5. Apply: removals, renames, copies.
const added = [], updated = [], removed = [], renamed = []
const renames = readJson(RENAMES, [])
for (const [name, prev] of Object.entries(prevLock.skills)) {
  if (next[name]) continue
  fs.rmSync(path.join(SKILLS_DIR, name), { recursive: true, force: true })
  const successor = Object.entries(next).find(([, s]) => s.renamedFrom === name || s.path === prev.path)?.[0]
  if (successor) {
    renamed.push(`${name} -> ${successor}`)
    renames.push({ from: name, to: successor, sourceCommit: commit, date: new Date().toISOString().slice(0, 10) })
  } else removed.push(name)
}
for (const [name, s] of Object.entries(next)) {
  const dest = path.join(SKILLS_DIR, name)
  if (!prevLock.skills[name]) added.push(name)
  else if (prevLock.skills[name].hash !== s.hash) updated.push(name)
  else continue
  fs.rmSync(dest, { recursive: true, force: true })
  fs.cpSync(path.join(stage, name), dest, { recursive: true })
}
fs.rmSync(stage, { recursive: true, force: true })
if (cleanupSource) fs.rmSync(sourceDir, { recursive: true, force: true })

const lock = { source: config.source, commit, skills: next }
writeJson(LOCK, lock)
if (renames.length || fs.existsSync(RENAMES)) writeJson(RENAMES, renames)
fs.mkdirSync(path.dirname(MARKETPLACE), { recursive: true })
writeJson(MARKETPLACE, marketplace(config, lock))

// 6. Final whole-tree scan of skills/ (catches anything already committed).
const treeHits = gitleaks(SKILLS_DIR, rules)
if (treeHits.length) {
  for (const h of treeHits) console.error(`  LEAK ${h.RuleID}  ${path.relative(ROOT, h.File)}:${h.StartLine}`)
  die(`${treeHits.length} finding(s) in skills/ after sync. Do not commit.`)
}

const summary = {
  source: `${config.source}@${commit}`, added, updated, removed, renamed,
  warnings: { selection: selection.warnings, unpublishedSkillMentions: unpublished },
  jev,
}
console.log(JSON.stringify(summary, null, 2))
if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `summary=${JSON.stringify(summary)}\n`)
