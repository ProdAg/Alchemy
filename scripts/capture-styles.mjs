// Records the computed styles of every element in every story of a running Storybook, for a before/after comparison (Change 35: styling conversion
// must not change how anything looks). Usage: node scripts/capture-styles.mjs <storybook origin> <out.json> [theme]
import { chromium } from 'playwright'
import { writeFileSync } from 'node:fs'

const [origin, out] = process.argv.slice(2)
const index = await fetch(`${origin}/index.json`).then((r) => r.json())
const ids = Object.values(index.entries).filter((e) => e.type === 'story').map((e) => e.id)
const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 900, height: 600 } })
const result = {}
for (const id of ids) {
  await page.goto(`${origin}/iframe.html?id=${id}&viewMode=story`, { waitUntil: 'load' })
  await page.waitForSelector('#storybook-root > *, #storybook-root *', { timeout: 15000 }).catch(() => {})
  await page.waitForTimeout(400)
  result[id] = await page.evaluate(() => {
    const root = document.querySelector('#storybook-root'); if (!root) return null
    const rows = []
    const walk = (el, path) => {
      const c = getComputedStyle(el), r = el.getBoundingClientRect()
      const s = {}; for (const p of c) s[p] = c.getPropertyValue(p)
      rows.push({ path, tag: el.tagName, text: el.children.length ? '' : (el.textContent || '').slice(0, 30), box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], s })
      ;[...el.children].forEach((k, i) => walk(k, `${path}>${k.tagName}${i}`))
    }
    walk(root, 'root')
    return rows
  })
}
await browser.close()
writeFileSync(out, JSON.stringify(result))
console.log(`${Object.keys(result).length} stories, ${Object.values(result).reduce((n, r) => n + (r?.length ?? 0), 0)} elements`)
