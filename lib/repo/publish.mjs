// The destinations after GitHub in the one push window (Change 25): Storybook to the repository's own GitHub Pages branch, and npm.
// They run from the pushed commit, never before it. Nothing here stores a credential: git and npm use the user's own sign-in.
import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, cpSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { git, BIG } from './git.mjs'
import { findStorybook, buildPackage } from './run.mjs'
import { packagesOf, cleanEnv } from './independent.mjs'
import { parseRepo } from '../import/repo.mjs'

export const bump = (v, kind = 'patch') => {
  const m = /^(\d+)\.(\d+)\.(\d+)(.*)$/.exec(String(v))
  if (!m) return null
  const [a, b, c] = [+m[1], +m[2], +m[3]]
  return kind === 'major' ? `${a + 1}.0.0` : kind === 'minor' ? `${a}.${b + 1}.0` : `${a}.${b}.${c + 1}`
}

/** Files that differ from GitHub: unsaved changes and commits not pushed yet. */
async function changedFiles(dir) {
  const out = new Set()
  for (const args of [['diff', '--name-only', 'HEAD'], ['log', '--name-only', '--format=', 'HEAD', '--not', '--remotes=origin']]) {
    try { (await git(dir, args)).split('\n').filter(Boolean).forEach((f) => out.add(f)) } catch {}
  }
  return [...out]
}

/** What the window offers: Storybook if the repository has one, and each publishable package with a proposed next version. */
export async function plan(dir) {
  const sb = findStorybook(dir)
  const remote = await git(dir, ['remote', 'get-url', 'origin']).then((s) => s.trim(), () => null)
  const repo = remote ? parseRepo(remote.replace(/\.git$/, '')) : null
  const changed = await changedFiles(dir)
  const all = packagesOf(dir).filter((p) => !p.private && p.version)
  const uses = (p) => Object.values({ ...p.json.dependencies, ...p.json.peerDependencies }).some((v) => String(v).startsWith('workspace:'))
  const packages = all.map((p) => ({ name: p.name, version: p.version, next: bump(p.version), changed: changed.some((f) => p.dir === '.' ? true : f.startsWith(`${p.dir}/`)), blocked: uses(p) ? 'Uses workspace: versions. Publish it with the repository’s own release tool.' : null }))
  return { storybook: sb ? { pkgDir: sb.pkgDir, url: repo ? `https://${repo.owner}.github.io/${repo.name}/` : null } : null, npm: { packages } }
}

/** Write the chosen versions, and move any exact reference to a renamed version in the other packages. Returns the files written. */
export function applyVersions(dir, picks) {
  const pkgs = packagesOf(dir)
  const wanted = new Map(picks.map((p) => [p.name, p]))
  const written = new Set()
  for (const pick of picks) if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(String(pick.version))) throw new Error(`${pick.version} isn’t a version number.`)
  for (const p of pkgs) {
    const json = JSON.parse(readFileSync(join(dir, p.file), 'utf8'))
    let dirty = false
    const pick = wanted.get(p.name)
    if (pick) {
      if (json.version !== pick.version) { json.version = pick.version; dirty = true }
    }
    for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
      for (const [name, range] of Object.entries(json[field] ?? {})) {
        const was = pkgs.find((q) => q.name === name)?.version
        const to = wanted.get(name)?.version
        if (to && was && range === was && range !== to) { json[field][name] = to; dirty = true }
      }
    }
    if (dirty) { writeFileSync(join(dir, p.file), `${JSON.stringify(json, null, 2)}\n`); written.add(p.file) }
  }
  return [...written]
}

const run = (cmd, args, opts) => new Promise((resolve, reject) => execFile(cmd, args, { maxBuffer: 5e7, ...opts }, (err, out, errOut) => err ? reject(new Error(String(errOut || err.message).trim().split('\n').slice(-4).join(' ').slice(0, 500))) : resolve(String(out))))

/** Build the static Storybook into `out`. */
async function buildStorybook(dir, out) {
  const sb = findStorybook(dir)
  if (!sb) throw new Error('This repository has no Storybook.')
  const bin = [join(dir, sb.pkgDir, 'node_modules/.bin/storybook'), join(dir, 'node_modules/.bin/storybook')].find(existsSync)
  if (!bin) throw new Error('Storybook isn’t installed here. Open a component and set up the preview first.')
  await run(bin, ['build', '--output-dir', out, '--quiet'], { cwd: join(dir, sb.pkgDir), env: cleanEnv(process.env), timeout: 1800000 })
}

/**
 * Build the static Storybook and put it on the repository's `gh-pages` branch, as an ordinary commit on top of what is there
 * (never forced). GitHub Pages serves that branch. `build(dir, out)` is replaceable for tests.
 */
