// node --test scripts/  (needs gitleaks on PATH or GITLEAKS_BIN, and MIRROR_GITLEAKS_RULES)
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const RULES = process.env.MIRROR_GITLEAKS_RULES
// The planted value comes from the rules file (kept outside this public repo), so no internal ID is committed here.
const PLANT = RULES && fs.readFileSync(RULES, 'utf8').match(/id = "sanity-internal-project"[\s\S]*?\\b\(([^|)]+)/)?.[1]
// Built at runtime so this public file doesn't trip the same scanner it tests.
const DOMAIN = ['sanity', 'io'].join('.')
const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, ...a], { encoding: 'utf8' })

function skill(dir, name, body = 'Plain content.', owners = true) {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: Test skill ${name}.\n${owners ? `owner: Someone <someone@${DOMAIN}>\nowners:\n  - Other <other@${DOMAIN}>\n` : ''}---\n\n# ${name}\n\n${body}\n`)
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

function fixture() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mirror-test-'))
  const src = path.join(tmp, 'src'); const dst = path.join(tmp, 'dst')
  skill(path.join(src, 'rnd/skills/alpha'), 'alpha')
  skill(path.join(src, 'rnd/skills/beta'), 'beta')
  git(tmp, 'init', '-q', src)
  git(src, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'add', '.')
  git(src, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'init')
  fs.mkdirSync(path.join(dst, 'scripts'), { recursive: true })
  fs.cpSync(path.join(REPO, 'scripts/sync-mirror.mjs'), path.join(dst, 'scripts/sync-mirror.mjs'))
  fs.cpSync(path.join(REPO, 'scripts/lib'), path.join(dst, 'scripts/lib'), { recursive: true })
  fs.cpSync(path.join(REPO, '.github'), path.join(dst, '.github'), { recursive: true })
  skill(path.join(dst, 'skills/blog-skill'), 'blog-skill', 'Plain content.', false)
  const config = (entries, extra = {}) => {
    setFlags(src, entries, (...a) => git(src, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a))
    const over = Object.entries(extra).map(([p, lines]) => `  - path: ${p}\n${lines}`).join('')
    fs.writeFileSync(path.join(dst, 'mirror.yml'), `source: test/src\nref: main\ncategories:\n  rnd-eng:\n    description: Test\nskills:\n${over}`)
  }
  fs.writeFileSync(path.join(tmp, 'names.txt'), 'blorp\n')
  const run = () => spawnSync('node', ['scripts/sync-mirror.mjs', '--source-dir', src, '--rules', RULES, '--private-names', path.join(tmp, 'names.txt')], { cwd: dst, encoding: 'utf8', env: { ...process.env, OPENROUTER_API_KEY: '', MIRROR_GITHUB_API: 'http://127.0.0.1:9' } })
  const commit = (msg) => { git(src, 'add', '-A'); git(src, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', msg) }
  return { tmp, src, dst, config, run, commit }
}

test('mirrors allowlisted skills and strips owner emails', { skip: !RULES }, () => {
  const f = fixture()
  f.config(['rnd/skills/alpha'])
  const r = f.run()
  assert.equal(r.status, 0, r.stderr)
  const md = fs.readFileSync(path.join(f.dst, 'skills/alpha/SKILL.md'), 'utf8')
  assert.doesNotMatch(md, /owner|@sanity\.io/)
  assert.ok(!fs.existsSync(path.join(f.dst, 'skills/beta')))
  const mp = JSON.parse(fs.readFileSync(path.join(f.dst, '.claude-plugin/marketplace.json'), 'utf8'))
  assert.deepEqual(mp.plugins.map((p) => [p.name, p.skills]), [['blog', ['./skills/blog-skill']], ['rnd-eng', ['./skills/alpha']]])
})

test('a planted internal project id blocks the run and writes nothing', { skip: !RULES }, () => {
  assert.ok(PLANT, 'could not read a project id from the rules file')
  const f = fixture()
  f.config(['rnd/skills/alpha'])
  assert.equal(f.run().status, 0)
  const before = fs.readFileSync(path.join(f.dst, 'skills/alpha/SKILL.md'), 'utf8')
  const lockBefore = fs.readFileSync(path.join(f.dst, 'mirror-lock.json'), 'utf8')
  skill(path.join(f.src, 'rnd/skills/alpha'), 'alpha', `See project ${PLANT} for details.`)
  f.commit('plant')
  f.config(['rnd/skills/alpha'])
  const r = f.run()
  assert.equal(r.status, 1)
  assert.match(r.stderr, /LEAK sanity-internal-project/)
  assert.equal(fs.readFileSync(path.join(f.dst, 'skills/alpha/SKILL.md'), 'utf8'), before)
  assert.equal(fs.readFileSync(path.join(f.dst, 'mirror-lock.json'), 'utf8'), lockBefore)
})

test('removes skills that leave the allowlist and leaves blog skills alone', { skip: !RULES }, () => {
  const f = fixture()
  f.config(['rnd/skills/alpha', 'rnd/skills/beta'])
  assert.equal(f.run().status, 0)
  f.config(['rnd/skills/alpha'])
  const r = f.run()
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(JSON.parse(r.stdout).removed, ['beta'])
  assert.ok(!fs.existsSync(path.join(f.dst, 'skills/beta')))
  assert.ok(fs.existsSync(path.join(f.dst, 'skills/blog-skill/SKILL.md')))
})

test('a renamed skill at a new path is recorded when mirror.yml is updated in the same change', { skip: !RULES }, () => {
  // Rename = the frontmatter name and folder change; mirror.yml gets the new path.
  // Detected through the source path history: old lock path no longer exists, new path is allowlisted with `renamedFrom`.
  const f = fixture()
  f.config(['rnd/skills/alpha'])
  assert.equal(f.run().status, 0)
  fs.rmSync(path.join(f.src, 'rnd/skills/alpha'), { recursive: true })
  skill(path.join(f.src, 'rnd/skills/gamma'), 'gamma')
  f.commit('rename alpha -> gamma')
  f.config(['rnd/skills/gamma'], { 'rnd/skills/gamma': '    renamedFrom: alpha\n' })
  const r = f.run()
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(JSON.parse(r.stdout).renamed, ['alpha -> gamma'])
  const renames = JSON.parse(fs.readFileSync(path.join(f.dst, 'renames.json'), 'utf8'))
  assert.equal(renames[0].from, 'alpha'); assert.equal(renames[0].to, 'gamma')
  assert.ok(!fs.existsSync(path.join(f.dst, 'skills/alpha')))
})

test('refuses to overwrite a non-mirrored skill with the same name', { skip: !RULES }, () => {
  const f = fixture()
  skill(path.join(f.src, 'rnd/skills/blog-skill'), 'blog-skill')
  f.commit('clash')
  f.config(['rnd/skills/blog-skill'])
  const r = f.run()
  assert.equal(r.status, 1)
  assert.match(r.stderr, /refusing to overwrite/)
})
