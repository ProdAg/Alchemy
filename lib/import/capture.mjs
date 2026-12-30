// Collects a website's pages, read-only, with scripts only (no AI). File names are chosen here and never taken from a site.
import { launchChromium } from '../browser.mjs'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { rules, allowed } from './robots.mjs'

const BLOCK = /googletagmanager|google-analytics|analytics\.google|doubleclick|nocodelytics|hotjar|segment\.(com|io)|mixpanel|clarity\.ms|fullstory|intercom|facebook\.net|connect\.facebook|sentry\.io|amplitude/i
const SKIP = /\.(pdf|png|jpe?g|gif|webp|svg|ico|zip|gz|dmg|exe|mp4|mp3|webm|woff2?|ttf|css|js|json|xml|txt)$/i
export const PROPS = ['color', 'background-color', 'background-image', 'border-top-width', 'border-top-color', 'border-top-style', 'border-radius', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-transform', 'text-decoration-line', 'box-shadow', 'outline-style', 'outline-width', 'outline-color', 'padding-top', 'padding-left', 'margin-bottom', 'row-gap', 'column-gap', 'transition-duration', 'transition-timing-function', 'transition-property', 'z-index', 'opacity', 'max-width', 'height']
const INTERACTIVE = 'a[href],button,input:not([type=hidden]),textarea,select,[role=button],[role=tab],[role=menuitem],[role=switch],[role=checkbox],[tabindex="0"]'
const WIDTHS = [1440, 479]
const CONCURRENCY = 5
const MIN_DOCS = 10, MAX_DOCS = 30

export const sameSite = (a, b) => new URL(a).host.replace(/^www\./, '') === new URL(b).host.replace(/^www\./, '')
// A Storybook shows every page through its one iframe.html, told apart only by ?id=, so that query stays part of the page's key.
export const pageKey = (href) => { const u = new URL(href); u.hash = ''; if (!u.pathname.endsWith('/iframe.html')) u.search = ''; return u.href.replace(/\/$/, '') }

const HOT = /color|colour|typograph|font|spacing|space|size|shadow|elevation|radius|border|motion|duration|animation|token|foundation|theme|layout|grid|opacity|icon/i
/**
 * A Storybook's links are not real pages, so its own list of docs pages (index.json) is the way in. Returns the
 * address of each docs page's standalone view, pages about colour, type, spacing and the like first. Reads nothing else.
 */
export function storybookPages(index, origin, max = 100) {
  const entries = Object.values(index?.entries ?? {}).filter((e) => e && e.type === 'docs' && typeof e.id === 'string' && /^[\w.-]{1,200}$/.test(e.id))
  const hot = (e) => HOT.test(`${e.title} ${e.name}`)
  entries.sort((a, b) => hot(b) - hot(a))
  // Pages about colour, type, spacing and the like carry the tokens; a page per component repeats what the stylesheet already says
  // and costs minutes each. So the pages about tokens are read, with a few others if there are too few of those.
  const wanted = Math.min(Math.max(entries.filter(hot).length, MIN_DOCS), MAX_DOCS, max)
  return entries.slice(0, wanted).map((e) => `${origin}/iframe.html?id=${encodeURIComponent(e.id)}&viewMode=docs`)
}

const readElements = ([props]) => {
  const out = []
  for (const e of [document.body, ...document.body.querySelectorAll('*')]) {
    if (out.length >= 2500) break
    const b = e.getBoundingClientRect(), c = getComputedStyle(e)
    if (!b.width || !b.height || c.visibility === 'hidden' || ['SCRIPT', 'STYLE', 'path', 'g'].includes(e.tagName)) continue
    let bg = '', p = e
    while (p) { const v = getComputedStyle(p).backgroundColor; if (v !== 'rgba(0, 0, 0, 0)') { bg = v; break } p = p.parentElement }
    const s = {}
    for (const k of props) s[k] = c.getPropertyValue(k)
    const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(' ').trim()
    out.push({ tag: e.tagName.toLowerCase(), cls: (e.getAttribute('class') || '').slice(0, 160), type: e.getAttribute('type') || '', role: e.getAttribute('role') || '', text: own.slice(0, 60), w: Math.round(b.width), h: Math.round(b.height), bgBehind: bg || 'rgb(255, 255, 255)', s })
  }
  return out
}

/** Hover and keyboard focus on the first few kinds of control. Nothing is ever clicked or typed into. */
async function readStates(page, limit) {
  const out = [], seen = new Set()
  // With transitions off, a hover or focus colour is its final value at once, so no fixed wait for it to finish is needed.
  const off = await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation:none!important}' }).catch(() => null)
  try {
  for (const el of await page.$$(INTERACTIVE)) {
    if (seen.size >= limit) break
    try {
      if (!(await el.isVisible())) continue
      const [tag, cls, text] = await el.evaluate((e) => [e.tagName.toLowerCase(), (e.getAttribute('class') || '').slice(0, 160), (e.innerText || e.getAttribute('aria-label') || e.type || '').trim().slice(0, 40)])
      const sig = `${tag}|${cls}`
      if (seen.has(sig)) continue
      seen.add(sig)
      const read = () => el.evaluate((e, P) => { const g = (n) => { const c = getComputedStyle(n); return Object.fromEntries(P.map((k) => [k, c.getPropertyValue(k)])) }; return [g(e), ...[...e.querySelectorAll('*')].slice(0, 4).map(g)] }, PROPS)
      await page.mouse.move(0, 0)
      await el.scrollIntoViewIfNeeded({ timeout: 1000 })
      const base = await read()
      await el.hover({ timeout: 1000 }); await page.waitForTimeout(60); const hover = await read()
      await page.mouse.move(0, 0); await page.waitForTimeout(40)
      await el.evaluate((e) => e.focus({ focusVisible: true })); await page.waitForTimeout(60); const focus = await read()
      await el.evaluate((e) => e.blur())
      const diff = (now) => Object.fromEntries(now.flatMap((s, i) => Object.entries(s).filter(([k, v]) => base[i] && base[i][k] !== v).map(([k, v]) => [i ? `child${i}.${k}` : k, [base[i][k], v]])))
      out.push({ tag, cls, text, hover: diff(hover), focus: diff(focus) })
    } catch {}
  }
  } finally { await off?.evaluate((e) => e.remove()).catch(() => {}) }
  return out
}

