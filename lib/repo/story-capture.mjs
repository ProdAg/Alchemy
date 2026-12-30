// Draws stories in a headless browser and records every element's computed style and box, so a conversion can be proved not to have changed how anything looks
// (Change 35). `scripts/capture-styles.mjs` and `scripts/compare-styles.mjs` are the same two functions on the command line.
import { launchChromium } from '../browser.mjs'

/** `origin`: the preview server. `only`: a function of an index entry that picks the stories (all stories if missing). Returns { storyId: [rows] }. */
export async function captureStories(origin, { only = null, settleMs = 400, viewport = { width: 900, height: 600 }, concurrency = 1 } = {}) {
  const index = await fetch(`${origin}/index.json`).then((r) => r.json())
  const ids = Object.values(index.entries ?? {}).filter((e) => e.type === 'story' && (!only || only(e))).map((e) => e.id)
  const browser = await launchChromium(), out = {}, queue = [...ids]
  const worker = async () => {
    const page = await browser.newPage({ viewport, reducedMotion: 'reduce' })
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
     const one = async () => {
      await page.goto(`${origin}/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`, { waitUntil: 'load' }).catch(() => {})
      await page.waitForSelector('#storybook-root *', { timeout: 15000 }).catch(() => {})
      await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}' }).catch(() => {}) // a half-finished fade is not a difference
      await page.waitForTimeout(settleMs)
      out[id] = await page.evaluate(() => {
        const root = document.querySelector('#storybook-root'); if (!root) return null
        const rows = []
        const walk = (el, path) => {
          const c = getComputedStyle(el), r = el.getBoundingClientRect(), s = {}
          for (const p of c) s[p] = c.getPropertyValue(p)
          rows.push({ path, tag: el.tagName, text: el.children.length ? '' : (el.textContent || '').slice(0, 30), box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], s })
          ;[...el.children].forEach((k, i) => walk(k, `${path}>${k.tagName}${i}`))
        }
        walk(root, 'root')
        return rows
      }).catch(() => null)
     }
     // one story that never settles (an endless loop, a stuck request) must not hold up the rest: it counts as not drawn after 45 s
     await Promise.race([one(), new Promise((r) => setTimeout(r, 45000))])
    }
    await page.close().catch(() => {})
  }
  try { await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, 8)) }, worker)) } finally { await browser.close() }
  return Object.fromEntries(ids.map((id) => [id, out[id] ?? null]))
}

/** The differences between two captures, as short lines ([] when identical). Custom property names carry hashes that change with the styling method: only what they produce is compared. */
export function diffCaptures(a, b, max = 12) {
  const lines = []; let total = 0
  const say = (m) => { total++; if (lines.length < max) lines.push(m) }
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[id], y = b[id]
    if (!x && !y) continue // not drawn on either side (nothing to compare)
    if (!x || !y) { say(`${id}: drawn ${x ? 'before' : 'after'} only`); continue }
    if (x.length !== y.length) { say(`${id}: ${x.length} elements before, ${y.length} after`); continue }
    x.forEach((r, i) => {
      const q = y[i]
      if (r.tag !== q.tag) return say(`${id}: element ${i} is ${r.tag} before, ${q.tag} after`)
      if (JSON.stringify(r.box) !== JSON.stringify(q.box)) say(`${id} ${r.path}: box ${r.box} -> ${q.box}`)
      for (const k of Object.keys(r.s)) if (!k.startsWith('--') && r.s[k] !== q.s[k]) say(`${id} ${r.path}: ${k}: ${r.s[k]} -> ${q.s[k]}`)
    })
  }
  if (total > lines.length) lines.push(`and ${total - lines.length} more`)
  return lines
}
