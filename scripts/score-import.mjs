// Scores a website import against an answer key (an import of the same system's own repository), slot by slot.
// Usage: node scripts/score-import.mjs <candidate import.json> <key import.json> [--misses]
// The importer never sees the key. This only compares results, so the method (not a result) is what gets changed (D32).
import { readFileSync } from 'node:fs'
import { compose } from '../lib/edits.mjs'

const read = (p) => compose(JSON.parse(readFileSync(p, 'utf8')))

/** Values compared by meaning: .1s is 100ms, #FFF is #fff, 0.5px is .5px. */
export function same(a, b) {
  const norm = (v) => {
    const s = String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
    const t = s.match(/^(-?\d*\.?\d+)(ms|s)$/)
    if (t) return `${+(parseFloat(t[1]) * (t[2] === 's' ? 1000 : 1)).toFixed(3)}ms`
    const n = s.match(/^(-?\d*\.?\d+)(px|rem|em|%)?$/)
    if (n) return `${+parseFloat(n[1]).toFixed(4)}${n[2] ?? ''}`
    return s.replace(/(^|[^\d])0+\./g, '$1.').replace(/(\d)\.0+(?=\D|$)/g, '$1')
  }
  return norm(a) === norm(b)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [candidatePath, keyPath, ...flags] = process.argv.slice(2)
  if (!candidatePath || !keyPath) { console.error('Usage: node scripts/score-import.mjs <candidate import.json> <key import.json> [--misses]'); process.exit(1) }
  const cand = read(candidatePath), key = read(keyPath)
  const byId = new Map(cand.tokens.map((t) => [t.id, t]))
  const rows = { names: [0, 0], defaults: [0, 0], themes: [0, 0] }
  const misses = []
  for (const k of key.tokens) {
    if (k.id.startsWith('sets.')) continue
    rows.names[1]++
    const c = byId.get(k.id)
    if (!c) { misses.push(`missing   ${k.id}`); continue }
    rows.names[0]++
    if (k.value !== null && k.value !== undefined) { rows.defaults[1]++; if (same(c.value, k.value)) rows.defaults[0]++; else misses.push(`value     ${k.id}: ${c.value} (key ${k.value})`) }
    for (const [theme, v] of Object.entries(k.themes ?? {})) {
      rows.themes[1]++
      if (same(c.themes?.[theme]?.value, v.value)) rows.themes[0]++; else misses.push(`theme     ${k.id} [${theme}]: ${c.themes?.[theme]?.value ?? 'missing'} (key ${v.value})`)
    }
  }
  const keyIds = new Set(key.tokens.map((t) => t.id))
  const extra = cand.tokens.filter((t) => !t.id.startsWith('sets.') && !keyIds.has(t.id))
  const pct = ([a, b]) => (b ? `${a}/${b} (${Math.round((100 * a) / b)}%)` : 'none')
  console.log(`key tokens (without screen sizes): ${rows.names[1]}   candidate: ${cand.tokens.length}`)
  console.log(`names found:     ${pct(rows.names)}`)
  console.log(`default values:  ${pct(rows.defaults)}`)
  console.log(`theme values:    ${pct(rows.themes)}`)
  console.log(`not in the key:  ${extra.length}${extra.length ? ` (e.g. ${extra.slice(0, 5).map((t) => t.id).join(', ')})` : ''}`)
  if (flags.includes('--misses')) console.log(`\n${misses.slice(0, 200).join('\n')}${misses.length > 200 ? `\n… ${misses.length - 200} more` : ''}`)
}
