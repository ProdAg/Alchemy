// Writes THIRD_PARTY_NOTICES.md: every production dependency with its licence and the licence text, as the open-source licences require.
//   node scripts/third-party-notices.mjs   (run after `npm ci --omit=dev` or in a fresh install; commit the result)
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dirs = execFileSync('npm', ['ls', '--omit=dev', '--all', '--parseable', '--long=false'], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n').filter((d) => d.includes('node_modules'))
const seen = new Map()
for (const d of dirs) {
  const pj = join(d, 'package.json'); if (!existsSync(pj)) continue
  const p = JSON.parse(readFileSync(pj, 'utf8')); const key = `${p.name}@${p.version}`; if (seen.has(key)) continue
  const file = readdirSync(d).find((f) => /^(licen[cs]e|copying|notice)/i.test(f))
  const lic = typeof p.license === 'string' ? p.license : p.license?.type ?? (p.licenses ?? []).map((l) => l.type).join(' OR ') ?? 'unknown'
  seen.set(key, { lic: lic || 'unknown', text: file ? readFileSync(join(d, file), 'utf8').trim() : '(no licence file in the package)' })
}
let out = '# Third-party notices\n\nAlchemy Design System Manager includes the open-source packages below. Each is licensed under its own terms, shown here. Electron, Chromium and Node.js components in the built app are covered by `LICENSES.chromium.html` inside the app.\n\n'
for (const [k, v] of [...seen].sort((a, b) => a[0].localeCompare(b[0]))) out += `## ${k}\nLicence: ${v.lic}\n\n\`\`\`\n${v.text}\n\`\`\`\n\n`
writeFileSync('THIRD_PARTY_NOTICES.md', out); console.log(`${seen.size} packages`)
