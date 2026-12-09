// node --test scripts/mirror-gates.test.mjs  (needs gitleaks on PATH or GITLEAKS_BIN, and MIRROR_GITLEAKS_RULES)
// GitHub and Jev are stubbed with local HTTP servers; nothing leaves the machine.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { findMentions, jevReasons, unpublishedSkillMentions } from './lib/mirror-gates.mjs'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const RULES = process.env.MIRROR_GITLEAKS_RULES
const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { encoding: 'utf8' })

function skill(dir, name, body) {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: Test skill ${name}.\n---\n\n# ${name}\n\n${body}\n`)
}

// Stub GitHub (repo visibility) and Jev (scores by file content).
async function stubs({ visibility = {}, jev = () => ({ private_source: 0.1, internal_info: 0.1, public_safe: 2.8 }) } = {}) {
  const calls = { github: [], jev: [] }
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      const send = (status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)) }
      if (req.url.startsWith('/repos/')) {
        const repo = req.url.slice('/repos/'.length)
        calls.github.push(repo)
        const v = visibility[repo]
        return v ? send(200, { visibility: v, private: v !== 'public' }) : send(404, { message: 'Not Found' })
      }
      if (req.url === '/decisions') {
        const { state } = JSON.parse(body)
        calls.jev.push(`${state.skill}/${state.file}`)
        const out = jev(state)
        if (out.status) return send(out.status, { error: 'stub' })
        return send(200, { answers: {
          private_source: { type: 'noul', noul: out.private_source },
          internal_info: { type: 'noul', noul: out.internal_info },
          public_safe: { type: 'score', score: out.public_safe },
        } })
      }
      send(404, {})
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${server.address().port}`
  return { calls, api: base, jevUrl: `${base}/decisions`, close: () => new Promise((r) => server.close(r)) }
}


// Flag-driven selection: config() marks the listed skills publicMirror + shareable in the
// source (and unmarks the rest), commits, and writes the overrides to mirror.yml.
function setFlags(src, paths, gitc) {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.name === '.git' ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : e.name === 'SKILL.md' ? [path.join(d, e.name)] : [])
  for (const file of walk(src)) {
    const rel = path.relative(src, path.dirname(file)).split(path.sep).join('/')
    let md = fs.readFileSync(file, 'utf8').replace(/^(visibility|publicMirror|publicCategory):.*\n/gm, '')
    if (paths.includes(rel)) md = md.replace(/^(---\n[\s\S]*?)^---\n/m, '$1visibility: shareable\npublicMirror: true\npublicCategory: rnd-eng\n---\n')
    fs.writeFileSync(file, md)
  }
  gitc('add', '-A')
  try { gitc('commit', '-qm', 'flags') } catch {}
}

function fixture(sources) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gates-test-'))
  const src = path.join(tmp, 'src'); const dst = path.join(tmp, 'dst')
  for (const [rel, body] of Object.entries(sources)) skill(path.join(src, rel), path.basename(rel), body)
  git(tmp, 'init', '-q', src); git(src, 'add', '.'); git(src, 'commit', '-qm', 'init')
  fs.mkdirSync(path.join(dst, 'scripts'), { recursive: true })
  fs.cpSync(path.join(REPO, 'scripts/sync-mirror.mjs'), path.join(dst, 'scripts/sync-mirror.mjs'))
  fs.cpSync(path.join(REPO, 'scripts/lib'), path.join(dst, 'scripts/lib'), { recursive: true })
  fs.cpSync(path.join(REPO, '.github'), path.join(dst, '.github'), { recursive: true })
  // entries: [path, extra yaml lines for that entry]
  const config = (entries) => {
    setFlags(src, entries.map(([p]) => p), (...a) => git(src, ...a))
    fs.writeFileSync(path.join(dst, 'mirror.yml'),
      `source: test/src\nref: main\ncategories:\n  rnd-eng:\n    description: Test\nskills:\n${entries.filter(([, extra]) => extra).map(([p, extra]) => `  - path: ${p}\n${extra}`).join('')}`)
  }
  // Async: the stub servers live in this process, so the child must not block it.
  fs.writeFileSync(path.join(tmp, 'names.txt'), '# test codenames\nzorb\nblorp\n')
  const run = (s, env = {}) => new Promise((resolve) => {
    const child = spawn('node', ['scripts/sync-mirror.mjs', '--source-dir', src, '--rules', RULES, '--private-names', path.join(tmp, 'names.txt')], {
      cwd: dst,
      env: { ...process.env, OPENROUTER_API_KEY: '', GITHUB_TOKEN: '', MIRROR_GITHUB_API: s.api, MIRROR_JEV_URL: s.jevUrl, ...env },
    })
    let stdout = '', stderr = ''
    child.stdout.on('data', (d) => (stdout += d)); child.stderr.on('data', (d) => (stderr += d))
    child.on('close', (status) => resolve({ status, stdout, stderr }))
  })
  const written = (name) => fs.existsSync(path.join(dst, 'skills', name))
  return { dst, config, run, written }
}

const opts = { skip: !RULES }

test('finds repo mentions and codenames as whole words', () => {
  const m = findMentions('See sanity-io/zorb and sanity-labs/thing.git, plus Blorp. Not blorps, not quux-template-ish.', ['zorb', 'blorp', 'quux'])
  assert.deepEqual(m.repos, ['sanity-io/zorb', 'sanity-labs/thing'])
  assert.deepEqual(m.codenames, ['zorb', 'blorp'])
})

test('flags Jev scores at the thresholds', () => {
  assert.deepEqual(jevReasons({ private_source: { noul: 0.1 }, internal_info: { noul: 0.1 }, public_safe: { score: 2.9 } }).reasons, [])
  assert.equal(jevReasons({ private_source: { noul: 0.7 }, internal_info: { noul: 0.8 }, public_safe: { score: 1.49 } }).reasons.length, 3)
  assert.throws(() => jevReasons({}), /unexpected answer shape/)
})

test('a private repo mention blocks the run and writes nothing', opts, async () => {
  const s = await stubs({ visibility: { 'sanity-io/secret': 'private', 'sanity-io/sanity': 'public' } })
  const f = fixture({ 'rnd/skills/alpha': 'Uses sanity-io/sanity and copies from sanity-io/secret.' })
  f.config([['rnd/skills/alpha']])
  const r = await f.run(s)
  await s.close()
  assert.equal(r.status, 1)
  assert.match(r.stderr, /PRIVATE alpha\/SKILL\.md: sanity-io\/secret \(private\)/)
  assert.doesNotMatch(r.stderr, /sanity-io\/sanity \(/)
  assert.ok(!f.written('alpha'))
  assert.ok(!fs.existsSync(path.join(f.dst, 'mirror-lock.json')))
})

test('repos that do not resolve block too', opts, async () => {
  const s = await stubs()
  const f = fixture({ 'rnd/skills/alpha': 'Clone sanity-io/gone first.' })
  f.config([['rnd/skills/alpha']])
  const r = await f.run(s)
  await s.close()
  assert.equal(r.status, 1)
  assert.match(r.stderr, /sanity-io\/gone \(not found\)/)
})

test('an internal codename blocks without any repo name', opts, async () => {
  const s = await stubs()
  const f = fixture({ 'rnd/skills/alpha': 'This is how Zorb patches the cache.' })
  f.config([['rnd/skills/alpha']])
  const r = await f.run(s)
  await s.close()
  assert.equal(r.status, 1)
  assert.match(r.stderr, /zorb \(internal codename\)/)
})

test('allowPrivateMentions with a reason lets a mention through; without a reason it fails', opts, async () => {
  const s = await stubs({ visibility: { 'sanity-io/secret': 'private' } })
  const f = fixture({ 'rnd/skills/alpha': 'Ask for access to sanity-io/secret.' })
  f.config([['rnd/skills/alpha', '    allowPrivateMentions:\n      - repo: sanity-io/secret\n']])
  let r = await f.run(s)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /needs repo and a reason/)
  f.config([['rnd/skills/alpha', '    allowPrivateMentions:\n      - repo: sanity-io/secret\n        reason: Named as a place to request access, no code from it\n']])
  r = await f.run(s)
  await s.close()
  assert.equal(r.status, 0, r.stderr)
  assert.ok(f.written('alpha'))
})

test('mentions of unpublished internal skills warn but do not block', opts, async () => {
  const s = await stubs()
  const f = fixture({ 'rnd/skills/alpha': 'Pair this with async-ux-patterns.', 'rnd/skills/async-ux-patterns': 'Internal.' })
  f.config([['rnd/skills/alpha']])
  const r = await f.run(s)
  await s.close()
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stderr, /WARN alpha\/SKILL\.md mentions async-ux-patterns/)
  assert.deepEqual(JSON.parse(r.stdout).warnings.unpublishedSkillMentions, [{ skill: 'alpha', file: 'SKILL.md', mention: 'async-ux-patterns' }])
})

test('without OPENROUTER_API_KEY, Jev is skipped loudly', opts, async () => {
  const s = await stubs()
  const f = fixture({ 'rnd/skills/alpha': 'Plain.' })
  f.config([['rnd/skills/alpha']])
  const r = await f.run(s)
  await s.close()
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stderr, /!! Jev sensitivity check SKIPPED: OPENROUTER_API_KEY is not set\./)
  assert.equal(JSON.parse(r.stdout).jev.status, 'skipped')
  assert.equal(s.calls.jev.length, 0)
})

test('a Jev flag blocks until the entry is marked reviewed', opts, async () => {
  const s = await stubs({ jev: (st) => (st.text.includes('dashboard') ? { private_source: 0.2, internal_info: 0.95, public_safe: 0.9 } : { private_source: 0.1, internal_info: 0.1, public_safe: 2.9 }) })
  const f = fixture({ 'rnd/skills/alpha': 'Open the team dashboard.', 'rnd/skills/beta': 'Plain.' })
  f.config([['rnd/skills/alpha'], ['rnd/skills/beta']])
  let r = await f.run(s, { OPENROUTER_API_KEY: 'stub' })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /JEV alpha\/SKILL\.md: internal_info 0\.95 >= 0\.8, public_safe 0\.90 < 1\.5/)
  assert.match(r.stderr, /Jev flagged alpha\. Nothing was written/)
  assert.ok(!f.written('alpha') && !f.written('beta'))

  f.config([['rnd/skills/alpha', '    reviewed: 2026-12-09\n'], ['rnd/skills/beta']])
  r = await f.run(s, { OPENROUTER_API_KEY: 'stub' })
  await s.close()
  assert.equal(r.status, 0, r.stderr)
  const summary = JSON.parse(r.stdout)
  assert.equal(summary.jev.status, 'ran')
  assert.deepEqual(summary.jev.flagged.map((x) => x.skill), ['alpha'])
  assert.ok(f.written('alpha') && f.written('beta'))
})

test('a file Jev cannot check counts as flagged', opts, async () => {
  const s = await stubs({ jev: () => ({ status: 400 }) })
  const f = fixture({ 'rnd/skills/alpha': 'Plain.' })
  f.config([['rnd/skills/alpha']])
  const r = await f.run(s, { OPENROUTER_API_KEY: 'stub' })
  await s.close()
  assert.equal(r.status, 1)
  assert.match(r.stderr, /Jev could not check 1 of 1 file/)
  assert.match(r.stderr, /Jev flagged alpha/)
})

test('unpublished-skill check ignores single words and published names', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gates-unit-'))
  skill(path.join(tmp, 'alpha'), 'alpha', 'Use prioritization, product-copy and starter-kit-accelerator.')
  const hits = unpublishedSkillMentions(tmp, ['alpha'], ['prioritization', 'product-copy', 'starter-kit-accelerator'], new Set(['alpha', 'product-copy']))
  assert.deepEqual(hits.map((h) => h.mention), ['starter-kit-accelerator'])
})
