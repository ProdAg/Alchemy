// Make a working copy independent of where it was imported from (Change 25, "Create new code base").
// Names come from the repository's own package.json files, never from a fixed list: every workspace package gets a name under a new scope,
// every reference to the old names is rewritten, and packages the original's organisation published on npm are copied in as workspace
// packages. Everything is an ordinary uncommitted change (shown in Changes, undone with git checkout). Nothing is installed or run here.
import { rewriteImports, isSource, reaches } from './own-imports.mjs'
import { execFileSync, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync, cpSync, rmSync, mkdtempSync, copyFileSync, symlinkSync, unlinkSync, realpathSync } from 'node:fs'
import { join, dirname, relative, sep } from 'node:path'
import { tmpdir } from 'node:os'

const LOCK = /(^|\/)(yarn\.lock|package-lock\.json|pnpm-lock\.yaml|npm-shrinkwrap\.json)$/
const TEXT = /\.(json|jsonc|[cm]?[jt]sx?|mdx?|scss|sass|css|less|ya?ml|html?|txt|toml|cjs|sh|svg|rc)$|(^|\/)(\.[\w.-]+rc|\.npmrc|\.nvmrc|[A-Z][A-Z_]+)$/
const MAX = 1_000_000
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')

export const tracked = (dir) => execFileSync('git', ['-C', dir, 'ls-files', '-z'], { maxBuffer: 5e7 }).toString().split('\0').filter((f) => f && existsSync(join(dir, f)))
const readJson = (dir, f) => { try { return JSON.parse(readFileSync(join(dir, f), 'utf8')) } catch { return null } }
const regularText = (dir, f) => { try { const s = lstatSync(join(dir, f)); return s.isFile() && s.size <= MAX } catch { return false } }

