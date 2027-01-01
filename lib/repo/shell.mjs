// The hover inspector (Change 17). Storybook's dev server can serve files from the working copy, so the app puts one
// small page there (`.alchemy/preview/index.html`, git-ignored). The page frames the story from the same address, which
// lets it read the story's elements and styles, and reports what is under the pointer to the app by message.
// `shellMain` runs in that page: it must stay self-contained (no imports, no outside names), because it is sent as text.

/* eslint-disable */
export function shellMain() {
  const q = new URLSearchParams(location.search)
  const appOrigin = /^(http:\/\/(127\.0\.0\.1|localhost):\d+|https:\/\/[\w.-]+\.ts\.net(:\d+)?)$/.test(q.get('app') || '') ? q.get('app') : '' // the app's own address: this Mac, or its Tailscale name (the app opened by that link)
  const f = document.getElementById('f')
  const hi = document.getElementById('hi')
  const shield = document.getElementById('shield')
  f.src = '/iframe.html?id=' + encodeURIComponent(q.get('story') || '') + '&viewMode=story'
  const up = (m) => { try { parent.postMessage(m, appOrigin) } catch (e) {} }
  let on = false, last = null, prev = null, aimSince = 0, cardRect = null // cardRect: where the app's card is, in this page's coordinates // inspecting is off until the app says so: the story's own hover states stay usable

  // What each row of the pop-up can be set by (the declared property names).
  const BOX = [
    ['Background', /^background(-color|-image)?$/],
    ['Border', /^border(-(top|right|bottom|left|inline|block)(-(start|end))?)?(-(width|style|color))?$/],
    ['Corner radius', /^border(-[a-z]+)*-radius$/],
    ['Padding', /^padding(-[a-z]+)*$/],
    ['Margin', /^margin(-[a-z]+)*$/],
    ['Gap', /^(gap|row-gap|column-gap|grid-gap)$/],
    ['Shadow', /^box-shadow$/],
    ['Transition', /^transition(-property|-duration|-timing-function|-delay)?$/],
    ['Size', /^(width|height|min-width|min-height|max-width|max-height)$/],
  ]
  const TEXT = [
    ['Colour', /^color$/],
    ['Font', /^font(-family)?$/],
    ['Size', /^font(-size)?$/],
    ['Weight', /^font(-weight)?$/],
    ['Line height', /^(font|line-height)$/],
    ['Letter spacing', /^letter-spacing$/],
    ['Case', /^text-transform$/],
    ['Decoration', /^text-decoration(-[a-z]+)*$/],
  ]
  // ---- forced states -----------------------------------------------------------------------------------------
  // A page can't switch :hover on for an element. So each style rule that uses :hover, :focus or :active gets a copy whose pseudo-class
  // is an attribute selector (same specificity, same place in the cascade), and the chosen element and its parents get the attribute.
  // New rules (scripts, CSS-in-JS) are copied as they appear; the attributes are put back after the story re-renders.
  const HAS = /:(focus-visible|focus-within|focus|hover|active)(?![\w-])/
  const REPL = new RegExp(HAS.source, 'g')
  const ATTR = { hover: 'data-alchemy-hover', active: 'data-alchemy-active', focus: 'data-alchemy-focus', 'focus-visible': 'data-alchemy-focus-visible', 'focus-within': 'data-alchemy-focus-within' }
  const STATES = ['hover', 'focus', 'active']
  let forced = [], seq = 0, busy = false, patched = false, tmr = 0
  const processed = new WeakSet()
  const locate = (el) => {
    const d = el.ownerDocument, root = d.getElementById('storybook-root')
    const inRoot = !!root && root !== el && root.contains(el), top = inRoot ? root : d.body, path = []
    for (let n = el; n && n !== top && n.parentElement; n = n.parentElement) path.unshift(Array.prototype.indexOf.call(n.parentElement.children, n))
    return { base: inRoot ? 'root' : 'body', path }
  }
  const resolve = (d, loc) => { let n = loc.base === 'root' ? d.getElementById('storybook-root') : d.body; for (const i of loc.path) n = n && n.children[i]; return n || null }
  const validLocator = (l) => l && (l.base === 'root' || l.base === 'body') && Array.isArray(l.path) && l.path.length < 60 && l.path.every((i) => Number.isInteger(i) && i >= 0)
  const scan = (d) => {
    busy = true
    try {
      const work = []
      const walk = (parent) => {
        let rules; try { rules = parent.cssRules } catch (e) { return }
        for (const r of rules) {
          if (r.style && r.selectorText != null) { if (!processed.has(r)) { processed.add(r); if (HAS.test(r.selectorText)) work.push([parent, r]) } }
          else if (r.cssRules) walk(r)
        }
      }
      for (const sheet of d.styleSheets) walk(sheet)
      for (const [parent, r] of work.reverse()) {
        const sel = splitTop(r.selectorText, ',').filter((x) => HAS.test(x)).map((x) => x.replace(REPL, (m, p) => '[' + ATTR[p] + ']')).join(', ')
        const text = r.cssText, body = text.slice(text.indexOf('{') + 1, text.lastIndexOf('}'))
        try { parent.insertRule(sel + ' {' + body + '}', Array.prototype.indexOf.call(parent.cssRules, r) + 1) } catch (e) {}
      }
      if (work.length) cache = null
    } finally { busy = false }
  }
  const apply = () => {
    const d = f.contentDocument
    if (!d) return
    for (const el of d.querySelectorAll('[' + Object.values(ATTR).join('],[') + ']')) for (const a of Object.values(ATTR)) el.removeAttribute(a)
    for (const e of forced) {
      const el = resolve(d, e.locator)
      if (!el) continue
      const chain = []
      for (let n = el; n && n.nodeType === 1; n = n.parentElement) chain.push(n)
      if (e.state === 'hover' || e.state === 'active') chain.forEach((n) => n.setAttribute(ATTR.hover, ''))
      if (e.state === 'active') chain.forEach((n) => n.setAttribute(ATTR.active, ''))
      if (e.state === 'focus') { el.setAttribute(ATTR.focus, ''); el.setAttribute(ATTR['focus-visible'], ''); chain.forEach((n) => n.setAttribute(ATTR['focus-within'], '')) }
    }
  }
  const sync = () => up({ alchemy: 'forced', list: forced.map((e) => ({ id: e.id, state: e.state, tag: e.tag, label: e.label, main: !!e.main, key: JSON.stringify(e.locator) })) })
  const later = () => { clearTimeout(tmr); tmr = setTimeout(() => { if (!forced.length || !f.contentDocument) return; scan(f.contentDocument); apply() }, 60) }
  const ensure = () => {
    const w = f.contentWindow, d = f.contentDocument
    scan(d)
    if (patched) return
    patched = true
    for (const C of [w.CSSStyleSheet, w.CSSGroupingRule]) {
      const orig = C.prototype.insertRule
      C.prototype.insertRule = function () { const r = orig.apply(this, arguments); if (!busy) later(); return r }
    }
    new w.MutationObserver(later).observe(d.documentElement, { childList: true, subtree: true, characterData: true })
  }
  const refresh = () => { apply(); sync(); if (last && on) report({ clientX: last.x, clientY: last.y }, last.el, true) }
  const mainElement = (d) => { const root = d.getElementById('storybook-root') || d.body; return root.querySelector(':is(button, a[href], input:not([type=hidden]), select, textarea, [role=button], [tabindex]:not([tabindex="-1"]))') || root.firstElementChild || null }
  const labelOf = (el) => { const t = [].find.call(el.childNodes, (n) => n.nodeType === 3 && n.nodeValue.trim()); return t ? '“' + t.nodeValue.trim().slice(0, 30) + '”' : '' }
  const force = (m) => {
    if (!STATES.includes(m.state) || !validLocator(m.locator)) return
    const d = f.contentDocument, key = JSON.stringify(m.locator)
    forced = forced.filter((e) => !(JSON.stringify(e.locator) === key && e.state === m.state))
    if (m.on) {
      const el = resolve(d, m.locator)
      if (!el) return
      forced.push({ id: ++seq, state: m.state, locator: m.locator, tag: el.tagName.toLowerCase(), label: labelOf(el) })
      ensure()
    }
    refresh()
  }
  const forceMain = (state) => {
    forced = forced.filter((e) => !e.main)
    const d = f.contentDocument, el = STATES.includes(state) ? mainElement(d) : null
    if (el) { forced.push({ id: ++seq, main: true, state, locator: locate(el), tag: el.tagName.toLowerCase(), label: labelOf(el) }); ensure() }
    refresh()
  }
  const INHERITED = new Set(['Colour', 'Font', 'Size', 'Weight', 'Line height', 'Letter spacing', 'Case'])

  // ---- style rules -------------------------------------------------------------------------------------------
  let cache = null
  const rulesOf = (d) => {
    if (cache && cache.doc === d && Date.now() - cache.at < 2000) return cache.list
    const list = [], w = d.defaultView
    let order = 0
    const walk = (rules, file, node) => {
      for (const r of rules) {
        if (r.style && r.selectorText) { list.push({ r, file, order: order++, node }); continue }
        if (!r.cssRules) continue
        const cond = r.conditionText || (r.media && r.media.mediaText)
        let on = true
        try { if (r.media) on = w.matchMedia(cond).matches; else if (r.conditionText != null && w.CSS) on = w.CSS.supports(r.conditionText) } catch (e) {}
        if (on) walk(r.cssRules, file, node)
      }
    }
    for (const sheet of d.styleSheets) {
      let rules; try { rules = sheet.cssRules } catch (e) { continue }
      const n = sheet.ownerNode
      walk(rules, (n && n.getAttribute && n.getAttribute('data-vite-dev-id')) || sheet.href || '', n)
    }
    cache = { doc: d, at: Date.now(), list }
    return list
  }
  const splitTop = (s, sep) => {
    const out = []; let depth = 0, cur = ''
    for (const ch of s) {
      if (ch === '(' || ch === '[') depth++
      if (ch === ')' || ch === ']') depth--
      if (ch === sep && depth === 0) { out.push(cur.trim()); cur = '' } else cur += ch
    }
    out.push(cur.trim()); return out
  }
  // The declarations as written. (The style object can't be used: a shorthand that holds var() reads back as empty longhands.)
  const written = (text) => splitTop(text, ';').map((x) => {
    const i = x.indexOf(':')
    if (i < 1 || x.indexOf('{') >= 0) return null
    const v = x.slice(i + 1).trim(), important = /!\s*important\s*$/.test(v)
    return { prop: x.slice(0, i).trim().toLowerCase(), value: v.replace(/!\s*important\s*$/, '').trim(), important }
  }).filter((d) => d && d.prop.indexOf('--') !== 0)
  const specificity = (sel) => {
    const s = sel.replace(/"[^"]*"|'[^']*'/g, '')
    const ids = (s.match(/#[\w-]+/g) || []).length
    const cls = (s.match(/\.[\w-]+|\[[^\]]*\]|(?<!:):(?!:)(?!where)[\w-]+/g) || []).length
    const bare = s.replace(/\[[^\]]*\]|#[\w-]+|\.[\w-]+|::?[\w-]+(\([^)]*\))?|[>+~*]/g, ' ')
    return ids * 10000 + cls * 100 + (bare.match(/[a-zA-Z][\w-]*/g) || []).length
  }
  // Every declaration that applies to this element, from style rules and the style attribute.
  const declsOf = (el) => {
    const out = []
    for (const { r, file, order, node } of rulesOf(el.ownerDocument)) {
      let spec = -1
      for (const part of splitTop(r.selectorText, ',')) { try { if (el.matches(part)) spec = Math.max(spec, specificity(part)) } catch (e) {} }
      if (spec < 0) continue
      const text = r.cssText, body = text.slice(text.indexOf('{') + 1, text.lastIndexOf('}'))
      // The rule's lines are taken from the source text when the rule can be found there.
      const src = sourceDecls(node, r.selectorText)
      for (const d of src.length ? src : written(body)) out.push({ ...d, spec, order, file, selector: r.selectorText })
    }
    const inline = el.getAttribute && el.getAttribute('style')
    if (inline) for (const d of written(inline)) out.push({ ...d, spec: 1e6, order: 1e9, file: '', selector: 'style attribute' })
    return out
  }
  // The browser drops a shorthand that holds var() (border: var(--w) var(--s)) from its own record of a rule and keeps blank longhands, so
  // the text as written is read back from the style element the dev server made the rule from.
  const norm = (x) => x.replace(/\s+/g, ' ').replace(/\s*([,>+~])\s*/g, '$1').trim()
  const srcCache = new WeakMap()
  // The lines of a rule as the file's text has them (the browser expands `border: none` into border-width: medium and the like, which no
  // file contains). The rule is found by its selectors, so the copies made for held states (`:hover` as an attribute, a list cut in two) still match.
  const sourceDecls = (node, selector) => {
    if (!node || node.tagName !== 'STYLE') return []
    const text = node.textContent || ''
    let c = srcCache.get(node)
    if (!c || c.text !== text) {
      c = { text, blocks: [] }
      for (const m of text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) c.blocks.push({ sels: new Set(norm(m[1]).split(',')), decls: written(m[2]) })
      srcCache.set(node, c)
    }
    const parts = norm(String(selector).replace(/\[data-alchemy-([a-z-]+)\]/g, ':$1')).split(',')
    const found = c.blocks.filter((x) => parts.every((p) => x.sels.has(p)))
    return found.length === 1 ? found[0].decls : [] // twice (say, also in a media query): can't tell which, so the browser's own reading is used
  }
  const winner = (list) => list.slice().sort((a, b) => (a.important - b.important) || (a.spec - b.spec) || (a.order - b.order)).pop()

  // ---- what is under the pointer ----------------------------------------------------------------------------
  const textAt = (el, x, y) => {
    const d = el.ownerDocument
    for (const n of el.childNodes) {
      if (n.nodeType !== 3 || !n.nodeValue.trim()) continue
      const range = d.createRange(); range.selectNodeContents(n)
      for (const r of range.getClientRects()) {
        if (x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1) { const b = range.getBoundingClientRect(); return { rect: b, text: n.nodeValue.trim().slice(0, 80) } }
      }
    }
    return null
  }
  const fiberOf = (el) => { for (const k in el) if (k.indexOf('__reactFiber$') === 0 || k.indexOf('__reactInternalInstance$') === 0) return el[k]; return null }
  const nameOf = (t) => !t || typeof t === 'string' ? '' : t.displayName || t.name || (t.render && (t.render.displayName || t.render.name)) || (t.type && nameOf(t.type)) || ''
  const reactOf = (el) => {
    const fib = fiberOf(el)
    if (!fib) return { names: [], source: null }
    const names = []
    for (let o = fib._debugOwner, i = 0; o && i < 12 && names.length < 5; o = o._debugOwner, i++) { const n = nameOf(o.type); if (n && !names.includes(n) && !/^(unboundStoryFn|with[A-Z]\w*|\w*Decorator|Story\w*|Provider|Consumer)$/.test(n)) names.push(n) }
    const s = fib._debugSource
    return { names, source: s && s.fileName ? { file: s.fileName, line: s.lineNumber } : null }
  }
  const rowsFor = (el, groups, rect) => {
    const w = el.ownerDocument.defaultView, cs = w.getComputedStyle(el), rows = []
    const value = {
      'Background': () => { const c = cs.backgroundColor, im = cs.backgroundImage; return im !== 'none' ? im.slice(0, 60) : c === 'rgba(0, 0, 0, 0)' ? '' : c },
      'Border': () => (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none') ? cs.borderTopWidth + ' ' + cs.borderTopStyle + ' ' + cs.borderTopColor : '',
      'Corner radius': () => cs.borderRadius === '0px' ? '' : cs.borderRadius,
      'Padding': () => cs.padding === '0px' ? '' : cs.padding,
      'Margin': () => cs.margin === '0px' ? '' : cs.margin,
      'Gap': () => (cs.display.indexOf('flex') >= 0 || cs.display.indexOf('grid') >= 0) && cs.gap !== 'normal' && cs.gap !== '0px' ? cs.gap : '',
      'Shadow': () => cs.boxShadow === 'none' ? '' : cs.boxShadow,
      'Transition': () => cs.transitionDuration.split(',').some((x) => parseFloat(x) > 0) ? cs.transition.slice(0, 300) : '',
      'Size': () => Math.round(rect.width) + ' × ' + Math.round(rect.height),
      'Colour': () => cs.color,
      'Font': () => cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(),
      'Size#': () => cs.fontSize,
      'Weight': () => cs.fontWeight,
      'Line height': () => cs.lineHeight,
      'Letter spacing': () => (cs.letterSpacing === 'normal' || cs.letterSpacing === '0px') ? '' : cs.letterSpacing,
      'Case': () => cs.textTransform === 'none' ? '' : cs.textTransform,
      'Decoration': () => cs.textDecorationLine === 'none' ? '' : cs.textDecorationLine,
    }
    const own = declsOf(el)
    const trail = []
    for (let p = el, i = 0; p && p.tagName && i < 7; p = p.parentElement, i++) trail.push({ tag: p.tagName.toLowerCase(), classes: [].slice.call(p.classList).filter((c) => /^[\w-]+$/.test(c)).slice(0, 8) })
    let parents = null
    for (const [label, re] of groups) {
      const v = (value[label === 'Size' && groups === TEXT ? 'Size#' : label] || (() => ''))()
      if (!v && !(groups === BOX && (label === 'Background' || label === 'Border' || label === 'Transition'))) continue // these two show "None" so a token can be added
      let from = el, found = own.filter((d) => re.test(d.prop)), inheritedFrom = null
      if (!found.length && INHERITED.has(label)) {
        parents = parents || []
        for (let p = el.parentElement, i = 0; p && i < 10 && !found.length; p = p.parentElement, i++) {
          const ds = declsOf(p).filter((d) => re.test(d.prop))
          if (ds.length) { found = ds; from = p; inheritedFrom = p.tagName.toLowerCase() }
        }
      }
      const win = found.length ? winner(found) : null
      const gen = !!win && /(^|\/)(dist|build|node_modules)\//.test(win.file || '') // a built copy: shown as the value's source, never edited
      const tokens = []
      if (win) for (const m of win.value.matchAll(/var\(\s*(--[\w-]+)/g)) if (!tokens.some((t) => t.name === m[1])) tokens.push({ name: m[1], value: w.getComputedStyle(from).getPropertyValue(m[1]).trim() })
      // Where a new line would go when nothing sets this: the strongest rule that belongs to a file and isn't a state (hover, focus...).
      const homes = own.filter((d) => d.file && !/:|data-alchemy/.test(d.selector.replace(/::?(before|after)/g, '')))
      const home = (!win || gen) && homes.length ? (() => { const h = homes.slice().sort((a, b) => (a.spec - b.spec) || (a.order - b.order)).pop(); return { file: h.file, selector: h.selector.slice(0, 200) } })() : null
      // A state is held (Hover...) but the value comes from a base rule: the state's own rule that would take a line of its own.
      const heldNow = [].slice.call(el.attributes).map((a) => a.name).filter((n) => n.indexOf('data-alchemy-') === 0)
      // Which state is held: Pressed also switches Hover on, so the most specific one is the one meant.
      const held = ['active', 'focus-visible', 'focus-within', 'focus', 'hover'].map((n) => 'data-alchemy-' + n).find((a) => heldNow.indexOf(a) >= 0)
      // The held state's own rule for this part (best match), wherever the value comes from: where a line for the state would go.
      let stateRule = null
      if (held) {
        const h = own.filter((d) => d.file && d.selector.indexOf('[' + held + ']') >= 0).sort((a, b) => (a.spec - b.spec) || (a.order - b.order)).pop()
        if (h) stateRule = { file: h.file, selector: h.selector.replace(/\[data-alchemy-([a-z-]+)\]/g, ':$1').slice(0, 400), state: held.slice(13) }
      }
      const stateHome = held && !(win && /data-alchemy/.test(win.selector)) ? stateRule : null
      // The value comes from the held state's own rule: the base rule's line for the same property is the "all states" choice.
      let alt = null
      if (held && win && /data-alchemy/.test(win.selector)) {
        const bs = found.filter((d) => d.file && !/data-alchemy/.test(d.selector)), bw = bs.length ? winner(bs) : null
        if (bw) alt = { declared: bw.value.slice(0, 600), file: bw.file, selector: bw.selector.slice(0, 400), prop: bw.prop, scope: 'all', state: held.slice(13) }
      }
      // The border's width, style and colour can each be set by a different line (a `border` shorthand and a `border-color`): each has its own.
      let parts = null
      if (label === 'Border') {
        const PART = { width: /^(border|border-width)$/, style: /^(border|border-style)$/, color: /^(border|border-color)$/ }
        parts = ['width', 'style', 'color'].map((part) => {
          const c = own.filter((d) => PART[part].test(d.prop)), w = c.length ? winner(c) : null
          const inState = !!w && /data-alchemy/.test(w.selector)
          const bs = inState ? c.filter((d) => d.file && !/data-alchemy/.test(d.selector)) : [], bw = bs.length ? winner(bs) : null
          return { part, state: inState, alt: bw ? { prop: bw.prop, declared: bw.value.slice(0, 600), file: bw.file, selector: bw.selector.slice(0, 400) } : null, prop: w ? w.prop : '', declared: w ? w.value.slice(0, 600) : '', file: w ? w.file : '', selector: w ? w.selector.replace(/\[data-alchemy-([a-z-]+)\]/g, ':$1').slice(0, 400) : '' }
        })
        if (parts.every((x) => !x.prop || !x.file)) parts = null
      }
      // Size: width and height are two lines of their own (each may be unset: the content or the layout decides it).
      let dims = null
      if (label === 'Size' && groups === BOX) {
        const dim = (name) => {
          const c = own.filter((d) => d.prop === name && !/data-alchemy/.test(d.selector)), w = c.length ? winner(c) : null
          return { dim: name, computed: Math.round(name === 'width' ? rect.width : rect.height), prop: w ? name : '', declared: w ? w.value.slice(0, 600) : '', file: w ? w.file : '', selector: w ? w.selector.slice(0, 400) : '' }
        }
        const h = homes.length ? homes.slice().sort((a, b) => (a.spec - b.spec) || (a.order - b.order)).pop() : null
        dims = { width: dim('width'), height: dim('height'), home: h ? { file: h.file, selector: h.selector.slice(0, 400) } : null }
      }
      rows.push({ label, trail, files: [...new Set(own.map((d) => d.file).filter(Boolean))].slice(0, 12), classes: [].slice.call(el.classList).filter((c) => /^[\w-]+$/.test(c)).slice(0, 8), dims, parts, alt, stateRule, scope: alt ? 'state' : undefined, state: held ? held.slice(13) : '', prop: win && !gen ? win.prop : '', home, stateHome, empty: !v, value: v, color: label === 'Colour' || label === 'Background' || label === 'Border', tokens, declared: win && !gen ? win.value.slice(0, 600) : '', file: win && !gen ? win.file : '', selector: win && !gen ? win.selector.replace(/\[data-alchemy-([a-z-]+)\]/g, ':$1').slice(0, 400) : '', inheritedFrom })
    }
    return rows
  }
  const measure = (el, x, y) => {
    const d = el.ownerDocument
    if (!el || el === d.documentElement || el === d.body || el.id === 'storybook-root' || el.id === 'root') return null
    const t = textAt(el, x, y)
    const rect = t ? t.rect : el.getBoundingClientRect()
    const react = reactOf(el)
    return {
      part: t ? 'text' : 'box', text: t ? t.text : '', tag: el.tagName.toLowerCase(), key: JSON.stringify(locate(el)), locator: locate(el),
      rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      anchor: (() => { const a = el.getBoundingClientRect(); return { left: a.left, top: a.top, width: a.width, height: a.height } })(),
      rows: rowsFor(el, t ? TEXT : BOX, rect), components: react.names, source: react.source,
    }
  }

  // ---- highlight and messages ---------------------------------------------------------------------------------
  // The part whose drawer is open stays outlined (the hover outline takes over while the pointer is on another part).
  let pinned = null
  const pinnedInfos = () => {
    try {
      const d = f.contentDocument
      if (!pinned) return []
      let els = []
      if (pinned.locator) { const el = resolve(d, pinned.locator); if (el) els = [el] }
      else if (pinned.selectors) {
        // The first selector that finds something: the whole rule, else its outer parts.
        pinLevel = -1
        for (let k = 0; k < pinned.selectors.length && !els.length; k++) { try { els = [...d.querySelectorAll(pinned.selectors[k])].slice(0, 30) } catch (x) {} if (els.length) pinLevel = k }
      }
      return els.map((el) => {
        let r = el.getBoundingClientRect()
        if (pinned.part === 'text') { const g = d.createRange(); g.selectNodeContents(el); r = g.getBoundingClientRect() }
        return r.width || r.height ? { rect: r, part: pinned.part } : null
      }).filter(Boolean)
    } catch (x) { return [] }
  }
  // Its own outlines, apart from the hover one, so nothing the pointer does can remove them.
  const pinEls = []
  let pinLevel = -1, pinSaid = ''
  const drawPin = () => {
    const infos = pinnedInfos()
    if (pinned && pinned.selectors) { const said = infos.length + ':' + pinLevel; if (said !== pinSaid) { pinSaid = said; up({ alchemy: 'pinned', n: infos.length, level: pinLevel }) } }
    infos.forEach((info, n) => {
      let el = pinEls[n]
      if (!el) { el = pinEls[n] = document.createElement('div'); document.body.appendChild(el) }
      const r = info.rect
      el.style.cssText = 'display:block;position:fixed;pointer-events:none;z-index:2147483646;left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px;'
        + 'background:rgba(77,138,255,.2);outline:2px solid #4d8aff;'
    })
    for (let n = infos.length; n < pinEls.length; n++) pinEls[n].style.display = 'none'
  }
  const show = (info) => {
    if (!info) { hi.style.display = 'none'; return }
    const r = info.rect
    hi.style.cssText = 'display:block;position:fixed;pointer-events:none;z-index:2147483647;left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px;'
      + 'background:rgba(77,138,255,.2);outline:2px solid #4d8aff;'
  }
  const report = (e, el, refreshOnly) => {
    last = { el, x: e.clientX, y: e.clientY }
    const info = measure(el, e.clientX, e.clientY)
    show(info)
    up(info ? { alchemy: 'hover', x: e.clientX, y: e.clientY, info, refresh: !!refreshOnly } : { alchemy: 'leave' })
  }
  // While inspecting, a transparent shield covers the story: it gets no pointer events, so its own hover and click states don't fire.
  // The element under the pointer is found with elementFromPoint instead.
  let raf = 0
  const clear = () => { show(null); up({ alchemy: 'leave' }); prev = null; aimSince = 0 }
  // Heading for the card? Then parts crossed on the way don't take the card away (see the app's card rect). Gives up after 700 ms.
  const towardCard = (x, y) => {
    if (!cardRect || !prev) return false
    const vx = x - prev.x, vy = y - prev.y, v = Math.hypot(vx, vy)
    if (v < 1) return false
    const wx = Math.min(Math.max(x, cardRect.left), cardRect.right) - x, wy = Math.min(Math.max(y, cardRect.top), cardRect.bottom) - y, w = Math.hypot(wx, wy)
    return w < 1 || (vx * wx + vy * wy) / (v * w) > 0.6
  }
  shield.addEventListener('mousemove', (e) => {
    if (!on) return
    const toward = towardCard(e.clientX, e.clientY)
    prev = { x: e.clientX, y: e.clientY }
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(() => {
      let el = null; try { el = f.contentDocument.elementFromPoint(e.clientX, e.clientY) } catch (x) {}
      if (!el) return clear()
      const part = textAt(el, e.clientX, e.clientY) ? 'text' : 'box'
      if (toward && last && last.el && (el !== last.el || part !== last.part)) { if (!aimSince) aimSince = Date.now(); if (Date.now() - aimSince < 700) return } else aimSince = 0
      last = null; report(e, el); last.part = part
    })
  })
  // Build tab: the part under the pointer is also reported as a layer (the nearest element with a data-id), a click picks it, and the app can outline layers (Change 33).
  let layerMode = false, layerSeen = null, layerHover = null, layerSel = null
  // The theme the user chose in the Build tab: the tokens' themes are keyed by a data-theme attribute, set on every element that has one (else on the page).
  let themeWant = ''
  const applyTheme = () => { if (!themeWant) return; try { const dd = f.contentWindow.document, els = [].slice.call(dd.querySelectorAll('[data-theme]')); if (!els.length) els.push(dd.documentElement); els.forEach((el) => { if (el.getAttribute('data-theme') !== themeWant) el.setAttribute('data-theme', themeWant) }) } catch (x) {} }
  // The element a layer id names. A text layer of a boxed element (`<id>~t`) has no element of its own: it is the element's own text, so it names the element.
  const byId = (id) => { id = String(id ?? '').slice(0, 80).replace(/~t$/, ''); try { return id ? f.contentWindow.document.querySelector('[data-id="' + id.replace(/["\\]/g, '') + '"]') : null } catch (x) { return null } }
  // Layers added, removed or moved in the Build tab before Save: drawn at once as temporary elements, since the code is only rewritten at Save. They are not part of the story's own tree.
  let showEdits = true // the Build tab's unsaved edits (temporary style, layers, text) are drawn only while the Build tab is open
  let struct = null, structSig = '', blanked = [], attrList = [], attrOrig = {}
  const attrKey = (a) => a.id + '|' + a.name
  const attrRead = (id, name) => { const el = byId(id); if (!el) return undefined; if (name === 'placeholder') return el.getAttribute('placeholder') || ''; const t = [].filter.call(el.childNodes, (n) => n.nodeType === 3 && n.nodeValue.trim())[0]; return t ? t.nodeValue : el.children.length ? undefined : el.textContent }
  const attrSet = (id, name, v) => { const el = byId(id); if (!el || v === undefined) return; try { if (name === 'placeholder') { if (/^(input|textarea)$/i.test(el.tagName)) el.setAttribute('placeholder', String(v).slice(0, 200)) } else { const t = [].filter.call(el.childNodes, (n) => n.nodeType === 3 && n.nodeValue.trim())[0]; if (t) t.nodeValue = String(v).slice(0, 400); else if (!el.children.length) el.textContent = String(v).slice(0, 400) } } catch (x) {} }
  const applyAttrs = () => { // text and placeholder changes, drawn on the element and put back as they were when the Build tab is left
    const want = {}; if (showEdits) attrList.forEach((a) => { want[attrKey(a)] = a })
    for (const k of Object.keys(attrOrig)) if (!want[k]) { const o = attrOrig[k]; attrSet(o.id, o.name, o.orig); delete attrOrig[k] }
    for (const k of Object.keys(want)) { const a = want[k]; if (!(k in attrOrig)) { const orig = attrRead(a.id, a.name); if (orig === undefined) continue; attrOrig[k] = { id: a.id, name: a.name, orig } } if (attrRead(a.id, a.name) !== a.value) attrSet(a.id, a.name, a.value) }
  }
  const applyStruct = () => {
    if (!struct) return
    const S = showEdits ? struct : { added: [], removed: [] } // @@
    try {
      const d = f.contentWindow.document, miss = S.added.some((a) => !d.querySelector('[data-alchemy-temp][data-id="' + String(a.id).replace(/["\\]/g, '') + '"]'))
      const sig = JSON.stringify(S)
      if (sig === structSig && !miss) return
      structSig = sig
      // A component layer is a frame that has taken seconds to load: when only the layers around it changed it stays where it is, instead of going blank and loading again.
      const keyOf = (a) => JSON.stringify([a.story ?? '', a.args ?? {}]), keep = new Map()
      for (const a of S.added) { if (a.type !== 'component') continue; const x = d.querySelector('div[data-alchemy-temp][data-id="' + String(a.id).replace(/["\\]/g, '') + '"]'); if (x && x.__key === keyOf(a)) keep.set(String(a.id).slice(0, 80), x) }
      ;[].slice.call(d.querySelectorAll('[data-alchemy-temp]')).forEach((x) => { for (const k of keep.values()) if (x === k || k.contains(x)) return; x.remove() })
      let st = d.getElementById('alchemy-struct'); if (!st) { st = d.createElement('style'); st.id = 'alchemy-struct'; d.head.appendChild(st) }
      const gone = S.removed.filter((x) => !/~t$/.test(x)).map((x) => '[data-id="' + x.replace(/["\\<>]/g, '') + '"]{display:none!important}').join('')
      if (st.textContent !== gone) st.textContent = gone
      blanked.forEach((n) => { try { n.nodeValue = n.__alchemyText } catch (z) {} }); blanked = []
      S.removed.filter((x) => /~t$/.test(x)).forEach((x) => { const p = byId(x); if (p) [].slice.call(p.childNodes).filter((n) => n.nodeType === 3).forEach((n) => { n.__alchemyText = n.nodeValue; n.nodeValue = ''; blanked.push(n) }) })
      for (const a of S.added) {
        const parent = byId(a.parent); if (!parent) continue
        const kept = keep.get(String(a.id).slice(0, 80))
        if (kept) { // same story and props: only its style and place may have changed
          const c2 = String(a.css ?? ''); kept.__css = c2
          if (c2.length < 4000 && !/[<>{}]/.test(c2)) { kept.style.cssText = c2; kept.style.position = 'relative'; if (!kept.__own('width')) kept.style.width = kept.__fitW || '100%'; if (!kept.__own('height')) kept.style.height = kept.__fitH || '40px' }
          const b2 = a.before ? (/~t$/.test(a.before) ? (byId(a.before) || parent).firstChild : byId(a.before)) : null
          if (kept.parentNode !== parent || (b2 && b2.parentNode === parent && kept.nextSibling !== b2)) { if (b2 && b2.parentNode === parent) parent.insertBefore(kept, b2); else parent.appendChild(kept) }
          continue
        }
        const el = d.createElement(a.type === 'text' ? 'span' : 'div')
        el.setAttribute('data-alchemy-temp', '1'); el.setAttribute('data-id', String(a.id).slice(0, 80))
        if (a.type === 'text') el.textContent = String(a.text ?? '').slice(0, 400)
        const css = String(a.css ?? '')
        if (css.length < 4000 && !/[<>{}]/.test(css.replace(/url\("data:image\/svg\+xml[^"]*"\)/g, ''))) el.style.cssText = css
        if (a.type === 'icon' && /^data:image\/svg\+xml/.test(String(a.src ?? '')) && a.src.length < 300000) { el.setAttribute('role', 'img'); el.style.cssText += ';display:inline-block;flex:none;width:16px;height:16px;background-color:currentColor;-webkit-mask:url("' + a.src.replace(/"/g, '%22') + '") center / contain no-repeat;mask:url("' + a.src.replace(/"/g, '%22') + '") center / contain no-repeat;' + css }
        if (a.type === 'component') {
          const sid = String(a.story ?? '').replace(/[^\w.-]/g, '').slice(0, 200)
          if (sid) { // the component itself: its own story in a frame that grows to fit it
            const fr = d.createElement('iframe'); fr.src = '/iframe.html?id=' + encodeURIComponent(sid) + '&viewMode=story'
            fr.setAttribute('data-alchemy-temp', '1'); fr.style.cssText = 'border:0;background:transparent;width:100%;height:40px;pointer-events:none;color-scheme:normal;position:absolute;left:0;top:0'; el.style.position = 'relative'; el.__key = keyOf(a); el.__css = css; const own = (p) => { const m = new RegExp('(^|;)\\s*' + p + '\\s*:\\s*([^;]*)').exec(el.__css); return !!m && !/^(auto|fit-content|max-content|min-content)\b/.test(m[2].trim()) }; el.__own = own; if (!own('width')) el.style.width = '100%'; if (!own('height')) el.style.height = '40px'
            // The frame is the size of the component itself, not of the story page around it (its margin, padding and background panel): measured at a large size, from what is painted, ignoring panels that fill the page.
            const fit = () => { try {
              const dd = fr.contentDocument, root = dd.getElementById('storybook-root') || dd.body, cw = fr.contentWindow
              fr.style.width = '1000px'; fr.style.height = '700px'; void fr.offsetWidth; dd.body.style.cssText += ';margin:0;padding:0;display:block'; dd.body.style.setProperty('background', 'transparent', 'important'); dd.documentElement.style.setProperty('background', 'transparent', 'important'); dd.documentElement.style.overflow = 'hidden'; dd.body.style.transform = 'none'; root.style.cssText += ';position:absolute;left:0;top:0;width:max-content;max-width:none;margin:0;padding:0'; void dd.body.offsetWidth
              let L = 1e9, T = 1e9, R = -1e9, B = -1e9
              const add = (r) => { if (r.width < 1 && r.height < 1) return; L = Math.min(L, r.left); T = Math.min(T, r.top); R = Math.max(R, r.right); B = Math.max(B, r.bottom) }
              const all = [].slice.call(dd.body.querySelectorAll('*')).filter((e) => !/^(script|style|link|meta|noscript)$/i.test(e.tagName)).slice(0, 3000) // the story's root and anything it draws outside it (a tooltip's bubble)
              for (const e of all) {
                const r = e.getBoundingClientRect(), c = cw.getComputedStyle(e)
                if (!r.width && !r.height && e.id && r.right > 0 && r.bottom > 0) { add({ left: r.left - 3, top: r.top - 3, right: r.left + 3, bottom: r.top + 3, width: 6, height: 6 }); continue } // an anchor with no size (a tooltip's trigger): kept inside the frame, or the tooltip is never shown
                if ((!r.width && !r.height) || r.right <= 0 || r.bottom <= 0) continue // nothing, or measuring helpers parked off the page
                const own = [].some.call(e.childNodes, (n) => n.nodeType === 3 && n.nodeValue.trim())
                if (own) { const g = dd.createRange(); g.selectNodeContents(e); add(g.getBoundingClientRect()); continue }
                if (/^(svg|img|canvas|input|video|textarea)$/i.test(e.tagName)) { add(r); continue }
                const painted = (c.backgroundColor && !/rgba?\(.*,\s*0\)$|transparent/.test(c.backgroundColor)) || c.backgroundImage !== 'none' || ['Top', 'Right', 'Bottom', 'Left'].some((k) => parseFloat(c['border' + k + 'Width']) > 0 && c['border' + k + 'Style'] !== 'none') || c.boxShadow !== 'none'
                if (painted && r.width < 0.98 * cw.innerWidth) add(r)
              }
              if (R < L) { if (!el.__own('width')) el.style.width = '100%'; if (!el.__own('height')) el.style.height = Math.max(dd.body.scrollHeight, 16) + 'px'; fr.style.width = '100%'; fr.style.height = el.style.height; return }
              dd.body.style.transform = 'translate(' + -Math.floor(L) + 'px,' + -Math.floor(T) + 'px)'
              // The layer takes the component's own size; the frame is larger than that (room for a bubble to take its natural width) and overflows it, unseen and ignoring the pointer.
              const W = Math.ceil(R - L), H = Math.ceil(B - T)
              el.__fitW = W + 'px'; el.__fitH = H + 'px'; if (!el.__own('width')) el.style.width = el.__fitW; if (!el.__own('height')) el.style.height = el.__fitH // a size set on the layer in the Build tab wins over the measured one
              fr.style.width = (W + 160) + 'px'; fr.style.height = (H + 24) + 'px'
            } catch (z) {} }
            // The props set on the layer go to the framed story as Storybook's own args message, once it has drawn (and again, in case it was not listening yet).
            const args = {}; if (a.args && typeof a.args === 'object') for (const k of Object.keys(a.args).slice(0, 30)) { const v = a.args[k]; if (/^[\w-]{1,60}$/.test(k) && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') && v !== '') args[k] = String(v).length < 400 ? v : '' }
            const push = () => { if (!Object.keys(args).length) return; try { fr.contentWindow.postMessage(JSON.stringify({ key: 'storybook-channel', event: { id: 'alchemy-' + Math.random().toString(36).slice(2), type: 'updateStoryArgs', args: [{ storyId: sid, updatedArgs: args }], from: 'alchemy' } }), location.origin) } catch (z) {} }
            fr.addEventListener('load', () => { // a component may draw late (a bubble waits for its position, two frames load slowly together): measured again every 0.7 s for 40 s
              fit(); push(); let n = 0; const iv = setInterval(() => { if (!fr.isConnected || ++n > 57) return clearInterval(iv); fit(); if (n < 5) push() }, 700)
            })
            el.appendChild(fr)
          } else el.textContent = String(a.name ?? 'Component').slice(0, 60)
        }
        const b = a.before ? (/~t$/.test(a.before) ? (byId(a.before) || parent).firstChild : byId(a.before)) : null
        if (b && b.parentNode === parent) parent.insertBefore(el, b); else parent.appendChild(el)
      }
    } catch (x) {}
  }
  // An unsaved edit names a layer by its data-id. If the story draws no element with it (the id changed since the design was saved, or the story shows another part), the edit has nothing to show on:
  // the app is told, once per change, so it can say so instead of leaving the preview looking unchanged.
  let missingSaid = '[]', missingSeen = ''
  const checkMissing = () => {
    try {
      const ids = showEdits ? [...new Set([...String(liveCss).matchAll(/\[data-id="([^"]{1,80})"\]/g)].map((m) => m[1]))] : []
      const miss = ids.filter((id) => !byId(id)).sort(), sig = JSON.stringify(miss)
      if (sig !== missingSeen) { missingSeen = sig; return } // the same answer twice in a row: the story has finished drawing
      if (sig !== missingSaid) { missingSaid = sig; up({ alchemy: 'liveMissing', ids: miss.slice(0, 20) }) }
    } catch (x) {}
  }
  const layerBox = (n) => { let b = layerBoxes[n]; if (!b) { b = layerBoxes[n] = document.createElement('div'); document.body.appendChild(b) } return b }
  const layerBoxes = []
  const drawLayers = () => {
    ;[layerSel, layerHover].forEach((id, n) => {
      const b = layerBox(n); let el = null
      el = byId(id)
      if (!el) { b.style.display = 'none'; return }
      const r = el.getBoundingClientRect()
      b.style.cssText = 'display:block;position:fixed;pointer-events:none;z-index:2147483645;left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px;'
        + (n === 0 ? 'outline:2px solid #4d8aff;background:rgba(77,138,255,.12);' : 'outline:1px dashed #4d8aff;background:rgba(77,138,255,.08);')
    })
  }
  // The Build tab's layers that the code does not mark with a data-id are named by the same rule the draft page used (a hash of the parent's id, the tag and the position),
  // so a layer saved from a draft finds its part in the real story. Only while the Build tab is in use.
  const hh = (x) => { let n = 5381; for (let i = 0; i < x.length; i++) n = ((n * 33) ^ x.charCodeAt(i)) >>> 0; return n.toString(36) }
  let lastTree = '', pendingTree = '' // a tree is reported once it has stayed the same for two checks: a reload of the story (a saved style file) briefly draws part of it, and that must not become the layers
  // The component's own outermost element (the same one the Build tab's layers start from): used to read which classes and attributes a state or prop value puts on it.
  const rootEl = () => {
    let first = null; try { const r = f.contentDocument.getElementById('storybook-root'); first = r && r.firstElementChild } catch (x) {}
    if (!first) return null
    const trap = (c) => c.getAttribute('data-testid') === 'focusTrap' || /focusTrap/.test(String(c.className || ''))
    const sbw = (e) => e && /multiple-?story-?elements|sb-show|storybook-?(root|wrapper)/i.test(String(e.className || ''))
    for (let i = 0; i < 4 && sbw(first); i++) { const k = [].filter.call(first.children, (c) => !trap(c)); if (k.length !== 1) break; first = k[0] }
    while (first && !String(first.className || '').trim() && !first.getAttribute('data-id') && first.children.length === 1 && first.tagName === 'DIV') first = first.firstElementChild
    return first
  }
  const stamp = () => {
    let first = null; try { const r = f.contentDocument.getElementById('storybook-root'); first = r && r.firstElementChild } catch (x) {}
    if (!first) return
    // Storybook decorators wrap the component in plain divs (no class, one child, no mark of their own): the component is the first element inside them,
    // as on the draft page, so the ids below come out the same as the layers' ids.
    // The Storybook helper that wraps a story (a focus trap and a wrapper div) is not part of the component either.
    const trap = (c) => c.getAttribute('data-testid') === 'focusTrap' || /focusTrap/.test(String(c.className || ''))
    const sbw = (e) => e && /multiple-?story-?elements|sb-show|storybook-?(root|wrapper)/i.test(String(e.className || ''))
    for (let i = 0; i < 4 && sbw(first); i++) { const k = [].filter.call(first.children, (c) => !trap(c)); if (k.length !== 1) break; first = k[0] }
    while (first && !String(first.className || '').trim() && !first.getAttribute('data-id') && first.children.length === 1 && first.tagName === 'DIV') first = first.firstElementChild
    if (!first) return
    let count = 0
    // A leaf with text is a text layer, unless it has a box of its own (a button, a badge, a field): then it is a frame that also has text.
    const boxed = (el, tag) => { if (/^(button|input|textarea|select|summary)$/.test(tag)) return true; try { const c = el.ownerDocument.defaultView.getComputedStyle(el); const alpha = (/rgba?\(([^)]*)\)/.exec(c.backgroundColor) || [])[1]; const a = alpha ? (alpha.split(',')[3] === undefined ? 1 : parseFloat(alpha.split(',')[3])) : 0; return a > 0 || parseFloat(c.borderTopWidth) > 0 || parseFloat(c.borderBottomWidth) > 0 || parseFloat(c.paddingTop) > 0 || parseFloat(c.paddingLeft) > 0 } catch (x) { return false } }
    const walk = (el, pid, idx, rep, dep) => {
      const tag = el.tagName.toLowerCase()
      if (count >= 110) return
      count++
      let id = el.getAttribute('data-id')
      if (!id) { id = 'a' + hh(pid + '/' + tag + ':' + (rep ? '*' : idx)); el.setAttribute('data-id', id) }
      const kids = tag === 'svg' ? [] : [].filter.call(el.children, (c) => ['script', 'style', 'option', 'noscript'].indexOf(c.tagName.toLowerCase()) < 0 && !trap(c) && !c.hasAttribute('data-alchemy-temp'))
      const tags = {}, seen = {}, out = []
      kids.forEach((c) => { const g = c.tagName.toLowerCase(); tags[g] = (tags[g] || 0) + 1 })
      kids.forEach((c, i) => {
        const g = c.tagName.toLowerCase(), r2 = tags[g] >= 4 && !c.getAttribute('data-id')
        let cid = c.getAttribute('data-id')
        if (!cid && r2) { cid = 'a' + hh(id + '/' + g + ':*'); c.setAttribute('data-id', cid) }
        if (cid && seen[cid]) return
        if (cid) seen[cid] = 1
        if (dep >= 8) return
        const n = walk(c, id, i, r2, dep + 1)
        if (n) out.push(n)
      })
      const text = !kids.length ? [].filter.call(el.childNodes, (x) => x.nodeType === 3).map((x) => x.textContent).join('').trim() || (tag === 'svg' ? '' : [].filter.call(el.childNodes, (x) => x.nodeType === 1 && !x.hasAttribute('data-alchemy-temp')).length ? '' : (el.textContent || '').trim()) : ''
      // A boxed element with text (a button) is a frame with a text layer inside it; the text has no element, so its id is the element's plus `~t`.
      const split = text && boxed(el, tag) && !/^(input|textarea|select)$/.test(tag)
      if (split) out.push({ id: id + '~t', type: 'text', name: text.slice(0, 30), style: {}, text: text.slice(0, 400), children: [] })
      return { id, src: el.getAttribute('data-src') || undefined, nth: el.parentElement ? [].indexOf.call(el.parentElement.children, el) + 1 : undefined, placeholderStyle: tag === 'input' || tag === 'textarea' ? (() => { try { const c = el.ownerDocument.defaultView.getComputedStyle(el, '::placeholder'); return { color: c.color, fontFamily: c.fontFamily, fontSize: c.fontSize, fontWeight: c.fontWeight } } catch (x) { return undefined } })() : undefined, placeholder: tag === 'input' || tag === 'textarea' ? (el.getAttribute('placeholder') || '') : undefined, svg: tag === 'svg' ? true : undefined, type: text && !split && !boxed(el, tag) ? 'text' : 'frame', name: el.getAttribute('data-layer') || el.getAttribute('aria-label') || (rep ? tag : text ? text.slice(0, 30) : tag === 'svg' ? 'Icon' : tag), style: {}, text: split ? '' : text.slice(0, 400), children: out }
    }
    const tree = walk(first, '', 0, false, 0)
    const sig = JSON.stringify(tree)
    if (tree && sig !== lastTree) { if (sig !== pendingTree) { pendingTree = sig; return } lastTree = sig; pendingTree = ''; up({ alchemy: 'layerTree', tree }) } // the elements the real story draws: the Build tab's layers
  }
  setInterval(() => { applyAttrs(); if (layerMode) { applyStruct(); stamp() } if (layerSel || layerHover) drawLayers() }, 250) // the story can move (a menu opens, the page scrolls)
  const layerAt = (e) => { let el = null; try { el = f.contentDocument.elementFromPoint(e.clientX, e.clientY) } catch (x) {} const l = el && el.closest ? el.closest('[data-id]') : null; return l ? l.getAttribute('data-id') : null }
  shield.addEventListener('mousemove', (e) => { if (!layerMode) return; const id = layerAt(e); if (id !== layerSeen) { layerSeen = id; up({ alchemy: 'layerHover', id }) } })
  shield.addEventListener('click', (e) => { if (!layerMode) return; const id = layerAt(e); if (id) up({ alchemy: 'layerClick', id }) })
  shield.addEventListener('mouseleave', () => { if (layerMode && layerSeen !== null) { layerSeen = null; up({ alchemy: 'layerHover', id: null }) } })
  shield.addEventListener('mouseleave', clear)
  shield.addEventListener('wheel', (e) => { try { f.contentWindow.scrollBy(e.deltaX, e.deltaY) } catch (x) {} }, { passive: true })

  // The background the app asked for; the story page is painted with it once loaded and again whenever it changes.
  const sum = (t) => { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return h } // the app compares this with what it sent
  let want = 'transparent', paint = () => {}, edits = '', applyEdits = () => {}, liveCss = '', applyLive = () => {}
  addEventListener('message', (e) => {
    if (e.source === f.contentWindow) { if (typeof e.data === 'string') up(e.data); return } // Storybook to the app
    if (e.source !== parent || !appOrigin || e.origin !== appOrigin) return
    if (typeof e.data === 'string') { try { f.contentWindow.postMessage(e.data, location.origin) } catch (x) {} } // the app to Storybook
    else if (e.data && e.data.alchemy === 'bg') { want = typeof e.data.color === 'string' && e.data.color.length < 80 && !/[;{}<>]/.test(e.data.color) ? e.data.color : 'transparent'; paint() }
    else if (e.data && e.data.alchemy === 'overrides') { edits = typeof e.data.css === 'string' && e.data.css.length < 200000 ? e.data.css : ''; applyEdits() }
    else if (e.data && e.data.alchemy === 'live') { liveCss = typeof e.data.css === 'string' && e.data.css.length < 100000 && !/[<>]/.test(e.data.css) ? e.data.css : ''; applyLive() }
    else if (e.data && e.data.alchemy === 'layers') { layerMode = !!e.data.mode; if (!layerMode) { lastTree = ''; pendingTree = '' }; layerSel = e.data.select ?? null; layerHover = e.data.hover ?? null; if (layerMode) stamp(); drawLayers() }
    else if (e.data && e.data.alchemy === 'force') force({ state: e.data.state, on: !!e.data.on, locator: e.data.locator })
    else if (e.data && e.data.alchemy === 'main') forceMain(e.data.state)
    else if (e.data && e.data.alchemy === 'rootAttrs') { const el = rootEl(), at = {}; if (el) [].forEach.call(el.attributes, (a) => { if (!/^(class|style|data-src|data-id|data-layer|data-alchemy.*)$/.test(a.name)) at[a.name] = a.value }); up({ alchemy: 'rootAttrs', req: e.data.req, classes: el ? [].slice.call(el.classList).filter((c) => !/^force-|^alchemy-/.test(c)) : [], attrs: at }) }
    else if (e.data && e.data.alchemy === 'unforce') { forced = forced.filter((x) => x.id !== e.data.id); refresh() }
    else if (e.data && e.data.alchemy === 'pin') { pinSaid = ''; pinned = validLocator(e.data.locator) ? { locator: e.data.locator, part: e.data.part === 'text' ? 'text' : 'box' } : Array.isArray(e.data.selectors) && e.data.selectors.length < 12 && e.data.selectors.every((x) => typeof x === 'string' && x.length < 500) ? { selectors: e.data.selectors.slice(), part: e.data.part === 'text' ? 'text' : 'box' } : null; drawPin() }
    else if (e.data && e.data.alchemy === 'locate') { // the app asks about a layer: the element carrying that data-id, described like a hovered part (Change 33)
      const id = String(e.data.dataId ?? '').slice(0, 80), el = byId(id)
      // The element as the files draw it: the temporary style of unsaved edits is taken away while it is read (no paint in between), so reading a layer never turns an unsaved edit into its saved value.
      let liveSt = null, liveKeep = ''; try { liveSt = f.contentWindow.document.getElementById('alchemy-live'); liveKeep = liveSt ? liveSt.textContent : ''; if (liveSt) liveSt.textContent = '' } catch (x) {}
      let info = null; try { if (el) { const r = el.getBoundingClientRect(); info = measure(el, r.left + r.width / 2, r.top + r.height / 2) } } catch (x) {}
      // What the element has now, for the Build tab's fields: the lines as written (so a token stays var(--token)) and the browser's own values for what no line says.
      const declared = {}, computed = {}, vars = {}
      try {
        if (el) {
          const win = {}; for (const d of declsOf(el)) { const w = win[d.prop]; if (!w || (d.important - w.important) || (d.spec - w.spec) || (d.order - w.order) > 0) win[d.prop] = d }
          for (const k of Object.keys(win)) declared[k] = win[k].value
          const cs = f.contentWindow.getComputedStyle(el)
          const four = (p, s) => { const v = ['top', 'right', 'bottom', 'left'].map((x) => cs.getPropertyValue(p + '-' + x + (s || ''))); return v.every((x) => x === v[0]) ? v[0] : (v[0] === v[2] && v[1] === v[3] ? v[0] + ' ' + v[1] : v.join(' ')) }
          ;['width', 'height', 'min-width', 'max-width', 'gap', 'opacity', 'background-color', 'color', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-align', 'box-shadow', 'overflow', 'align-items', 'justify-content', 'flex-wrap', 'flex-direction', 'display', 'border-top-width', 'border-top-style', 'border-top-color', 'min-height', 'max-height', 'align-self', 'flex-grow', 'flex-shrink', 'position', 'top', 'right', 'bottom', 'left', 'z-index', 'cursor', 'fill', 'stroke', 'font-style', 'text-transform', 'text-decoration-line', 'white-space', 'text-overflow', 'transform', 'pointer-events', 'box-sizing', 'filter'].forEach((p) => { computed[p] = cs.getPropertyValue(p) }); if (String(el.tagName).toLowerCase() === 'svg' || el.closest('svg')) computed.__svg = '1'
          computed.padding = four('padding'); computed.margin = four('margin')
          ;['top', 'right', 'bottom', 'left'].forEach((x) => { computed['padding-' + x] = cs.getPropertyValue('padding-' + x); computed['margin-' + x] = cs.getPropertyValue('margin-' + x) })
          ;['top-left', 'top-right', 'bottom-right', 'bottom-left'].forEach((x) => { computed['border-' + x + '-radius'] = cs.getPropertyValue('border-' + x + '-radius') })
          // The value each custom property named in those lines has here, after following every var() in it (the browser has already done that).
          for (const v of Object.values(declared)) for (const m of String(v).matchAll(/var\(\s*(--[\w-]+)/g)) vars[m[1]] = cs.getPropertyValue(m[1]).trim().slice(0, 200)
          const rr = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((x) => cs.getPropertyValue('border-' + x + '-radius')); computed['border-radius'] = rr.every((x) => x === rr[0]) ? rr[0] : rr.join(' ')
        }
      } catch (x) {}
      try { if (liveSt) liveSt.textContent = liveKeep } catch (x) {}
      up({ alchemy: 'located', dataId: id, info, declared, computed, vars })
    }
    else if (e.data && e.data.alchemy === 'attr') { // a change shown at once on an element: only the placeholder text, which no style can change
      const id = String(e.data.dataId ?? '').slice(0, 80), el = byId(id)
      try { if (el && e.data.name === 'placeholder' && /^(input|textarea)$/i.test(el.tagName)) el.setAttribute('placeholder', String(e.data.value ?? '').slice(0, 200)); else if (el && e.data.name === 'text') { const v = String(e.data.value ?? '').slice(0, 400), t = [].filter.call(el.childNodes, (n) => n.nodeType === 3 && n.nodeValue.trim())[0]; if (t) t.nodeValue = v; else if (!el.children.length) el.textContent = v } } catch (x) {}
    }
    else if (e.data && e.data.alchemy === 'structure') { struct = { added: Array.isArray(e.data.added) ? e.data.added.slice(0, 60) : [], removed: Array.isArray(e.data.removed) ? e.data.removed.slice(0, 200).map(String) : [] }; structSig = ''; applyStruct() }
    else if (e.data && e.data.alchemy === 'liveCheck') { // which written values the page already shows from the files: with the temporary style taken away for an instant (no paint in between), is each computed value the same?
      const el = byId(e.data.dataId), done = []
      try {
        const st = f.contentWindow.document.getElementById('alchemy-live'), keep = st ? st.textContent : ''
        if (el && st && e.data.props && typeof e.data.props === 'object') {
          const cs = f.contentWindow.getComputedStyle(el), want = {}
          for (const p of Object.keys(e.data.props).slice(0, 20)) if (/^[a-z-]+$/.test(p)) want[p] = cs.getPropertyValue(p)
          st.textContent = ''
          for (const p of Object.keys(want)) if (cs.getPropertyValue(p) === want[p]) done.push(p)
          st.textContent = keep
        }
      } catch (x) {}
      up({ alchemy: 'liveSeen', dataId: String(e.data.dataId ?? '').slice(0, 80), done })
    }
    else if (e.data && e.data.alchemy === 'edits') { showEdits = !!e.data.on; applyLive(); applyStruct(); applyAttrs() }
    else if (e.data && e.data.alchemy === 'attrs') { attrList = Array.isArray(e.data.list) ? e.data.list.slice(0, 100).filter((a) => a && typeof a.id === 'string' && /^(text|placeholder)$/.test(a.name) && typeof a.value === 'string') : []; applyAttrs() }
    else if (e.data && e.data.alchemy === 'setTheme') { themeWant = /^[\w-]{0,40}$/.test(String(e.data.theme ?? '')) ? String(e.data.theme ?? '') : ''; applyTheme() }
    else if (e.data && e.data.alchemy === 'vars') { // the value each named custom property has on that element now (the theme the story is drawn in)
      const id = String(e.data.dataId ?? '').slice(0, 80), el = byId(id), vars = {}
      try { if (el) { const cs = f.contentWindow.getComputedStyle(el); for (const n of [].concat(e.data.names || []).slice(0, 20)) if (/^--[\w-]+$/.test(String(n))) vars[n] = cs.getPropertyValue(n).trim().slice(0, 200) } } catch (x) {}
      up({ alchemy: 'varsAre', vars })
    }
    else if (e.data && e.data.alchemy === 'clearForced') { forced = []; refresh() }
    else if (e.data && e.data.alchemy === 'card') { const r = e.data.rect; cardRect = r && [r.left, r.top, r.right, r.bottom].every(Number.isFinite) ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null }
    else if (e.data && e.data.alchemy === 'inspect') { on = !!e.data.on; shield.style.display = on ? 'block' : 'none'; if (!on) clear() }
  })
  // Tell the app how tall the story is, so the preview can be as short as it can be without cutting anything off.
  let sized = 0
  const reportHeight = () => {
    try {
      const d = f.contentDocument, b = d && d.body
      if (!b) return
      // The height of what the story draws, not of the page: a body that is as tall as the window (min-height: 100vh, often with the story centred in it)
      // would be as tall as the preview, and the preview grows to fit it, again and again. So the body's children are measured, and the body's own padding and margin added.
      // Things fixed to the window (a toast, a dialog) are counted by their own height plus their distance from the edge they stick to, and shadows get their room.
      const cs = getComputedStyle(b), num = (v) => parseFloat(v) || 0
      let top = Infinity, bottom = 0, fixed = 0, stuck = [], above = 0, below = 0
      const skip = (c, k) => k.display === 'none' || /^(SCRIPT|STYLE|LINK)$/.test(c.tagName)
      for (const c of b.children) {
        const k = getComputedStyle(c)
        if (skip(c, k) || k.position === 'fixed') continue
        const r = c.getBoundingClientRect(), tall = Math.max(r.height, c.scrollHeight)
        if (tall > 0) { top = Math.min(top, r.top); bottom = Math.max(bottom, r.top + tall) }
      }
      const all = b.querySelectorAll('*'), n = Math.min(all.length, 600)
      for (let i = 0; i < n; i++) {
        const c = all[i], k = getComputedStyle(c)
        if (skip(c, k)) continue
        // fixed: its height plus the gap to the edge it sticks to (computed top and bottom are both filled in; the smaller is the real one)
        if (k.position === 'fixed') {
          const r = c.getBoundingClientRect()
          if (r.height > 0) {
            if (c.__gap === undefined) c.__gap = Math.max(0, Math.min(num(k.top), num(k.bottom))) // read before it is moved, or the frame would chase its own centring
            fixed = Math.max(fixed, r.height + c.__gap); stuck.push([c, r.height])
          }
        }
        const sh = k.boxShadow
        if (sh && sh !== 'none') for (const one of sh.split(/,(?![^(]*\))/)) {
          if (/inset/.test(one)) continue
          const v = (one.match(/-?[\d.]+px/g) || []).map(num), y = v[1] || 0, blur = v[2] || 0, spread = v[3] || 0
          below = Math.max(below, y + blur + spread); above = Math.max(above, blur + spread - y)
        }
      }
      const inner = Math.max(bottom > top ? bottom - top : 0, fixed)
      const own = num(cs.paddingTop) + num(cs.paddingBottom) + num(cs.marginTop) + num(cs.marginBottom)
      const h = Math.ceil(inner + own + Math.max(above, 0) + Math.max(below, 0) + 16) // 16: a little air, so nothing touches the edge
      // A part fixed to the window (a toast at the bottom, a bar at the top) is shown in the middle of the preview, like everything else.
      for (const [c, ph] of stuck) { c.style.setProperty('top', Math.max(0, Math.round((f.contentWindow.innerHeight - ph) / 2)) + 'px', 'important'); c.style.setProperty('bottom', 'auto', 'important') }
      if (h > 0 && h !== sized) { sized = h; up({ alchemy: 'size', h }) }
    } catch (x) {}
  }
  f.addEventListener('load', () => {
    // The story page's background is the app's to choose: the page paints the colour picked in the app (nothing, for the grey and white swatches,
    // which show the preview behind it). The colour the story had of its own is read first and sent to the app, as a swatch of its own.
    try {
      const d = f.contentDocument, st = d.createElement('style')
      st.textContent = 'html,body,#storybook-root,#root,.sb-show-main,.sb-main-padded,.sb-wrapper,[data-alchemy-bg]{background:var(--alchemy-bg,transparent)!important}.sb-preparing-story,.sb-preparing-docs,.sb-loader{display:none!important}'
      d.head.appendChild(st)
      const none = (c) => !c || c === 'transparent' || (c.indexOf('rgba(') === 0 && c.slice(-4) === ', 0)')
      // The colour is also set on the page's own elements, inline and important: a story's stylesheet may be more specific than ours.
      const mine = new WeakMap() // element -> the inline background it had before
      const targets = () => [d.documentElement, d.body, d.getElementById('storybook-root'), d.getElementById('root'), ...d.querySelectorAll('.sb-show-main,.sb-main-padded,.sb-wrapper,[data-alchemy-bg]')].filter(Boolean)
      const setInline = (on) => {
        for (const el of targets()) {
          if (on) {
            if (!mine.has(el)) mine.set(el, [el.style.getPropertyValue('background-color'), el.style.getPropertyPriority('background-color'), el.style.getPropertyValue('background-image'), el.style.getPropertyPriority('background-image')])
            el.style.setProperty('background', want, 'important')
          } else if (mine.has(el)) {
            const o = mine.get(el); mine.delete(el)
            el.style.removeProperty('background')
            if (o[0]) el.style.setProperty('background-color', o[0], o[1])
            if (o[2]) el.style.setProperty('background-image', o[2], o[3])
          }
        }
      }
      let seen = null, seenTheme = null
      const probe = () => {
        applyTheme()
        try {
          const w = f.contentWindow, root = d.getElementById('storybook-root') || d.getElementById('root'), kid = root && root.firstElementChild
          const wide = kid && kid.getBoundingClientRect().width >= d.documentElement.clientWidth * 0.9
          st.disabled = true; setInline(false) // read the story's own colours, then put ours back before anything is drawn
          let c = '', wrap = null
          for (const el of [wide ? kid : null, d.querySelector('.sb-show-main'), root, d.body, d.documentElement]) {
            if (!el) continue
            const bc = w.getComputedStyle(el).backgroundColor
            if (!none(bc)) { c = bc; wrap = el === kid ? el : null; break }
          }
          for (const el of d.querySelectorAll('[data-alchemy-bg]')) if (el !== wrap) el.removeAttribute('data-alchemy-bg')
          if (wrap && !wrap.hasAttribute('data-alchemy-bg')) wrap.setAttribute('data-alchemy-bg', '')
          st.disabled = false; setInline(true)
          if (c !== seen) { seen = c; up({ alchemy: 'bg', color: c }) }
          const th = (d.querySelector('[data-theme]') || d.documentElement).getAttribute('data-theme') || ''
          if (th !== seenTheme) { seenTheme = th; up({ alchemy: 'theme', theme: th }) }
        } catch (x) { st.disabled = false }
      }
      // The story's styles changed (a token edit reaching the page, by Vite's update or by our override stylesheet): tell the app, so it can stop its "Applying" spinner.
      try {
        let tm = null
        const styled = new f.contentWindow.MutationObserver(() => { clearTimeout(tm); tm = setTimeout(() => up({ alchemy: 'styles' }), 120) })
        styled.observe(d.head, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['href'] })
      } catch (x) {}
      probe()
      let n = 0
      const t = setInterval(() => { probe(); if (++n > 16) clearInterval(t) }, 500) // themes and decorators apply a moment after load
      try { const mo = new f.contentWindow.MutationObserver(probe); mo.observe(d.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] }); mo.observe(d.body, { attributes: true, attributeFilter: ['class', 'data-theme'] }) } catch (x) {}
      paint = () => { try { d.documentElement.style.setProperty('--alchemy-bg', want); setInline(true) } catch (x) {} }
      paint()
      // Edits to files a build writes itself: the preview gets them as a stylesheet at the end of the page, so they win over the built values.
      applyEdits = () => { try { let el = d.getElementById('alchemy-edits'); if (!el) { el = d.createElement('style'); el.id = 'alchemy-edits'; d.head.appendChild(el) } if (el.textContent !== edits) el.textContent = edits; up({ alchemy: 'editsApplied', h: sum(edits) }) } catch (x) {} }
      // A style edited in the Build tab shows at once, before the file is written and Storybook has reloaded it (Change 33).
      applyLive = () => { try { let el = d.getElementById('alchemy-live'); if (!el) { el = d.createElement('style'); el.id = 'alchemy-live'; d.head.appendChild(el) } if (el.textContent !== (showEdits ? liveCss : '')) el.textContent = (showEdits ? liveCss : '') } catch (x) {} }
      applyEdits(); applyLive()
    } catch (x) {}
    reportHeight()
    try { const ro = new f.contentWindow.ResizeObserver(reportHeight); ro.observe(f.contentDocument.body); ro.observe(f.contentDocument.documentElement) } catch (x) {}
    setInterval(() => { if (pinned) drawPin() }, 300) // follows the part if the story moves it
    setInterval(reportHeight, 500) // content that changes without resizing the page body (portals, images)
    setInterval(checkMissing, 600)
  })
  up({ alchemy: 'ready' })
}

export const shellHtml = () => `<!doctype html>
<meta charset="utf-8"><title>Alchemy preview</title>
<style>html,body{margin:0;height:100%;overflow:hidden;background:transparent}#f{border:0;width:100%;height:100%;display:block}</style>
<iframe id="f" title="Story"></iframe><div id="hi" style="display:none"></div><div id="shield" style="display:none;position:fixed;inset:0;z-index:2147483646;cursor:crosshair"></div>
<script>(${shellMain.toString()})()</script>
`
