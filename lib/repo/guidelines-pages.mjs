// Reads the example pages the user gave at import (read only, through the same gate as the import: public sites only, robots.txt respected).
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { captureSite } from '../import/capture.mjs'
import { startGate } from '../import/net.mjs'

/** What changes between the screen widths the capture reads (1440 and 479): type sizes by tag, and text that is only there at one width. */
export function responsiveNotes(elements = {}) {
  const widths = Object.keys(elements).map(Number).sort((a, b) => b - a)
  if (widths.length < 2) return ''
  const sizes = (w) => ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'button', 'a'].map((tag) => {
    const e = (elements[w] ?? []).find((x) => x.tag === tag && x.text)
    return e ? `${tag} ${e['font-size'] ?? e.s?.['font-size'] ?? ''}${e.s?.['line-height'] ? `/${e.s['line-height']}` : ''}` : null
  }).filter(Boolean)
  const lines = widths.map((w) => `At ${w}px: ${sizes(w).join(', ') || 'no text read'}`)
  const [wide, narrow] = [widths[0], widths.at(-1)], has = (w) => new Set((elements[w] ?? []).filter((x) => x.text).map((x) => `${x.tag}:${x.text}`))
  const gone = [...has(wide)].filter((k) => !has(narrow).has(k)).slice(0, 8).map((k) => k.slice(0, 60))
  return `Sizes by screen width:\n${lines.join('\n')}${gone.length ? `\nOnly at ${wide}px (hidden or absent at ${narrow}px): ${gone.join('; ')}` : ''}`
}

/** `max` pages in all, shared between the links. Pages that can't be read are skipped. Gives [{ url, title, text }]. */
export async function readExamplePages(urls, max) {
  const links = (urls ?? []).filter((u) => /^https?:/.test(u)).slice(0, 8)
  if (!links.length || max < 1) return []
  const gate = await startGate({}), dir = mkdtempSync(join(tmpdir(), 'a2-guide-')), out = [], seen = new Set()
  try {
    const per = Math.max(1, Math.ceil(max / links.length))
    for (const [i, url] of links.entries()) {
      try {
        const got = await captureSite({ id: `g${i}`, url, dir, gatePort: gate.port, maxPages: per, delay: 300, statePages: 0 })
        for (const p of got.data.pages) if (!seen.has(p.url) && out.length < max) { seen.add(p.url); out.push({ url: p.url, title: p.title, text: `${responsiveNotes(p.elements)}\n\n${p.text ?? ''}` }) }
      } catch { /* a page that can't be read is only left out */ }
    }
  } finally { gate.close(); rmSync(dir, { recursive: true, force: true }) }
  return out
}
