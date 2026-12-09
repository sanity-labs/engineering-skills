// Sync the skills a repo subscribes to in .github/skills.yml.
// Writes .agents/skills (canonical), .claude/skills (symlinks, via the skills CLI)
// and .cursor/skills (real copies). Skills from other lock sources are left alone.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseYaml } from './lib/yaml-lite.mjs'
import { desiredSkills, mentions, normalizeConfig, plan, prBody } from './lib/plan.mjs'

const cwd = process.cwd()
const configPath = process.env.SKILLS_CONFIG || '.github/skills.yml'
const cliVersion = process.env.SKILLS_CLI_VERSION || '1.10.1'
const out = (k, v) => process.env.GITHUB_OUTPUT && fs.appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`)
const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], ...opts })
const readJson = (f, fb) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : fb)

const config = normalizeConfig(parseYaml(fs.readFileSync(configPath, 'utf8')))
const url = `https://github.com/${config.repo}.git`

// Resolve the ref to a full commit SHA. The CLI misreads refs that contain "/" and short SHAs.
let sha = /^[0-9a-f]{40}$/.test(config.ref) ? config.ref : null
if (!sha) {
  const ls = sh('git', ['ls-remote', url, config.ref, `refs/heads/${config.ref}`, `refs/tags/${config.ref}`]).trim().split('\n').filter(Boolean)
  const peeled = ls.find((l) => l.endsWith('^{}')) ?? ls[0]
  if (!peeled) throw new Error(`ref "${config.ref}" not found in ${config.repo}`)
  sha = peeled.split('\t')[0]
}

const src = fs.mkdtempSync(path.join(os.tmpdir(), 'skills-src-'))
sh('git', ['init', '-q', src])
sh('git', ['-C', src, 'fetch', '-q', '--depth', '1', url, sha])
sh('git', ['-C', src, 'checkout', '-q', 'FETCH_HEAD'])
const marketplace = readJson(path.join(src, '.claude-plugin/marketplace.json'), null)
if (!marketplace) throw new Error(`${config.repo}@${sha} has no .claude-plugin/marketplace.json`)
const renames = readJson(path.join(src, 'renames.json'), [])
fs.rmSync(src, { recursive: true, force: true })

const desired = desiredSkills(config, marketplace)
const lockFile = path.join(cwd, 'skills-lock.json')
const before = readJson(lockFile, { version: 2, skills: {} })
const p = plan({ lock: before, repo: config.repo, desired, renames })
console.log(`source ${config.repo}@${sha}`)
console.log(`subscribe: ${desired.join(', ') || '(none)'}`)

const cli = (...args) => sh('npx', ['-y', `skills@${cliVersion}`, ...args], { stdio: ['ignore', 'inherit', 'inherit'] })
if (p.uninstall.length) cli('remove', ...p.uninstall, '-y')
for (const n of p.uninstall) fs.rmSync(path.join(cwd, '.cursor/skills', n), { recursive: true, force: true })
if (p.install.length) cli('add', `${config.repo}@${sha}`, '--skill', ...p.install, '-a', 'claude-code', 'codex', '-y')
for (const n of p.install) {
  const from = path.join(cwd, '.agents/skills', n)
  const to = path.join(cwd, '.cursor/skills', n)
  fs.rmSync(to, { recursive: true, force: true })
  fs.mkdirSync(path.dirname(to), { recursive: true })
  fs.cpSync(from, to, { recursive: true, dereference: true })
}

const after = readJson(lockFile, { version: 2, skills: {} })
const added = p.install.filter((n) => !before.skills?.[n] && !p.renamed.some((r) => r.to === n))
const updated = p.install.filter((n) => before.skills?.[n] && before.skills[n].computedHash !== after.skills?.[n]?.computedHash)

// Instruction files that still mention renamed or removed skills.
const gone = [...p.removed, ...p.renamed.map((r) => r.from)]
let agentMentions = []
if (gone.length) {
  const files = sh('git', ['ls-files', '--', '*AGENTS.md', '*CLAUDE.md', '*.cursorrules', '.github/copilot-instructions.md', '.cursor/rules/*']).split('\n').filter(Boolean)
    .filter((f) => !/^\.(agents|claude|cursor)\/skills\//.test(f))
    .map((f) => ({ path: f, text: fs.readFileSync(f, 'utf8') }))
  agentMentions = mentions(files, gone)
}

const changed = sh('git', ['status', '--porcelain', '--', '.agents/skills', '.claude/skills', '.cursor/skills', 'skills-lock.json']).trim() !== ''
const counts = [added.length && `${added.length} added`, updated.length && `${updated.length} updated`, p.renamed.length && `${p.renamed.length} renamed`, p.removed.length && `${p.removed.length} removed`].filter(Boolean)
const title = `chore(skills): sync from ${config.repo}${counts.length ? ` (${counts.join(', ')})` : ''}`
const body = prBody({ source: config.repo, sha, added, updated, removed: p.removed, renamed: p.renamed, clash: p.clash, agentMentions })
const bodyFile = path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'skills-sync-pr.md')
fs.writeFileSync(bodyFile, body)
console.log(`\n${title}\n\n${body}`)
out('changed', String(changed))
out('title', title)
out('body-file', bodyFile)
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${title}\n\n${body}`)
