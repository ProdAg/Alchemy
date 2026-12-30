// Change 35: bring a cloned working copy's styling to the standard method (CSS modules). Today that means converting vanilla-extract; other stacks are
// already CSS (plain, modules, SCSS modules) and are left as they are. Everything is an ordinary uncommitted change; `git checkout` undoes it.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { convertPackage, compileFile } from './convert-vanilla.mjs'

const lsFiles = (dir) => execFileSync('git', ['-C', dir, 'ls-files', '-z'], { maxBuffer: 5e7 }).toString().split('\0').filter((f) => f && existsSync(join(dir, f)))

/** The package folder (relative to the repository) that owns a file: the nearest folder above it with a package.json. */
const packageOf = (file, files) => { let d = dirname(file); while (d !== '.') { if (files.includes(`${d}/package.json`)) return d; d = dirname(d) } return files.includes('package.json') ? '' : null }

/**
 * Convert the system's vanilla-extract files. `compile` is injectable for tests.
 * @returns {{ converted: {file,classes}[], skipped: {file,reason}[], rewritten: string[], records: number }}
 */
export function standardiseStyling({ root, id, dir, compile = compileFile, dryRun = false }) {
  const files = lsFiles(dir)
  const packages = [...new Set(files.filter((f) => /\.css\.ts$/.test(f) && !/(^|\/)node_modules\//.test(f)).map((f) => packageOf(f, files)).filter((p) => p !== null))]
  const out = { converted: [], skipped: [], rewritten: [], records: 0 }
  for (const pkg of packages) {
    const r = convertPackage(dir, pkg, files, { dryRun, compile })
    out.converted.push(...r.converted); out.skipped.push(...r.skipped); out.rewritten.push(...r.rewritten)
  }
  if (dryRun || !out.converted.length) return out
  // The new files are recorded with git as "intent to add": they list as the system's own files (Save and chat only write to files git lists) while staying uncommitted.
  const fresh = lsUntracked(dir)
  if (fresh.length) execFileSync('git', ['-C', dir, 'add', '-N', '--', ...fresh], { maxBuffer: 5e7 })
  // The component records name each component's files: the old style file becomes its module and shim.
  const file = join(root, 'raw/repos', id, 'components.json')
  try {
    const j = JSON.parse(readFileSync(file, 'utf8'))
    const now = new Set(lsFiles(dir))
    for (const c of j.components ?? []) {
      const next = []
      for (const f of c.files ?? []) {
        const hit = out.converted.find((x) => x.file === f)
        if (!hit) { next.push(f); continue }
        out.records++
        for (const n of [f.replace(/\.css\.ts$/, '.module.css'), f.replace(/\.css\.ts$/, '.styles.ts')]) if (now.has(n)) next.push(n)
      }
      c.files = [...new Set(next)]
    }
    writeFileSync(file, JSON.stringify(j, null, 1))
  } catch {}
  try { const f = join(root, 'raw/repos', id, 'standardise.json'); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), converted: out.converted.length, skipped: out.skipped, rewritten: out.rewritten.length })) } catch {}
  return out
}

const lsUntracked = (dir) => execFileSync('git', ['-C', dir, 'ls-files', '-z', '--others', '--exclude-standard'], { maxBuffer: 5e7 }).toString().split('\0').filter(Boolean)
