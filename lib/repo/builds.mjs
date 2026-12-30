// The repository's own packages that Storybook uses and that are built (Change 31b): which still need building, which are out of date after
// an edit, and which files a build writes by itself (so an edit to one is lost on the next build). Plain code, no running.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'

const tracked = (dir, glob) => execFileSync('git', ['-C', dir, 'ls-files', '-z', '--', glob], { maxBuffer: 5e7 }).toString().split('\0').filter(Boolean)
// The tracked-file list only changes when git's index does, so one listing per index state serves every package.
const listed = new Map()
function listing(dir) {
  let stamp = 0; try { stamp = statSync(join(dir, '.git/index')).mtimeMs } catch { /* no index file: not cached */ }
  const hit = listed.get(dir)
  if (stamp && hit?.stamp === stamp) return hit.files
  const files = tracked(dir, '.')
  if (stamp) listed.set(dir, { stamp, files })
  return files
}
const under = (dir, rel) => listing(dir).filter((f) => !rel || f.startsWith(`${rel}/`))
const json = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null } }
const leaves = (v) => typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(leaves) : []

/** The repository's own packages in the Storybook package's dependency closure, dependencies first. `missing`: a file the package declares as its entry isn't there. */
export function ownPackages(dir, pkgDir) {
  const all = new Map()
  for (const f of tracked(dir, '*package.json')) {
    if (/node_modules/.test(f)) continue
    const p = json(join(dir, f))
    if (p?.name) all.set(p.name, { ...p, dir: dirname(f) === '.' ? '' : dirname(f) })
  }
  const out = [], seen = new Set()
  const visit = (name) => {
    const p = all.get(name)
    if (!p || seen.has(name)) return
    seen.add(name)
    for (const d of Object.keys({ ...p.dependencies, ...p.devDependencies })) visit(d)
    const targets = [p.main, p.module, p.types, ...leaves(p.exports)].filter((t) => typeof t === 'string' && !t.includes('*'))
    out.push({ name, dir: p.dir, build: p.scripts?.build ? String(p.scripts.build).slice(0, 200) : null, scripts: p.scripts ?? {}, missing: !!targets.length && targets.some((t) => !existsSync(join(dir, p.dir, t))) })
  }
  const start = json(join(dir, pkgDir, 'package.json'))
  for (const d of Object.keys({ ...start?.dependencies, ...start?.devDependencies })) visit(d)
  return out
}

const SOURCE = /\.([cm]?[jt]sx?|mdx?|s?css|less|html|vue|svelte)$/i
const esc = (x) => x.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
/**
 * The own packages something in the preview's reach actually imports by name (or by their dist path). A package nobody imports is never read from its built
 * output, so building it only makes the preview wait: stories often import component source by relative path and use only a token or font package by name.
 * Reach = the Storybook package and every package in its dependency closure. Conservative: one mention anywhere in that source keeps the package.
 */