/** A browser whose every request goes through the gate. It only reads: no sending, downloads, sockets or direct connections. */
const nap = (ms) => new Promise((r) => setTimeout(r, ms))
export async function openBrowser(gatePort) {
  const browser = await launchChromium({
    proxy: { server: `http://127.0.0.1:${gatePort}`, bypass: '<-loopback>' },
    args: ['--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--webrtc-ip-handling-policy=disable_non_proxied_udp', '--disable-quic', '--dns-prefetch-disable'],
  })
  const context = await browser.newContext({ acceptDownloads: false, serviceWorkers: 'block', viewport: { width: WIDTHS[0], height: 900 } })
  // Playwright turns the browser's own cache off while it intercepts requests, so every page would download its scripts and styles again
  // (hundreds of files for one Storybook page, enough for a host to start refusing). Static files are fetched once, through the same gate, and reused.
  const cache = new Map()
  let cached = 0, busy = 0, hold = 0
  await context.route('**/*', async (r) => {
    const req = r.request(), url = req.url()
    if (BLOCK.test(url) || !['GET', 'HEAD'].includes(req.method()) || !/^(https?|data|blob):/.test(url)) return r.abort()
    // Video and audio carry no style, and a page full of clips (a motion guide) otherwise waits for dozens of megabytes before it counts as loaded.
    if (req.resourceType() === 'media') return r.abort()
    if (req.method() !== 'GET' || !/^https?:/.test(url) || !['stylesheet', 'script', 'font', 'image'].includes(req.resourceType())) return r.continue()
    let hit = cache.get(url)
    if (!hit) {
      try {
        // A host that says "too many requests" makes every download wait, then asks again, so no style or script is silently missing.
        // At most sixteen downloads run at once, so a busy page doesn't start the throttling itself.
        while (busy >= 16) await nap(25)
        busy++
        try {
          await nap(Math.max(0, hold - Date.now()))
          var res = await r.fetch({ maxRedirects: 0 })
          for (let n = 1; n <= 5 && [429, 503].includes(res.status()); n++) {
            hold = Math.max(hold, Date.now() + Math.max(Number(res.headers()['retry-after']) * 1000 || 0, n * 2000))
            await nap(Math.max(0, hold - Date.now()))
            res = await r.fetch({ maxRedirects: 0 })
          }
        } finally { busy-- }
        const body = await res.body()
        hit = { status: res.status(), headers: res.headers(), body }
        if (res.ok() && cached + body.length < 150e6) { cache.set(url, hit); cached += body.length }
      } catch { return r.abort() }
    }
    return r.fulfill({ status: hit.status, headers: hit.headers, body: hit.body })
  })
  await context.routeWebSocket(/.*/, (ws) => ws.close())
  return { browser, context }
}

async function readRobots(context, origin) {
  const page = await context.newPage()
  try {
    const res = await page.goto(`${origin}/robots.txt`, { timeout: 15000 })
    return res?.ok() ? rules(await res.text()) : []
  } catch { return [] } finally { await page.close() }
}

