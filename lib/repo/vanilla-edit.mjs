// Style edits for vanilla-extract files (`*.css.ts`): the styles are TypeScript objects, not CSS text, so `style-edit.mjs` can't read them
// (Change 33). The page's class names carry the source names (`DateField_fieldStyles_invalid_true__1a2b`): the file is `DateField.css.ts`,
// the variable `fieldStyles`, the recipe variant `invalid: true`. A change becomes an exact find-and-replace of one property in that
// object, or a new property added to it, in the same { edit: { file, find, replace } } form `planStyle` gives for CSS.
import { readText } from './read.mjs'
import { EDITABLE } from '../style-value.mjs'

const VALUE = /^[\w\s.,%()#/+*!-]{1,400}$/
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const camel = (p) => p.replace(/^-+/, '').replace(/-([a-z])/g, (_, c) => c.toUpperCase())

/** Skips a string, template or comment starting at i; returns the index of its last character, or i when there is none. */
function skip(t, i) {
  const c = t[i]
  if (c === '/' && t[i + 1] === '*') { const e = t.indexOf('*/', i + 2); return e < 0 ? t.length : e + 1 }
  if (c === '/' && t[i + 1] === '/') { const e = t.indexOf('\n', i); return e < 0 ? t.length : e }
  if (c === '"' || c === "'") { for (let j = i + 1; j < t.length; j++) { if (t[j] === '\\') j++; else if (t[j] === c) return j } return t.length }
  if (c === '`') { for (let j = i + 1; j < t.length; j++) { if (t[j] === '\\') j++; else if (t[j] === '`') return j; else if (t[j] === '$' && t[j + 1] === '{') { let d = 0; for (j++; j < t.length; j++) { if (t[j] === '{') d++; else if (t[j] === '}' && --d === 0) break } } } return t.length }
  return i
}
/** Index of the bracket that closes the one at `open`, or -1. */
function closeOf(t, open) {
  const pairs = { '{': '}', '(': ')', '[': ']' }
  const stack = []
  for (let i = open; i < t.length; i++) {
    i = skip(t, i)
    const c = t[i]
    if (pairs[c]) stack.push(pairs[c])
    else if (c === '}' || c === ')' || c === ']') { if (stack.pop() !== c) return -1; if (!stack.length) return i }
  }
  return -1
}

/** The properties written directly in the object whose "{" is at `open`: [{ key, keyAt, valAt, valEnd }] (valEnd: just after the value, before its comma). */
export function propsOf(t, open) {
  const end = closeOf(t, open)
  if (end < 0) return null
  const out = []
  let i = open + 1
  while (i < end) {
    while (i < end && /[\s,]/.test(t[i])) i++
    if (i >= end) break
    if (t[i] === '/' && (t[i + 1] === '/' || t[i + 1] === '*')) { i = skip(t, i) + 1; continue }
    const keyAt = i
    let key
    if (t[i] === '"' || t[i] === "'") { const e = skip(t, i); key = t.slice(i + 1, e); i = e + 1 } else if (t[i] === '[') { const e = closeOf(t, i); if (e < 0) return null; key = null; i = e + 1 } else { const m = /^[\w$-]+/.exec(t.slice(i, i + 80)); if (!m) return null; key = m[0]; i += key.length }
    while (/\s/.test(t[i])) i++
    if (t[i] !== ':') { // shorthand or spread: not a style we can edit; step over it
      while (i < end && t[i] !== ',') { i = skip(t, i); if ('{(['.includes(t[i])) { const e = closeOf(t, i); if (e < 0) return null; i = e } i++ }
      continue
    }
    i++
    while (/\s/.test(t[i])) i++
    const valAt = i
    while (i < end && t[i] !== ',') { i = skip(t, i); if ('{(['.includes(t[i])) { const e = closeOf(t, i); if (e < 0) return null; i = e } i++ }
    let valEnd = i
    while (valEnd > valAt && /\s/.test(t[valEnd - 1])) valEnd--
    out.push({ key, keyAt, valAt, valEnd })
  }
  return { props: out, end }
}

/** The "{" of the object a declaration `const name = fn(...)` styles, with the function name: { fn, open } or null. */
function declaration(t, name) {
  const m = new RegExp(`(?:export\\s+)?const\\s+${esc(name)}\\s*=\\s*(style|recipe|globalStyle|styleVariants)\\s*\\(`).exec(t)
  if (!m) return null
  let i = m.index + m[0].length
  while (/\s/.test(t[i])) i++
  if (m[1] === 'style' && t[i] === '[') { // an array: the last object in it is the one that is written to
    const e = closeOf(t, i); if (e < 0) return null
    let last = -1
    for (let j = i + 1; j < e; j++) { j = skip(t, j); if (t[j] === '{') { last = j; const c = closeOf(t, j); if (c < 0) return null; j = c } else if ('(['.includes(t[j])) { const c = closeOf(t, j); if (c < 0) return null; j = c } }
    return last < 0 ? null : { fn: 'style', open: last }
  }
  return t[i] === '{' ? { fn: m[1], open: i } : null
}

/** Every class the file's CSS creates, in creation order, as the page names them. A class with no rules (an empty variant) is not in the CSS, but its number is
 *  still used: the page's identifiers are `<prefix><base 36 counter>`, one per style, recipe base, recipe variant value and compound variant, in file order. */
export function sheetText(text) {
  const m = /__vite__css\s*=\s*("(?:[^"\\]|\\.)*")/.exec(text)
  if (m) { try { return JSON.parse(m[1]) } catch { return '' } }
  return String(text)
}
export function counterOf(cls, css) {
  const names = [...new Set([...css.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((x) => x[1]))].filter((n) => /^[A-Za-z]+_[\w]+$/.test(n))
  if (!names.length) return null
  let pre = names[0]
  for (const n of names) { let i = 0; while (i < pre.length && i < n.length && pre[i] === n[i]) i++; pre = pre.slice(0, i) }
  if (!cls.startsWith(pre) || cls.length === pre.length) return null
  const n = parseInt(cls.slice(pre.length), 36)
  return Number.isInteger(n) && /^[0-9a-z]+$/i.test(cls.slice(pre.length)) ? n : null
}

/** Where the object a value stands for opens: the `{` itself, or, for a name (`variants: { color: colors }`), the `{` of that name's own `const colors = { ... }` in the file. */
function objAt(t, valAt) {
  if (t[valAt] === '{') return valAt
  const id = /^[A-Za-z_$][\w$]*/.exec(t.slice(valAt, valAt + 80))?.[0]; if (!id) return null
  const m = new RegExp(`(?:^|\\n)\\s*(?:export\\s+)?const\\s+${id.replace(/\$/g, '\\$')}\\b[^=]*=\\s*\\{`).exec(t)
  return m ? m.index + m[0].length - 1 : null
}

/** The styles a file makes, in the order they get their numbers: [{ name, fn, rest }] where rest is how to reach the object in a recipe. */
export function slotsOf(t) {
  const out = []
  const re = /(?:export\s+)?const\s+([\w$]+)\s*=\s*(style|recipe|styleVariants|createVar|keyframes)\s*\(/g
  for (let m; (m = re.exec(t));) {
    if (m[2] === 'createVar' || m[2] === 'keyframes') { out.push({ name: m[1], fn: 'var', rest: [] }); continue } // takes a number like a style does, but is not one
    const decl = declaration(t, m[1]); if (!decl) continue
    if (decl.fn === 'style') { out.push({ name: m[1], fn: 'style', rest: [] }); continue }
    if (decl.fn === 'styleVariants') { const o = propsOf(t, decl.open); for (const p of o?.props ?? []) out.push({ name: m[1], fn: 'styleVariants', rest: [p.key] }); continue }
    const top = propsOf(t, decl.open); if (!top) return null
    out.push({ name: m[1], fn: 'recipe', rest: ['base'] })
    const vars = top.props.find((p) => p.key === 'variants')
    const varsAt = vars ? objAt(t, vars.valAt) : null
    if (varsAt != null) for (const g of propsOf(t, varsAt)?.props ?? []) { const gAt = objAt(t, g.valAt); if (gAt != null) for (const v of propsOf(t, gAt)?.props ?? []) out.push({ name: m[1], fn: 'recipe', rest: [g.key, v.key] }) }
    const cv = top.props.find((p) => p.key === 'compoundVariants')
    if (cv && t[cv.valAt] === '[') { let k = 0; for (let j = cv.valAt + 1; j < closeOf(t, cv.valAt); j++) { j = skip(t, j); if (t[j] === '{') { out.push({ name: m[1], fn: 'recipe', rest: ['compound', k++] }); j = closeOf(t, j) } } }
  }
  return out
}

/** The pseudo/state part of a page selector (`.x:hover` -> `:hover`), or ''. */
const pseudoOf = (selector) => (String(selector).match(/(:{1,2}[\w-]+(?:\([^)]*\))?)\s*$/) ?? ['', ''])[1]

/** The object a rule lives in, following a recipe's variants: returns { open } for the object in the file, or null. */
function targetObject(t, decl, rest) {
  if (decl.fn === 'styleVariants') { const o = propsOf(t, decl.open); const p = o?.props.find((x) => x.key === rest[0]); return p && t[p.valAt] === '{' ? { open: p.valAt } : null }
  if (decl.fn !== 'recipe') return { open: decl.open }
  const top = propsOf(t, decl.open); if (!top) return null
  const at = (props, key) => props.find((p) => p.key === key)
  const objOf = (p) => (p && t[p.valAt] === '{' ? p.valAt : null)
  if (rest[0] === 'compound') {
    const cv = top.props.find((p) => p.key === 'compoundVariants'); if (!cv || t[cv.valAt] !== '[') return null
    let k = -1
    for (let j = cv.valAt + 1; j < closeOf(t, cv.valAt); j++) { j = skip(t, j); if (t[j] === '{') { if (++k === rest[1]) { const st = propsOf(t, j)?.props.find((p) => p.key === 'style'); return st && t[st.valAt] === '{' ? { open: st.valAt } : null } j = closeOf(t, j) } }
    return null
  }
  if (!rest.length || rest[0] === 'base') {
    const pb = at(top.props, 'base'); if (!pb) return null
    // `base: [ { ... }, other ]` is a list of styles merged into one class: the first written object is where the edit goes.
    if (t[pb.valAt] === '[') { for (let j = pb.valAt + 1; j < closeOf(t, pb.valAt); j++) { j = skip(t, j); if (t[j] === '{') return { open: j } } return null }
    const b = objOf(pb); return b == null ? null : { open: b }
  }
  const pv = at(top.props, 'variants'); const vars = pv ? objAt(t, pv.valAt) : null; if (vars == null) return null
  const group = propsOf(t, vars); const pg = group && at(group.props, rest[0]); const g = pg ? objAt(t, pg.valAt) : null; if (g == null) return null
  const vals = propsOf(t, g); const pvv = vals && at(vals.props, rest[1] ?? 'true'); const v = pvv ? objOf(pvv) : null; return v == null ? null : { open: v }
}

/** The declarations of the first rule whose selector is exactly `.cls`, as { prop: value } (CSS names). */
function declsOf(css, cls) {
  const m = new RegExp(`(?:^|\\})\\s*\\.${esc(cls)}\\s*\\{([^}]*)\\}`).exec(css)
  const out = {}
  for (const d of (m?.[1] ?? '').split(';')) { const i = d.indexOf(':'); if (i > 0) out[d.slice(0, i).trim()] = d.slice(i + 1).trim().replace(/\s+/g, ' ') }
  return out
}
/** The plain string and number values written in an object, as { cssName: value }, to compare with what the page has. */
function literalsOf(t, open) {
  const o = propsOf(t, open), out = {}
  for (const p of o?.props ?? []) {
    const v = t.slice(p.valAt, p.valEnd)
    const m = /^'([^']*)'$|^"([^"]*)"$/.exec(v)
    if (m && p.key) out[p.key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)] = (m[1] ?? m[2]).replace(/\s+/g, ' ')
  }
  return out
}