/** The repository's own packages (every tracked package.json with a name) and the names its packages ask for. */
export function packagesOf(dir, files = tracked(dir)) {
  const pkgs = []
  for (const f of files.filter((x) => /(^|\/)package\.json$/.test(x) && !/(^|\/)node_modules\//.test(x))) {
    const j = readJson(dir, f)
    if (j && typeof j.name === 'string' && j.name) pkgs.push({ file: f, dir: dirname(f), name: j.name, version: j.version ?? null, private: !!j.private, json: j })
  }
  return pkgs
}

const DEPS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

/** What would change, without changing anything. `scope` is the new scope without the @. */
export function planIndependent(dir, { scope } = {}) {
  const files = tracked(dir), pkgs = packagesOf(dir, files)
  const names = new Set(pkgs.map((p) => p.name))
  // The old scope: the one most workspace packages share.
  const counts = new Map()
  for (const p of pkgs) { const m = /^@([^/]+)\//.exec(p.name); if (m) counts.set(m[1], (counts.get(m[1]) ?? 0) + 1) }
  const oldScope = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
  const brand = oldScope ?? null
  const newScope = slug(scope ?? '')
  const map = new Map()
  if (newScope) for (const p of pkgs) {
    if (p.name.startsWith(`@${oldScope}/`)) map.set(p.name, `@${newScope}/${p.name.slice(oldScope.length + 2)}`)
    else if (!p.name.startsWith('@')) map.set(p.name, `@${newScope}/${brand && p.name.startsWith(`${brand}-`) ? p.name.slice(brand.length + 1) : p.name}`)
    else map.set(p.name, p.name) // another scope: not the original's, left as it is
  }
  // Packages the original's organisation published, asked for but not in the repository.
  const owners = new Set([brand, ...pkgs.flatMap((p) => { const u = typeof p.json.repository === 'string' ? p.json.repository : p.json.repository?.url ?? ''; const o = /github\.com[/:]([\w.-]+)\//i.exec(u)?.[1]?.toLowerCase(); return o ? [o, o.replace(/com$/, '')] : [] })].filter((t) => t && t.length >= 4))
  const external = new Map()
  for (const p of pkgs) for (const k of DEPS) for (const d of Object.keys(p.json[k] ?? {})) if (!names.has(d) && [...owners].some((t) => d.toLowerCase().includes(t))) external.set(d, p.json[k][d])
  const rootJson = readJson(dir, 'package.json')
  const globs = Array.isArray(rootJson?.workspaces) ? rootJson.workspaces : rootJson?.workspaces?.packages ?? []
  const canCopy = globs.includes('packages/*')
  const copies = []
  for (const [name] of external) {
    const tail = slug(name.replace(new RegExp([...owners].sort((a, b) => b.length - a.length).map(esc).join('|'), 'gi'), '').replace(/^@[^/]+\//, '')) || slug(name)
    const target = newScope ? `@${newScope}/${tail}` : null
    const from = join(dir, 'node_modules', name)
    copies.push({ name, to: target, folder: `packages/${tail}`, available: canCopy && existsSync(join(from, 'package.json')), why: !canCopy ? 'the repository has no packages/* workspace to put it in' : !existsSync(join(from, 'package.json')) ? 'it is not installed here, so there is nothing to copy' : null })
    if (target) map.set(name, target)
  }
  const touched = files.filter((f) => regularText(dir, f) && TEXT.test(f) && !LOCK.test(f) && !/(^|\/)(LICENSE|LICENCE|NOTICE)[^/]*$/i.test(f))
  return { oldScope, scope: newScope || null, brand, packages: pkgs.length, map: [...map].filter(([a, b]) => a !== b), copies, owners: [...owners], touched, lockfiles: files.filter((f) => LOCK.test(f)) }
}

const compile = (plan) => {
  const m = new Map(plan.map)
  const by = (xs) => xs.sort((a, b) => b.length - a.length).map(esc).join('|')
  const scoped = by(plan.map.map(([a]) => a).filter((n) => n.startsWith('@'))), plain = by(plan.map.map(([a]) => a).filter((n) => !n.startsWith('@')))
  const res = []
  if (scoped) res.push(new RegExp(`(?<!\\w)(${scoped})(?![\\w-])`, 'g')) // a whole scoped name: the next characters can't extend it
  if (plan.oldScope) res.push(new RegExp(`(?<!\\w)@${esc(plan.oldScope)}/`, 'g')) // any other name under the old scope
  if (plain) res.push(new RegExp(`(?<![\\w@./-])(${plain})(?![\\w-])`, 'g'))
  if (!res.length) return null
  return (text) => res.reduce((t, re, i) => t.replace(re, (x) => m.get(x) ?? (x === `@${plan.oldScope}/` ? `@${plan.scope}/` : x)), text)
}

/** Where the original's name still shows after the rewrite: each word with how many files hold it. Reported, never silently changed. */
export function leftovers(dir, plan, files = tracked(dir)) {
  const words = [...new Set([...plan.owners, plan.oldScope].filter(Boolean))]
  if (!words.length) return []
  const re = new RegExp(words.map(esc).join('|'), 'i'), out = new Map()
  for (const f of files) {
    if (!regularText(dir, f) || !TEXT.test(f) || LOCK.test(f)) continue
    let t; try { t = readFileSync(join(dir, f), 'utf8') } catch { continue }
    if (!re.test(t)) continue
    const kind = /(^|\/)(LICENSE|LICENCE|NOTICE|CHANGELOG)[^/]*$/i.test(f) ? 'licence and history' : /\.mdx?$/.test(f) ? 'documentation' : 'code and settings'
    const e = out.get(kind) ?? { kind, files: 0, examples: [] }
    e.files++; if (e.examples.length < 5) e.examples.push(f); out.set(kind, e)
  }
  return [...out.values()]
}

/**
 * Point every import of the system's own packages at the imported files themselves (Change 29): `from "@scope/icons"` becomes a
 * relative path, barrel imports are split into one import per file, Sass `~@scope/...` imports likewise. Nothing then refers to a
 * package by name. A statement it cannot resolve is left as it was and listed.
 */
export function pointAtOwnPackages(dir, files = tracked(dir)) {
  const pkgs = packagesOf(dir, files).map((p) => ({ name: p.name, dir: p.dir, main: p.json.module ?? p.json.main ?? null, exports: p.json.exports ?? null }))
  const cache = new Map()
  const read = (f) => { if (!cache.has(f)) cache.set(f, regularText(dir, f) ? readFileSync(join(dir, f), 'utf8') : null); return cache.get(f) }
  const ctx = { packages: pkgs, files: new Set(files), read }
  const changed = [], unresolved = [], before = new Map()
  for (const f of files) {
    // Tests and fixtures are left alone: a test can hold import lines inside a string (a codemod's sample code) that must stay as written.
    if (!isSource(f) || /(^|\/)(node_modules|dist|build|storybook-static|\.next|__tests__|__mocks__|__fixtures__|fixtures)\//.test(f) || /\.(test|spec)\.[^/]+$/.test(f)) continue
    const t = read(f)
    if (t == null || !pkgs.some((p) => t.includes(p.name))) continue
    const r = rewriteImports(ctx, f, t)
    unresolved.push(...r.unresolved)
    if (r.text !== t) { writeFileSync(join(dir, f), r.text); cache.set(f, r.text); before.set(f, t); changed.push(f) }
  }
  // A package's tsconfig that pins rootDir to its own src would now refuse the files its imports reach in other packages.
  const relaxed = []
  if (changed.length) for (const p of pkgs) {
    const f = p.dir === '.' ? 'tsconfig.json' : `${p.dir}/tsconfig.json`
    const t = files.includes(f) ? read(f) : null
    if (t && /"rootDir"\s*:/.test(t)) { writeFileSync(join(dir, f), t.replace(/^[ \t]*"rootDir"\s*:\s*"[^"]*"\s*,?[ \t]*\r?\n/m, '').replace(/,(\s*\})/, '$1')); relaxed.push(f) }
  }
  // Proof without running anything: every relative import this rewrite wrote must reach a file that exists (ones the original already had are not judged).
  const have = new Set(files)
  const reach = (from, spec) => reaches(have, from, spec)
  const broken = []
  for (const f of changed) {
    for (const m of (read(f) ?? '').matchAll(/(?:from|import|@import|@use|@forward)\s*\(?\s*['"](\.{1,2}\/[^'"\n]+)['"]/g)) if (!before.get(f)?.includes(`'${m[1]}'`) && !before.get(f)?.includes(`"${m[1]}"`) && !reach(f, m[1])) broken.push({ file: f, spec: m[1] })
  }
  return { changed, unresolved, relaxed, broken }
}

/** Rewrite names in the working tree. Returns what was done. Safe to run again (finds nothing more to change). */
export function makeIndependent(dir, { scope }) {
  const done = makeIndependentNames(dir, { scope })
  return { ...done, imports: pointAtOwnPackages(dir) }
}

function makeIndependentNames(dir, { scope }) {
  const plan = planIndependent(dir, { scope })
  if (!plan.scope) throw new Error('Choose a scope for the new package names.')
  if (!plan.oldScope && !plan.map.length) return { ...plan, changed: [], copied: [], left: leftovers(dir, plan), lockfileNote: null }
  const rewrite = compile(plan), changed = [], copied = []
  // Copies first, so their own files get the new names too.
  for (const c of plan.copies.filter((x) => x.available && x.to)) {
    const dest = join(dir, c.folder)
    if (!existsSync(dest)) { cpSync(join(dir, 'node_modules', c.name), dest, { recursive: true, filter: (s) => !/(^|\/)node_modules(\/|$)/.test(s.slice(join(dir, 'node_modules', c.name).length)) }); copied.push({ from: c.name, to: c.to, folder: c.folder }); try { execFileSync('git', ['-C', dir, 'add', '-N', '--', c.folder], { stdio: 'ignore' }) } catch {} }
  }
  const files = [...plan.touched, ...copied.flatMap((c) => walk(dir, c.folder))]
  for (const f of new Set(files)) {
    if (!regularText(dir, f)) continue
    let t; try { t = readFileSync(join(dir, f), 'utf8') } catch { continue }
    const n = rewrite ? rewrite(t) : t
    if (n !== t) { writeFileSync(join(dir, f), n); changed.push(f) }
  }
  const links = relinkWorkspaces(dir, plan.map.map(([a]) => a))
  return { ...plan, changed, copied, links, left: leftovers(dir, plan, tracked(dir)), lockfileNote: plan.lockfiles.length ? 'The lockfile still lists the old names. Installing again rebuilds it.' : null }
}

/**
 * The workspace links in node_modules carry the package names. After a rename the old links are removed (they would hide any import that
 * still uses an old name) and links for the new names are made, so builds and Storybook find the renamed packages without an install.
 * Only links that point inside the repository are touched. `old` is the names that no longer exist.
 */
export function relinkWorkspaces(dir, old = []) {
  const nm = join(dir, 'node_modules'), root = (() => { try { return realpathSync(dir) } catch { return dir } })()
  if (!existsSync(nm)) return { removed: [], linked: [] }
  const inside = (p) => { try { const r = realpathSync(p); return r === root || r.startsWith(root + sep) && !r.startsWith(join(root, 'node_modules') + sep) } catch { return false } }
  const removed = [], linked = []
  for (const name of old) { const l = join(nm, name); try { if (lstatSync(l).isSymbolicLink() && inside(l)) { unlinkSync(l); removed.push(name) } } catch {} }
  for (const p of packagesOf(dir)) {
    if (!p.dir || p.dir === '.' ) continue
    const link = join(nm, p.name)
    try { if (lstatSync(link).isSymbolicLink()) unlinkSync(link); else continue } catch {}
    mkdirSync(dirname(link), { recursive: true })
    symlinkSync(relative(dirname(link), join(dir, p.dir)), link); linked.push(p.name)
  }
  return { removed, linked }
}

const walk = (dir, rel) => readdirSync(join(dir, rel), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(dir, `${rel}/${e.name}`)) : [`${rel}/${e.name}`])

/** The app runs as a production server (NODE_ENV=production), and an install that inherited it would skip dev dependencies such as the build tool. The app's own settings stay out of the child too. */
export const cleanEnv = (env = process.env) => {
  const e = Object.fromEntries(Object.entries(env).filter(([k]) => !/^(NODE_ENV|ALCHEMY_|NEXT_|npm_config_production|NPM_CONFIG_PRODUCTION|YARN_PRODUCTION)/.test(k)))
  return { ...e, NODE_ENV: 'development', npm_config_production: 'false' }
}

/**
 * The proof: a clean install and build in a scratch copy with the original's scope pointed at a dead registry.
 * `run(cmd, args, opts)` is injected so tests don't install anything. Passes only if both succeed.
 */
export async function independenceCheck(dir, { oldScope, run = (cmd, args, o) => promisify(execFile)(cmd, args, { ...o, maxBuffer: 5e7, timeout: 1_800_000 }) } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'alchemy-independent-'))
  const steps = []
  try {
    for (const f of tracked(dir)) { if (!regularText(dir, f) && !existsSync(join(dir, f))) continue; mkdirSync(dirname(join(tmp, f)), { recursive: true }); try { copyFileSync(join(dir, f), join(tmp, f)) } catch {} }
    const npmrc = join(tmp, '.npmrc')
    writeFileSync(npmrc, `${existsSync(npmrc) ? readFileSync(npmrc, 'utf8') + '\n' : ''}${oldScope ? `@${oldScope}:registry=http://127.0.0.1:9\n` : ''}`)
    const pkg = readJson(tmp, 'package.json') ?? {}
    const yarn = existsSync(join(tmp, 'yarn.lock')) || /^yarn@/.test(pkg.packageManager ?? '')
    const pm = yarn ? 'yarn' : existsSync(join(tmp, 'pnpm-lock.yaml')) ? 'pnpm' : 'npm'
    const attempts = [['install', pm, pm === 'npm' ? ['install', '--ignore-scripts', '--no-audit', '--no-fund'] : ['install', '--ignore-scripts']]]
    if (pkg.scripts?.build) attempts.push(['build', pm, pm === 'npm' ? ['run', 'build'] : ['build']])
    for (const [name, cmd, args] of attempts) {
      try { await run(cmd, args, { cwd: tmp, env: cleanEnv() }); steps.push({ name, ok: true }) } catch (e) { steps.push({ name, ok: false, log: String(e.stderr ?? e.message).slice(-1500) }); break }
    }
    return { ok: steps.length === attempts.length && steps.every((s) => s.ok), steps }
  } finally { rmSync(tmp, { recursive: true, force: true }) }
}
