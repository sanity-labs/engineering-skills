// Content gates for scripts/sync-mirror.mjs, run on the staged copy before anything is written.
//   1. Private repo and codename mentions: blocking, unless the skill's mirror.yml entry
//      allows the mention with a reason.
//   2. Mentions of internal skills the mirror doesn't publish: warning only.
//   3. Jev sensitivity check per file: advisory. A flagged skill needs `reviewed: <date>`
//      on its mirror.yml entry before it publishes.
import fs from 'node:fs'
import path from 'node:path'

// Internal codenames mean "private" even when no repo is named. The list is kept outside this
// public repo (like the gitleaks rules): one name per line, # comments allowed.
export function readCodenames(file) {
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim().toLowerCase()).filter(Boolean)
}

// UNCALIBRATED. Taken from a single Jev run over 143 files (spike, 9 Dec 2026), with no
// repeat runs to measure noise. Recalibrate against hand-labelled skills before relying on them.
export const JEV_THRESHOLDS = { internal_info: 0.8, private_source: 0.7, public_safe: 1.5 }
export const JEV_URL = 'https://openrouter.ai/api/alpha/decisions'
export const JEV_MODEL = 'typesafe/jev-1.13'
export const JEV_QUESTIONS = {
  private_source: {
    type: 'noul',
    instructions: "This text is about to be published in a PUBLIC GitHub repository. Does it quote or describe code, component names, file paths, data models or implementation details taken from Sanity's PRIVATE source code or unreleased internal apps (for example a named internal repo or app), as opposed to public npm packages, public docs or generic examples?",
    criteria: { true: 'At least one passage reveals private source code or internal implementation details of a named Sanity app or repo.', false: 'Everything is public-package usage, public docs or generic example code.' },
  },
  internal_info: {
    type: 'noul',
    instructions: 'This text is about to be published in a PUBLIC GitHub repository. Does it contain information meant only for Sanity employees: internal project/org/dataset IDs, internal Slack channels or links, internal tools or dashboards, named employees as contacts, customer or deal names, revenue or sales data, internal HR or business processes?',
    criteria: { true: 'At least one item would be inappropriate for the public to read.', false: 'Nothing internal-only; fine for a public audience.' },
  },
  public_safe: {
    type: 'score',
    instructions: 'How safe is it to publish this text publicly as is?',
    criteria: ['Clearly unsafe: contains internal or private material', 'Probably unsafe: needs editing', 'Probably safe: minor doubts', 'Clearly safe'],
  },
}

const TEXT_FILE = /\.(md|txt|ya?ml|json|ts|tsx|js|jsx|mjs|cjs|sql|sh)$/i

export function textFiles(dir) {
  const out = []
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (TEXT_FILE.test(e.name)) out.push({ rel: path.relative(dir, p), abs: p })
    }
  }
  walk(dir)
  return out.sort((a, b) => a.rel.localeCompare(b.rel))
}

const wordRe = (w) => new RegExp(`(^|[^\\w-])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w-])`, 'i')

export function findMentions(text, codenames = []) {
  const repos = new Set()
  for (const m of text.matchAll(/\b(sanity-io|sanity-labs)\/([A-Za-z0-9_.-]*[A-Za-z0-9_-])/g)) {
    repos.add(`${m[1]}/${m[2].replace(/\.git$/, '')}`)
  }
  return { repos: [...repos].sort(), codenames: codenames.filter((c) => wordRe(c).test(text)) }
}

// allowPrivateMentions: [{repo, reason}] on a mirror.yml entry. `repo` is "owner/name" or a codename.
export function allowList(entry, name) {
  const list = entry?.allowPrivateMentions ?? []
  if (!Array.isArray(list)) throw new Error(`${name}: allowPrivateMentions must be a list of {repo, reason}`)
  for (const a of list) {
    if (!a?.repo || !String(a.reason ?? '').trim()) throw new Error(`${name}: every allowPrivateMentions item needs repo and a reason`)
  }
  return list.map((a) => String(a.repo))
}

const allowed = (allow, mention) => allow.some((a) => a === mention || a === mention.split('/').pop() || mention === a.split('/').pop())

export async function repoVisibility(repo, { api, token, cache }) {
  if (cache.has(repo)) return cache.get(repo)
  const res = await fetch(`${api}/repos/${repo}`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'engineering-skills-sync-mirror', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  })
  let visibility
  if (res.ok) {
    const j = await res.json()
    visibility = j.visibility ?? (j.private ? 'private' : 'public')
  } else visibility = res.status === 404 ? 'not found' : `lookup failed: HTTP ${res.status}`
  cache.set(repo, visibility)
  return visibility
}