/** The story index a Storybook publishes, or null. Read through the same gate as every page, and only if robots.txt allows. */
async function readStorybookIndex(context, origin, mayRead) {
  const page = await context.newPage()
  try {
  for (const name of ['index.json', 'stories.json']) {
    try {
      const href = `${origin}/${name}`
      if (!(await mayRead(href))) continue
      let res = await page.goto(href, { timeout: 15000 })
      for (let n = 1; n <= 4 && res && res.status() === 429; n++) { await nap(n * 1500); res = await page.goto(href, { timeout: 15000 }) }
      if (!res?.ok() || !(res.headers()['content-type'] ?? '').includes('json')) continue
      const body = await res.text()
      if (body.length > 8e6) continue
      const json = JSON.parse(body)
      // Older Storybooks list `stories`, not `entries`; they have no docs pages to read.
      if (json?.entries && typeof json.entries === 'object') return json
    } catch {}
  }
  return null
  } finally { await page.close().catch(() => {}) }
}

/** The first page only, to check a link works and guess what it is. */
export async function lookAt(url, gatePort) {
  const { browser, context } = await openBrowser(gatePort)
  try {
    const origin = new URL(url).origin
    if (!allowed(await readRobots(context, origin), new URL(url).pathname)) throw new Error('the site’s robots.txt asks tools not to read this page')
    const page = await context.newPage()
    const res = await page.goto(url, { waitUntil: 'load', timeout: 30000 })
    if (!res || !res.ok()) throw new Error(`the page answered with an error (${res?.status() ?? 'no reply'})`)
    await page.waitForTimeout(800)
    // Many named style values, or pages about the system, suggest there is a design system behind it.
    const found = await page.evaluate(() => {
      let variables = new Set()
      for (const sheet of document.styleSheets) { try { for (const r of sheet.cssRules) for (const p of r.style ?? []) if (p.startsWith('--')) variables.add(p) } catch {} }
      return { title: document.title.slice(0, 120), variables: variables.size, mentions: [...document.querySelectorAll('a[href]')].some((a) => /design[-_ ]?system|style[-_ ]?guide|tokens/i.test(a.getAttribute('href') + a.textContent)) }
    })
    return { ...found, url: page.url() }
  } finally { await browser.close() }
}

/**
 * Reads one website into `dir` (the captures folder). `id` names its files.
 * Returns the captured data (what an importer script is given) plus counts and what could not be read.
 */
