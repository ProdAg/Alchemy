// Compares two captures from capture-styles.mjs. Prints every difference; exit code 1 if there is any.
import { readFileSync } from 'node:fs'
const [a, b] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, 'utf8')))
let diffs = 0
const say = (m) => { if (diffs++ < 40) console.log(m) }
for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
  const x = a[id], y = b[id]
  if (!x || !y) { say(`${id}: only in ${x ? 'before' : 'after'}`); continue }
  if (x.length !== y.length) { say(`${id}: ${x.length} elements before, ${y.length} after`); continue }
  x.forEach((r, i) => {
    const q = y[i]
    if (r.tag !== q.tag || r.path !== q.path) return say(`${id}: element ${i} is ${r.path} before, ${q.path} after`)
    if (JSON.stringify(r.box) !== JSON.stringify(q.box)) say(`${id} ${r.path}: box ${r.box} -> ${q.box}`)
    // Custom property names carry a hash that changes with the styling method; what they produce (width, colour...) is compared as ordinary properties.
    for (const k of Object.keys(r.s)) if (!k.startsWith('--') && r.s[k] !== q.s[k]) say(`${id} ${r.path}: ${k}: ${r.s[k]} -> ${q.s[k]}`)
  })
}
console.log(diffs ? `${diffs} difference(s)` : 'identical')
process.exit(diffs ? 1 : 0)