export async function publishStorybook(dir, { build = buildStorybook, branch = 'gh-pages' } = {}) {
  const remote = (await git(dir, ['remote', 'get-url', 'origin'])).trim()
  const work = mkdtempSync(join(tmpdir(), 'alchemy-sb-'))
  try {
    const out = join(work, 'out'), site = join(work, 'site')
    await build(dir, out)
    if (!existsSync(out) || !readdirSync(out).length) throw new Error('Storybook built nothing.')
    const name = await git(dir, ['config', 'user.name']).then((s) => s.trim(), () => ''), email = await git(dir, ['config', 'user.email']).then((s) => s.trim(), () => '')
    const sha = (await git(dir, ['rev-parse', '--short', 'HEAD'])).trim()
    let existing = true
    try { await git(null, ['clone', '--quiet', '--depth', '1', '--branch', branch, '--single-branch', '--no-recurse-submodules', '--', remote, site], { timeout: 300000 }) } catch { existing = false }
    if (!existing) { await git(null, ['init', '-q', '-b', branch, site]); await git(site, ['remote', 'add', 'origin', remote]) }
    for (const f of readdirSync(site)) if (f !== '.git') rmSync(join(site, f), { recursive: true, force: true })
    cpSync(out, site, { recursive: true })
    writeFileSync(join(site, '.nojekyll'), '')
    await git(site, ['add', '-A'])
    if (!(await git(site, ['status', '--porcelain'])).trim()) return { published: false, same: true }
    await git(site, ['-c', `user.name=${name || 'Alchemy'}`, '-c', `user.email=${email || 'alchemy@localhost'}`, 'commit', '-q', '-m', `Storybook for ${sha}`])
    await git(site, [...BIG, 'push', '-q', 'origin', `HEAD:refs/heads/${branch}`], { timeout: 600000 })
    const repo = parseRepo(remote.replace(/\.git$/, ''))
    return { published: true, branch, url: repo ? `https://${repo.owner}.github.io/${repo.name}/` : null }
  } finally { rmSync(work, { recursive: true, force: true }) }
}

/** An unbuilt package would go to npm empty, and a version can't be taken back: its entry files must exist, unless a publish script builds them. */
const unbuilt = (dir, p) => {
  const j = p.json, builds = ['prepack', 'prepublishOnly', 'prepare', 'prepublish'].some((k) => j.scripts?.[k])
  const missing = [j.main, j.module, j.types, j.typings].filter((f) => typeof f === 'string' && !existsSync(join(dir, p.dir, f)))
  return !builds && missing.length ? missing[0] : null
}

/** Publish each package at its chosen version; one already on npm is skipped. Stops at the first failure. `npm(args, cwd)` is replaceable for tests. */
/** The chosen packages with a `build` script (and no publish hook that builds), the ones another chosen package uses first. */
export const toBuild = (pkgs, picks) => {
  const chosen = picks.map((k) => pkgs.find((q) => q.name === k.name)).filter(Boolean)
  const names = new Set(chosen.map((p) => p.name)), out = [], seen = new Set()
  const visit = (p) => {
    if (seen.has(p.name)) return
    seen.add(p.name)
    for (const d of Object.keys({ ...p.json.dependencies, ...p.json.devDependencies, ...p.json.peerDependencies })) if (names.has(d)) visit(chosen.find((q) => q.name === d))
    if (p.json.scripts?.build && !['prepack', 'prepublishOnly', 'prepare', 'prepublish'].some((k) => p.json.scripts?.[k])) out.push(p)
  }
  chosen.forEach(visit)
  return out
}

export async function publishNpm(dir, picks, { otp, build = (p) => buildPackage(dir, p.dir), npm = (args, cwd) => run('npm', args, { cwd, env: cleanEnv(process.env), timeout: 600000 }) } = {}) {
  const pkgs = packagesOf(dir)
  const done = [], skipped = []
  // What goes to npm is built from the files as they are now: each package's own build script runs first (dependencies first), unless its publish hooks build it.
  for (const p of toBuild(pkgs, picks)) {
    try { await build(p) } catch (e) { throw Object.assign(new Error(`${p.name}: ${String(e.message).slice(0, 300)}`), { done, skipped }) }
  }
  for (const pick of picks) {
    const p = pkgs.find((q) => q.name === pick.name)
    if (!p) throw new Error(`${pick.name} isn’t in this repository.`)
    const gone = unbuilt(dir, p)
    if (gone) throw Object.assign(new Error(`${p.name} isn’t built: ${gone} is missing. Build the packages, then try again.`), { done, skipped })
    if (await npm(['view', `${p.name}@${pick.version}`, 'version'], join(dir, p.dir)).then((s) => !!s.trim(), () => false)) { skipped.push(`${p.name}@${pick.version}`); continue }
    const args = ['publish', ...(p.name.startsWith('@') && !p.json.publishConfig?.access ? ['--access', 'public'] : []), ...(otp && /^\d{6,8}$/.test(otp) ? ['--otp', otp] : [])]
    try { await npm(args, join(dir, p.dir)) } catch (e) { throw Object.assign(new Error(/EOTP|one-time/i.test(e.message) ? 'npm needs a one-time code. Enter it and try again.' : `${p.name}: ${e.message}`), { done, skipped }) }
    done.push(`${p.name}@${pick.version}`)
  }
  return { done, skipped }
}

/**
 * After GitHub: Storybook, then npm, each from the pushed commit. Stops at the first failure and leaves later steps `waiting`;
 * steps already `done` are never run again, so "Try the rest" only does what is left. Nothing already published is undone.
 */
export async function runRest(job, dir, { storybook = publishStorybook, npm = publishNpm } = {}) {
  try {
    for (const step of job.steps.slice(1)) {
      if (step.state === 'done') continue
      step.state = 'running'; delete step.error
      try {
        step.result = step.id === 'storybook' ? await storybook(dir) : await npm(dir, job.want.npm, { otp: job.otp })
        step.state = 'done'
      } catch (e) { step.state = 'failed'; step.error = String(e.message).slice(0, 400); break }
    }
  } finally { job.state = 'done'; job.otp = '' }
}