export async function captureSite({ id, url, dir, gatePort, maxPages = 100, delay = 700, statePages = 8, onPage = () => {} }) {
  const { browser, context } = await openBrowser(gatePort)
  const pages = [], css = new Map(), inline = new Map(), skipped = []
  let cssBytes = 0
  try {
    const robots = new Map()
    const mayRead = async (href) => {
      const u = new URL(href)
      if (!robots.has(u.origin)) robots.set(u.origin, await readRobots(context, u.origin))
      return allowed(robots.get(u.origin), u.pathname)
    }
    context.on('response', async (r) => {
      if (r.request().resourceType() !== 'stylesheet' || css.has(r.url()) || cssBytes > 15e6) return
      css.set(r.url(), '')
      try { const text = (await r.text()).slice(0, 2e6); cssBytes += text.length; css.set(r.url(), text) } catch {}
    })
    let start = url
    const queue = [url], seen = new Set([pageKey(url)])
    const interesting = /design|style|token|brand|component|color|typograph|spacing|shadow|radius|border|motion|font/i
    /** Reads one page. Touches no shared list: the caller merges the outcome, so results come out in the same order however the reads overlap. */
    async function readPage(next, first, withStates) {
      const page = await context.newPage()
      try {
        let res = await page.goto(next, { waitUntil: 'load', timeout: 45000 })
        for (let n = 1; n <= 4 && res && [429, 503].includes(res.status()); n++) { await nap(Math.max(Number(res.headers()['retry-after']) * 1000 || 0, n * 2000)); res = await page.goto(next, { waitUntil: 'load', timeout: 45000 }) }
        await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {})
        // A Storybook docs page draws itself after the page loads.
        if (new URL(page.url()).pathname.endsWith('/iframe.html')) await page.waitForSelector('#storybook-docs :not(script):not(style)', { timeout: 6000 }).catch(() => {})
        if (!res?.ok()) return { skip: `${next}: error ${res?.status() ?? 'no reply'}` }
        // The first page may redirect (to www, say); after that, leaving the site means leaving the page out.
        if (!first && !sameSite(page.url(), start)) return { skip: `${next}: led to another site` }
        if (!(res.headers()['content-type'] ?? '').includes('html')) return {}
        const height = await page.evaluate(() => document.body?.scrollHeight ?? 0)
        for (let y = 0; y < Math.min(height, 20000); y += 700) { await page.mouse.wheel(0, 700); await page.waitForTimeout(40) }
        await page.waitForTimeout(250)
        await page.evaluate(() => window.scrollTo(0, 0))
        const record = { url: page.url(), title: (await page.title()).slice(0, 200), elements: {} }
        const styles = await page.evaluate(() => [...document.querySelectorAll('style')].map((s) => s.textContent || [...(s.sheet?.cssRules || [])].map((r) => r.cssText).join('\n')))
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 900 }); await page.waitForTimeout(150)
          record.elements[width] = await page.evaluate(readElements, [PROPS])
        }
        await page.setViewportSize({ width: WIDTHS[0], height: 900 })
        record.text = (await page.evaluate(() => document.body?.innerText ?? '')).slice(0, 40000)
        record.html = (await page.evaluate(() => document.body?.outerHTML ?? '')).slice(0, 400000)
        record.states = withStates ? await readStates(page, 20) : []
        const links = await page.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => a.href))
        return { record, styles, links }
      } catch (e) {
        return { skip: `${next}: ${String(e.message).split('\n')[0].slice(0, 200)}` }
      } finally {
        await page.close().catch(() => {})
      }
    }
    while (queue.length && pages.length < maxPages) {
      // The first page is read alone: it sets the site and may list the rest. After that, several are read at once.
      const wave = []
      while (queue.length && wave.length < (pages.length ? Math.min(CONCURRENCY, maxPages - pages.length) : 1)) {
        const next = queue.shift()
        if (!(await mayRead(next))) { skipped.push(`${next}: robots.txt asks tools not to read it`); continue }
        wave.push(next)
      }
      // Hover and focus are read on the first pages only; which ones is decided by order, not by timing.
      const results = await Promise.all(wave.map((next, i) => readPage(next, !pages.length && i === 0, pages.length + i < statePages)))
      for (const r of results) {
        if (r.skip) { skipped.push(r.skip); continue }
        if (!r.record) continue
        if (!pages.length) { start = r.record.url; seen.add(pageKey(start)) }
        for (const text of r.styles) if (text.trim() && inline.size < 300) inline.set(text, r.record.url)
        pages.push({ id: `${id}-page-${String(pages.length + 1).padStart(3, '0')}`, ...r.record })
        if (pages.length === 1) {
          // Is this a Storybook? Its index lists the docs pages, which are what say what the tokens are.
          const index = await readStorybookIndex(context, new URL(r.record.url).origin, mayRead)
          if (index) for (const href of storybookPages(index, new URL(r.record.url).origin, maxPages - 1)) { const key = pageKey(href); if (!seen.has(key)) { seen.add(key); queue.push(key) } }
        }
        for (const href of r.links) {
          if (!/^https?:/.test(href) || !sameSite(href, start)) continue
          const key = pageKey(href)
          if (!seen.has(key) && !SKIP.test(new URL(key).pathname) && seen.size < 1000) { seen.add(key); queue.push(key) }
        }
        // Pages about the design system first: they say what the rest only shows.
        queue.sort((x, y) => interesting.test(y) - interesting.test(x))
        onPage(pages.length, Math.min(maxPages, pages.length + queue.length), r.record.url)
      }
      if (queue.length) await nap(delay)
    }
    if (queue.length && pages.length >= maxPages) skipped.push(`${queue.length} more pages were not read: ${maxPages} pages is the most for one site`)
  } finally {
    await browser.close()
  }
  if (!pages.length) throw new Error(`No page could be read. ${skipped[0] ?? ''}`.trim())
  const sheets = [...[...css].filter(([, t]) => t).map(([u, t]) => ({ url: u, text: t })), ...[...inline].map(([t, u]) => ({ url: `inline on ${u}`, text: t }))]
    .map((s, i) => ({ id: `${id}-css-${String(i + 1).padStart(3, '0')}`, ...s }))
  const data = { id, url, pages, css: sheets, variables: variablesOf(sheets) }
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, `${id}-data.json`), JSON.stringify(data))
  return { data, pages: pages.length, stylesheets: sheets.length, skipped }
}

/** The built-in reader: every named style value (CSS custom property), with the rule that sets it. */
export function variablesOf(sheets) {
  const out = [], seen = new Set()
  for (const sheet of sheets) {
    for (const [, selector, body] of sheet.text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      for (const [, name, value] of body.matchAll(/(?<![\w-])--([\w-]+)\s*:\s*((?:[^;"']|"[^"]*"|'[^']*')+)/g)) {
        const entry = { name, value: value.trim().slice(0, 300), selector: selector.trim().slice(0, 200), file: sheet.id }
        const key = `${name}|${entry.value}|${entry.selector}`
        if (!seen.has(key) && out.length < 6000) { seen.add(key); out.push(entry) }
      }
    }
  }
  return out
}