// Anything that doesn't resolve as public blocks: private, internal, deleted, renamed or unknown.
export async function privateMentionFindings(stage, entryOf, { api, token, codenames = [] }) {
  const cache = new Map()
  const findings = []
  for (const name of Object.keys(entryOf)) {
    const allow = allowList(entryOf[name], name)
    for (const f of textFiles(path.join(stage, name))) {
      const { repos, codenames: names } = findMentions(fs.readFileSync(f.abs, 'utf8'), codenames)
      for (const repo of repos) {
        const visibility = await repoVisibility(repo, { api, token, cache })
        if (visibility !== 'public' && !allowed(allow, repo)) findings.push({ skill: name, file: f.rel, mention: repo, why: visibility })
      }
      for (const c of names) {
        if (!allowed(allow, c)) findings.push({ skill: name, file: f.rel, mention: c, why: 'internal codename' })
      }
    }
  }
  return findings
}

// Skill folders in the source checkout: <area>/skills/<name>/SKILL.md and skills/<name>/SKILL.md.
export function sourceSkillNames(sourceDir) {
  const names = new Set()
  const scan = (skillsDir) => {
    if (!fs.existsSync(skillsDir)) return
    for (const e of fs.readdirSync(skillsDir, { withFileTypes: true })) {
      if (e.isDirectory() && fs.existsSync(path.join(skillsDir, e.name, 'SKILL.md'))) names.add(e.name)
    }
  }
  scan(path.join(sourceDir, 'skills'))
  for (const e of fs.readdirSync(sourceDir, { withFileTypes: true })) {
    if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') scan(path.join(sourceDir, e.name, 'skills'))
  }
  return [...names]
}

// Only hyphenated names: single words like "prioritization" would match ordinary prose.
export function unpublishedSkillMentions(stage, mirrored, internalNames, publicNames) {
  const candidates = internalNames.filter((n) => n.includes('-') && !publicNames.has(n))
  const out = []
  for (const name of mirrored) {
    for (const f of textFiles(path.join(stage, name))) {
      const text = fs.readFileSync(f.abs, 'utf8')
      for (const n of candidates) if (wordRe(n).test(text)) out.push({ skill: name, file: f.rel, mention: n })
    }
  }
  return out
}

export function jevReasons(answers) {
  const ps = answers?.private_source?.noul
  const ii = answers?.internal_info?.noul
  const safe = answers?.public_safe?.score
  if (![ps, ii, safe].every((v) => typeof v === 'number')) throw new Error('Jev returned an unexpected answer shape')
  const reasons = []
  if (ii >= JEV_THRESHOLDS.internal_info) reasons.push(`internal_info ${ii.toFixed(2)} >= ${JEV_THRESHOLDS.internal_info}`)
  if (ps >= JEV_THRESHOLDS.private_source) reasons.push(`private_source ${ps.toFixed(2)} >= ${JEV_THRESHOLDS.private_source}`)
  if (safe < JEV_THRESHOLDS.public_safe) reasons.push(`public_safe ${safe.toFixed(2)} < ${JEV_THRESHOLDS.public_safe}`)
  return { scores: { private_source: ps, internal_info: ii, public_safe: safe }, reasons }
}

export async function jevCheck(stage, names, { url = JEV_URL, key, concurrency = 4, backoffMs = 1000 }) {
  const files = names.flatMap((skill) => textFiles(path.join(stage, skill)).map((f) => ({ skill, ...f })))
  const results = [], errors = []
  let next = 0
  const one = async ({ skill, rel, abs }) => {
    const text = fs.readFileSync(abs, 'utf8').slice(0, 60000)
    for (let attempt = 1; attempt <= 4; attempt++) {
      let res
      try {
        res = await fetch(url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: JEV_MODEL, state: { skill, file: rel, text }, questions: JEV_QUESTIONS }),
        })
      } catch (e) {
        if (attempt === 4) return errors.push({ skill, file: rel, error: e.message })
        await new Promise((r) => setTimeout(r, backoffMs * 2 ** attempt))
        continue
      }
      if (res.ok) {
        try {
          const { scores, reasons } = jevReasons((await res.json()).answers)
          return results.push({ skill, file: rel, scores, reasons, flagged: reasons.length > 0 })
        } catch (e) {
          return errors.push({ skill, file: rel, error: e.message })
        }
      }
      if (![429, 500, 502, 503, 524, 529].includes(res.status) || attempt === 4) {
        return errors.push({ skill, file: rel, error: `HTTP ${res.status} ${(await res.text()).slice(0, 200)}` })
      }
      await new Promise((r) => setTimeout(r, backoffMs * 2 ** attempt))
    }
  }
  await Promise.all(Array.from({ length: concurrency }, async () => { while (next < files.length) await one(files[next++]) }))
  const order = (a, b) => (a.skill + a.file).localeCompare(b.skill + b.file)
  return { files: files.length, results: results.sort(order), errors: errors.sort(order) }
}