/** What this app wrote a moment ago, as `file|css-property`: the page may not have reloaded it yet, so a differing value there is not evidence of a wrong guess. */
const wrote = new Map()
const justWrote = (rel, k) => Date.now() - (wrote.get(`${rel}|${k}`) ?? 0) < 30000

/** Plans one property change. `file` is the page's sheet (`X.css.ts.vanilla.css`), `sheet` its text; `classes` and `selector` are the element's. Returns { edit, selector }, { error } or null when this is not a vanilla-extract style. */
export function planVanilla({ dir, file = '', sheet = '', classes = [], prop, value, selector = '', descend = '' }) {
  prop = String(prop ?? ''); value = String(value ?? '').trim()
  const src = String(file).replace(/\.vanilla\.css(\?.*)?$/, '')
  if (!/\.css\.(ts|js)$/.test(src) || !String(src).startsWith(`${dir}/`)) return null
  const rel = src.slice(dir.length + 1)
  if (!EDITABLE.test(prop) || !VALUE.test(value) || /;|\{|\}/.test(value)) return { error: 'That value isn’t one the app can write.' }
  const css = sheetText(sheet), t = readText(dir, rel)
  if (t === null || !css) return null
  const slots = slotsOf(t)
  // An element with several classes (a recipe's base, variants, compound variants): the edit goes to the class whose rule already sets the property (the last, as the cascade does), else to the plain base style, never to a variant or compound style that would change one combination only.
  const kebabP = prop.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())
  const fromSel = String(selector).match(/\.([A-Za-z_][\w-]*)/)?.[1]
  const plainSlot = (c) => { const k = counterOf(c, css); const sl = k == null ? null : slots?.[k]; return !!sl && (sl.fn === 'style' || (sl.fn === 'recipe' && sl.rest[0] === 'base')) }
  const cls = fromSel ?? ([...classes].reverse().find((c) => kebabP in declsOf(css, c)) ?? classes.find(plainSlot) ?? classes[classes.length - 1])
  const n = cls ? counterOf(cls, css) : null
  const slot = n == null || !slots ? null : slots[n]
  if (!slot) return { error: 'This style can’t be matched to the code.' }
  if (slot.fn === 'var') return { error: 'This style can’t be matched to the code.' }
  const target = targetObject(t, declaration(t, slot.name), slot.rest)
  if (!target) return { error: 'This style can’t be matched to the code.' }
  // Check the guess against the page: every plain value the object writes must be the page's value for that class.
  const have = declsOf(css, cls), mine = literalsOf(t, target.open)
  // The page may be a moment behind a file this app just wrote, so the property being edited may differ; the guess then rests on the other values matching (at least one).
  let agree = 0, mine1 = false
  for (const [k, v] of Object.entries(mine)) {
    if (have[k] === undefined) continue
    const same = have[k].replace(/^["']|["']$/g, '') === v.replace(/^["']|["']$/g, '')
    if (same) agree++; else if (!justWrote(`${dir}/${rel}`, k)) mine1 = true // the page may be several edits behind the file, so a differing value only counts against the guess when nothing agrees
  }
  if (mine1 && !agree) return { error: 'This style can’t be matched to the code.' }
  const pseudo = descend ? ` ${String(descend).replace(/[^\w\s>.#-]/g, '')}` : pseudoOf(selector) // a part with no class of its own: a rule on the parent's style for that tag (`& span`)
  const e = write(t, rel, target.open, camel(prop), value, pseudo)
  if (e) wrote.set(`${dir}/${rel}|${prop}`, Date.now())
  return e ? { edit: e, selector: `${slot.name}${slot.rest[0] && slot.rest[0] !== 'base' ? ` (${slot.rest.join(' ')})` : ''}${pseudo}` } : { error: 'This style can’t be changed here.' }
}

/**
 * Change 36 (E5): a state rule for the style exported as `name` from `rel` (a *.css.ts file), found by that name, not by the page's class number.
 * `pseudo` is ':hover', ':focus' or ':active'; `style` is { cssProperty: value }. One edit per property. Only a plain `style({...})`, a recipe's base or a style of that name.
 */
export function planVanillaSlot({ dir, rel, name, pseudo, style }) {
  const t = readText(dir, rel); if (t === null) return { error: 'The style file could not be read.' }
  const slots = slotsOf(t)
  const slot = slots?.find((x) => x.name === name && (x.fn === 'style' || (x.fn === 'recipe' && x.rest[0] === 'base')))
  if (!slot) return { error: 'That style is not a plain style in the file, so Claude writes it.' }
  const decl = declaration(t, slot.name), target = decl && targetObject(t, decl, slot.rest)
  if (!target) return { error: 'This style can\u2019t be matched to the code.' }
  let cur = t; const edits = []
  for (const [k, v] of Object.entries(style)) {
    if (!EDITABLE.test(k) || !VALUE.test(String(v)) || /;|\{|\}/.test(String(v))) return { error: 'That value isn\u2019t one the app can write.' }
    const open = (() => { const d = declaration(cur, slot.name); return d && targetObject(cur, d, slot.rest)?.open })()
    if (open == null) return { error: 'This style can\u2019t be matched to the code.' }
    const e = write(cur, rel, open, camel(k), String(v).trim(), pseudo); if (!e) return { error: 'This style can\u2019t be changed here.' }
    edits.push(e); cur = cur.replace(e.find, e.replace)
  }
  return { edits }
}

const literal = (v) => `'${v.replace(/'/g, "\\'")}'`

/** Sets `key: 'value'` in the object at `open` (inside `selectors` for a pseudo-state). Returns { file, find, replace } or null. */
function write(t, rel, open, key, value, pseudo) {
  let obj = open
  if (pseudo) {
    const o = propsOf(t, open); if (!o) return null
    const sel = o.props.find((p) => p.key === 'selectors'); const direct = o.props.find((p) => p.key === `&${pseudo}` || p.key === pseudo)
    if (direct && t[direct.valAt] === '{') obj = direct.valAt
    else if (sel && t[sel.valAt] === '{') {
      const inner = propsOf(t, sel.valAt); if (!inner) return null
      const hit = inner.props.find((p) => p.key === `&${pseudo}` || p.key === pseudo)
      if (hit && t[hit.valAt] === '{') obj = hit.valAt
      else return insert(t, rel, sel.valAt, `'&${pseudo}': { ${key}: ${literal(value)} }`)
    } else return insert(t, rel, open, `selectors: {\n    '&${pseudo}': { ${key}: ${literal(value)} },\n  }`)
  }
  const o = propsOf(t, obj); if (!o) return null
  const hit = o.props.find((p) => p.key === key || p.key === camel(key))
  if (hit) return unique(t, rel, hit.valAt, hit.valEnd, literal(value))
  return insert(t, rel, obj, `${key}: ${literal(value)}`)
}

/** Replaces text[from,to) with `to`, widening the find upward by lines until it is one place only. */
function unique(t, rel, from, to, replacement) {
  const count = (s) => t.split(s).length - 1
  let f = from
  for (let i = 0; i < 25 && count(t.slice(f, to)) > 1 && f > 0; i++) f = t.lastIndexOf('\n', f - 2) + 1
  if (count(t.slice(f, to)) !== 1) return null
  return { file: rel, find: t.slice(f, to), replace: t.slice(f, from) + replacement }
}

/** Adds `text` as a property at the end of the object at `open`. */
function insert(t, rel, open, text) {
  const end = closeOf(t, open); if (end < 0) return null
  const inner = t.slice(open + 1, end)
  if (!inner.includes('\n')) { // an object on one line
    const body = inner.trim()
    return unique(t, rel, open, end + 1, `{ ${body ? `${body.replace(/,\s*$/, '')}, ` : ''}${text} }`)
  }
  const lineStart = t.lastIndexOf('\n', end - 1) + 1
  const indentOf = (/^[ \t]*/.exec(t.slice(lineStart))?.[0] ?? '') + '  '
  const lastLineEnd = t.lastIndexOf('\n', end - 1)
  const prevEnd = (() => { let k = lastLineEnd; while (k > open && /\s/.test(t[k - 1])) k--; return k })() // just after the last character before the closing line
  const needComma = !/[,{]$/.test(t.slice(open, prevEnd).trimEnd())
  return unique(t, rel, prevEnd - 1, end + 1, `${t[prevEnd - 1]}${needComma ? ',' : ''}\n${indentOf}${text},\n${t.slice(lineStart, end)}}`.replace(/^(.)/, '$1'))
}
