// Tests a new component before Save keeps it (Adam, 2026-12-27): its files are put in the working copy for a moment, checked with the
// repository's own TypeScript and test tools and drawn next to the design's preview, then taken out again. What goes wrong comes back as
// plain lines for Claude to fix. The checks run side by side, since each waits mostly on its own tool.
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'

const bin = (dir, pkg, name) => [join(dir, pkg, 'node_modules/.bin', name), join(dir, 'node_modules/.bin', name)].find(existsSync)
/** The folder with the nearest package.json above a file ('' = the repository root). */
const pkgOf = (dir, file) => { for (let d = posix.dirname(file); ; d = posix.dirname(d)) { if (existsSync(join(dir, d === '.' ? '' : d, 'package.json'))) return d === '.' ? '' : d; if (d === '.' || d === '/') return '' } }
const run = (cmd, args, cwd, ms) => new Promise((ok) => execFile(cmd, args, { cwd, encoding: 'utf8', timeout: ms, maxBuffer: 2e7 }, (e, out, err) => ok({ code: e ? (e.code ?? 1) : 0, text: `${out ?? ''}${err ?? ''}`, timedOut: !!e?.killed })))

/** A package of this repository that has not been built on this Mac (its types and code are build output, such as `dist/`): importing from it cannot be
 *  checked here, and it works once the package is built. Returns true when `spec` names such a package. */
function unbuilt(dir, spec) {
  const name = /^(@[^/]+\/[^/]+|[^@/][^/]*)/.exec(spec)?.[1]
  if (!name) return false
  const pkg = [join(dir, 'node_modules', name), ...['packages', 'libs', 'apps'].flatMap((g) => { try { return readdirSync(join(dir, g)).map((x) => join(dir, g, x)) } catch { return [] } })].find((p) => { try { return JSON.parse(readFileSync(join(p, 'package.json'), 'utf8')).name === name } catch { return false } })
  if (!pkg || !realpathSync(pkg).startsWith(realpathSync(dir))) return false // not this repository's own package
  return !existsSync(join(pkg, 'dist')) && !existsSync(join(pkg, 'build')) && !existsSync(join(pkg, 'lib', 'index.js'))
}

/** `files`: [{path, content}] already allowed by checkFiles. `look`: optional async () => [problem lines], run while the files are in place.
 *  Returns { problems, looks, ran }: `looks` are differences from the design's preview, which Claude is asked to fix but never stop a Save. The working copy is put back as it was. */
export async function verifyFiles(dir, files, { look = null, tsMs = 120000, testMs = 120000 } = {}) {
  const before = new Map(files.map((f) => [f.path, existsSync(join(dir, f.path)) ? readFileSync(join(dir, f.path)) : null]))
  const problems = [], looks = [], ran = [], created = [] // created: folders this check made, taken away again if they end up empty
  try {
    for (const f of files) { const made = mkdirSync(dirname(join(dir, f.path)), { recursive: true }); if (made) created.push(made); writeFileSync(join(dir, f.path), f.content) }
    const mine = new Set(files.map((f) => f.path))
    const jobs = [...new Set(files.map((f) => pkgOf(dir, f.path)))].flatMap((pkg) => {
      const cwd = join(dir, pkg), tsc = bin(dir, pkg, 'tsc'), out = []
      if (tsc && existsSync(join(cwd, 'tsconfig.json'))) out.push(async () => {
        const r = await run(tsc, ['--noEmit', '-p', 'tsconfig.json', '--pretty', 'false'], cwd, tsMs)
        if (r.timedOut) return
        ran.push('TypeScript')
        for (const l of r.text.split('\n')) {
          const m = /^(.+?)\(\d+,\d+\): error (TS\d+: .*)$/.exec(l)
          const missing = /TS2307: Cannot find module '([^']+)'/.exec(l)?.[1]
          if (missing && unbuilt(dir, missing)) continue // a package of this repository nobody has built here: not a fault in the new files
          if (m && mine.has(posix.normalize(posix.join(pkg, m[1])))) problems.push(`${posix.normalize(posix.join(pkg, m[1]))}: ${m[2]}`.slice(0, 300)) }
      })
      const specs = files.filter((f) => pkgOf(dir, f.path) === pkg && /\.(spec|test)\.[jt]sx?$/.test(f.path)).map((f) => posix.relative(pkg || '.', f.path))
      const runner = bin(dir, pkg, 'vitest') ? ['vitest', ['--run', ...specs]] : bin(dir, pkg, 'jest') ? ['jest', ['--ci', ...specs]] : null
      if (runner && specs.length) out.push(async () => {
        const r = await run(bin(dir, pkg, runner[0]), runner[1], cwd, testMs)
        if (r.timedOut) return
        ran.push('tests')
        if (r.code !== 0) problems.push(`The tests for the new component fail:\n${r.text.replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter((l) => /FAIL|Error|expected|✗|×|AssertionError|Cannot find|is not/i.test(l)).slice(0, 12).join('\n')}`.slice(0, 1500))
      })
      return out
    })
    if (look) jobs.push(async () => { try { const p = await look(); if (p) { ran.push('look'); looks.push(...p) } } catch { /* a look check that can't run never blocks Save */ } })
    await Promise.all(jobs.map((j) => j()))
  } finally {
    for (const [path, old] of before) { try { old == null ? rmSync(join(dir, path), { force: true }) : writeFileSync(join(dir, path), old) } catch {} }
    for (const d of created) { try { rmSync(d, { recursive: true, force: true }) } catch {} } // a folder that did not exist before holds only what this check wrote, now removed
  }
  return { problems, looks, ran }
}

/** Every TypeScript error the repository's own compiler reports in a package folder ('' = root), as "file: TSxxxx message" lines, or null when it cannot run here. */
export async function tscErrors(dir, pkg, ms = 180000) {
  const cwd = join(dir, pkg), tsc = bin(dir, pkg, 'tsc')
  if (!tsc || !existsSync(join(cwd, 'tsconfig.json'))) return null
  const r = await run(tsc, ['--noEmit', '-p', 'tsconfig.json', '--pretty', 'false'], cwd, ms)
  if (r.timedOut) return null
  return r.text.split('\n').map((l) => /^(.+?)\(\d+,\d+\): error (TS\d+: .*)$/.exec(l)).filter(Boolean).map((m) => `${posix.normalize(posix.join(pkg, m[1]))}: ${m[2]}`.slice(0, 300))
}