// The scan reads every source file the preview reaches (about 1 s on a 65-package system) and is asked for by several screens at once; imports rarely change, so a result is kept for 30 s.
const scans = new Map()
export function importedPackages(dir, pkgDir, pkgs = ownPackages(dir, pkgDir), { fresh = false } = {}) {
  const key = `${dir}|${pkgDir}|${pkgs.map((p) => p.name).join(',')}`, hit = scans.get(key)
  if (!fresh && hit && Date.now() - hit.at < 30000) return hit.used
  const used = scanImports(dir, pkgDir, pkgs)
  scans.set(key, { at: Date.now(), used })
  return used
}
function scanImports(dir, pkgDir, pkgs) {
  const roots = [...new Set([pkgDir, ...pkgs.map((p) => p.dir)])]
  const files = new Set()
  // One git call for the whole repository, then filtered here: one call per package took over a second on a 65-package system.
  const every = listing(dir)
  for (const f of every) if ((roots.some((r) => !r || f.startsWith(`${r}/`))) && SOURCE.test(f) && !/(^|\/)(node_modules|dist|build|storybook-static|coverage)\//.test(f)) files.add(f)
  const owner = (f) => pkgs.filter((p) => p.dir && f.startsWith(`${p.dir}/`)).sort((a, b) => b.dir.length - a.dir.length)[0]?.name
  const text = new Map()
  const read = (f) => { if (!text.has(f)) { try { const st = statSync(join(dir, f)); text.set(f, st.size <= 400_000 ? readFileSync(join(dir, f), 'utf8') : '') } catch { text.set(f, '') } } return text.get(f) }
  const used = new Set()
  for (const p of pkgs) {
    const re = new RegExp(`['"\`(]${esc(p.name)}(?:/[^'"\`)]*)?['"\`)]` + (p.dir ? `|/${esc(p.dir)}/(?:dist|build)/` : ''))
    for (const f of files) {
      if (owner(f) === p.name) continue
      // Prose and code samples in documentation name packages without importing them: in .md and .mdx only a real import line counts.
      const t = /\.mdx?$/i.test(f) ? read(f).split('\n').filter((l) => /^\s*(import|export)\b/.test(l)).join('\n') : read(f)
      if (re.test(t)) { used.add(p.name); break }
    }
  }
  return used
}

/** The packages to build before the preview can start: they have a build script, a declared entry is missing, and the preview's source imports them. */
export function buildsNeeded(dir, pkgDir, { fresh = false } = {}) {
  const pkgs = ownPackages(dir, pkgDir)
  const missing = pkgs.filter((p) => p.build && p.missing)
  if (!missing.length) return []
  const used = importedPackages(dir, pkgDir, pkgs, { fresh })
  return missing.filter((p) => used.has(p.name)).map((p) => ({ name: p.name, dir: p.dir, command: p.build }))
}

const INPUT = /\.(css|scss|sass|less|json|ya?ml)$/i
/** The style and data files a package is built from (tokens live here). Source code isn't included: Storybook compiles it live. Outputs, lock files and settings aren't either. */
export const inputsOf = (dir, pkgRel) => under(dir, pkgRel).filter((f) => INPUT.test(f) && !/(^|\/)(dist|build|node_modules|storybook-static)\//.test(f) && !/(^|\/)(alchemy-overrides\.css|package\.json|tsconfig[^/]*|[^/]*lock[^/]*|\.changeset[^/]*|CHANGELOG[^/]*|biome\.json[c]?)$/.test(f) && (pkgRel || !f.includes('/')))
const mtime = (dir, f) => { try { const s = statSync(join(dir, f)); return `${Math.round(s.mtimeMs)}:${s.size}` } catch { return 'gone' } }
export const signature = (dir, files) => createHash('sha1').update(files.slice().sort().map((f) => `${f}\n${mtime(dir, f)}`).join('\n')).digest('hex')
/** The input files a build wrote itself: their modified time moved during the build (the same text written again counts). */
export const writtenSince = (dir, files, since) => files.filter((f) => { try { return statSync(join(dir, f)).mtimeMs >= since } catch { return false } })

/** The generated files of a built package, with the command that builds it and, when it can be told, the file the generator reads its settings from. */
export function sourceOf(dir, pkg, file) {
  // The programs the package's scripts run (the first word of each command), not their arguments.
  const RUNNERS = new Set(['pnpm', 'npm', 'npx', 'yarn', 'run', 'exec', 'dlx', 'node'])
  const words = [...new Set(Object.values(pkg.scripts).flatMap((v) => String(v).split(/&&|\|\||;|\|/).map((seg) => seg.trim().split(/\s+/).find((w) => w && !RUNNERS.has(w) && !w.startsWith('-') && !w.includes('=')))).filter((w) => w && w.length > 3 && /^[A-Za-z0-9_-]+$/.test(w)))]
  const own = under(dir, pkg.dir).filter((f) => !/(^|\/)(dist|node_modules|src)\//.test(f) && f !== file)
  const hit = own.find((f) => { const b = f.split('/').pop().toLowerCase(); return /config|settings/.test(b) && words.some((w) => b.startsWith(w.toLowerCase())) })
  return hit ?? null
}
