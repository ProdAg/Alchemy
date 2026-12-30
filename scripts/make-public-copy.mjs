// Copies the files that belong in the public repository to a new folder: the source, the build files and the release workflow, never the
// owner's own data (systems, edits, logs, imports), notes or test fixtures. Then it scans the copy for secrets if gitleaks is installed.
//   node scripts/make-public-copy.mjs <empty target folder>
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const target = process.argv[2] && resolve(process.argv[2])
if (!target) { console.error('Usage: node scripts/make-public-copy.mjs <empty target folder>'); process.exit(1) }
if (existsSync(target) && readdirSync(target).length) { console.error(`${target} is not empty.`); process.exit(1) }
// Private to the owner: data and notes. Kept out by name; anything new in these folders stays out too.
const DENY = [/^(data|imports|edits|log|deleted|published|raw|logo|tests|docs|dist|node_modules)\//, /^\.next/, /^(preferences\.json|review-log\.md|audit-report.*\.md|CLAUDE\.md|PRODUCT\.md|REVIEW\.md)$/, /\.test\.mjs$/]
const files = execFileSync('git', ['ls-files', '-z', '--full-name', '.'], { encoding: 'utf8' }).split('\0').filter(Boolean)
const top = execFileSync('git', ['rev-parse', '--show-prefix'], { encoding: 'utf8' }).trim()
let n = 0
for (const f of files) {
  const rel = f.startsWith(top) ? f.slice(top.length) : f
  if (DENY.some((re) => re.test(rel))) continue
  const to = join(target, rel); mkdirSync(dirname(to), { recursive: true }); cpSync(join(process.cwd(), rel), to); n++
}
console.log(`Copied ${n} files to ${target}.`)
const g = spawnSync('gitleaks', ['detect', '--no-git', '--source', target, '--no-banner'], { stdio: 'inherit' })
if (g.error) console.log('gitleaks is not installed: scan the copy before publishing.')
else if (g.status !== 0) { console.error('gitleaks found something: do not publish until it is fixed.'); process.exit(1) }
