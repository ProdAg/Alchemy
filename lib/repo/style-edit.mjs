// Turns one style change from the inspector drawer into an exact find-and-replace in a style file (Change 24). Nothing here writes:
// the result goes through the same check and Apply as a chat code card (`planCode`, `applyCode`).
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { readText } from './read.mjs'
import { EDITABLE } from '../style-value.mjs'
import { planVanilla } from './vanilla-edit.mjs'

const PROPS = EDITABLE
const VALUE = /^[\w\s.,%()#/+*!-]{1,400}$/
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The end of the block that opens at `open` (the index of its "{"), or -1. Strings and comments are skipped. */
function blockEnd(t, open) {
  let depth = 0
  for (let i = open; i < t.length; i++) {
    const c = t[i]
    if (c === '/' && t[i + 1] === '*') { const e = t.indexOf('*/', i + 2); if (e < 0) return -1; i = e + 1; continue }
    if (c === '/' && t[i + 1] === '/') { const e = t.indexOf('\n', i); if (e < 0) return -1; i = e; continue }
    if (c === '"' || c === "'") { const e = t.indexOf(c, i + 1); if (e < 0) return -1; i = e; continue }
    if (c === '{') depth++
    if (c === '}' && --depth === 0) return i
  }
  return -1
}

/** The names a class could have in the source: the page's class names carry a hash and a file name (`_button_1a2b3_7`). */
const pieces = (cls) => [...new Set(cls.replace(/^_+/, '').split(/_+/))].filter((p) => p.length >= 3 && !/^\d+$/.test(p) && !(/\d/.test(p) && /^[a-z0-9]{5,8}$/i.test(p)))

/** The rules in `text` whose selector names `piece` as a class: { start (of the line), open (the "{") }. */
function rulesNamed(text, piece) {
  const out = []
  const re = new RegExp(`\\.${esc(piece)}(?![\\w-])`, 'g')
  for (let m; (m = re.exec(text));) {
    const stop = text.slice(m.index).search(/[{;}]/)
    if (stop < 0 || text[m.index + stop] !== '{') continue
    const open = m.index + stop
    const start = text.lastIndexOf('\n', m.index) + 1
    if (!out.some((r) => r.open === open)) out.push({ start, open })
  }
  return out
}

/** Rules whose selector is exactly the page's (the same classes and state, under their source names), or []. */
function exactRules(text, selector) {
  const out = []
  for (const part of String(selector).split(',').map((x) => x.trim()).filter(Boolean)) {
    if (/[>+~]|\)\s+\S|\.[\w-]+\s+\./.test(part)) continue // descendants and the like: not matched here
    // Every class in it (also inside :not(...)) under its source name; a part that is cut off or has a class not in the file is skipped.
    let bad = false
    const mapped = part.replace(/\.([\w-]+)/g, (m, c) => { const n = pieces(c).find((p) => new RegExp(`\\.${esc(p)}(?![\\w-])`).test(text)); if (!n) bad = true; return `.${n}` })
    if (bad || !/^\./.test(mapped)) continue
    const re = new RegExp(`(^|[\\s,}])(${esc(mapped)})\\s*(?=[,{])`, 'g')
    for (let m; (m = re.exec(text));) {
      const at = m.index + m[1].length
      const stop = text.slice(at).search(/[{;}]/)
      if (stop < 0 || text[at + stop] !== '{') continue
      const open = at + stop
      if (!out.some((r) => r.open === open)) out.push({ start: text.lastIndexOf('\n', at) + 1, open })
    }
  }
  return out
}

/** The one rule a selector from the page stands for in the file, or null when it can't be told. */
export function ruleFor(text, selector) {
  const exact = exactRules(text, selector)
  if (exact.length === 1) return exact[0]
  const classes = [...String(selector).matchAll(/\.([\w-]+)/g)].map((m) => m[1]).reverse()
  for (const cls of classes) {
    const found = []
    for (const p of pieces(cls)) for (const r of rulesNamed(text, p)) if (!found.some((f) => f.open === r.open)) found.push(r)
    if (found.length === 1) return found[0]
  }
  return null
}

/**
 * When the page gave no rule to put a line in (nothing in the component sets this yet): the component's own rule for one of its classes.
 * Tries the class last in the list first (the most specific); a class counts only when one style file has a rule named by it alone (the first such rule takes the line).
 */
/** Style files by walking the folder, for a folder git doesn't list (a fresh one). */
function walk(dir, at, depth = 0) {
  const out = []
  if (depth > 8) return out
  for (const e of readdirSync(`${dir}/${at}`, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue
    const rel = at ? `${at}/${e.name}` : e.name
    if (e.isDirectory()) out.push(...walk(dir, rel, depth + 1))
    else if (/\.(module\.)?(s?css|less)$/.test(e.name)) out.push(rel)
  }
  return out
}

/** `base`: a line being added (nothing declares it yet) goes in the part's base class, not a variant's, so it holds for every variant. */
export function findHome({ dir, classes = [], files: seen = [], base = false }) {
  let files = []
  try { files = execFileSync('git', ['-C', dir, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { maxBuffer: 5e7 }).toString().split('\0').filter((f) => /\.(module\.)?(s?css|less)$/.test(f) && !/(^|\/)(node_modules|dist|build)\//.test(f)) } catch { files = walk(dir, '') }
  // The files whose rules already reach this element (from the page) are the only ones to look in, when there are any.
  const mine = files.filter((f) => seen.some((x) => String(x).split('?')[0] === `${dir}/${f}`))
  if (mine.length) files = mine
  const texts = files.map((f) => ({ f, text: readText(dir, f) })).filter((x) => x.text !== null)
  for (const cls of base ? classes : [...classes].reverse()) {
    const hits = []
    for (const { f, text } of texts) { const r = exactRules(text, `.${cls}`); if (r.length >= 1) hits.push(f) }
    if (hits.length === 1) return { file: `${dir}/${hits[0]}`, selector: `.${cls}` }
  }
  return null
}

const CANT = 'This can’t be tied to one place in the code, so it can’t be changed here. Ask chat instead.'

/**
 * { dir, file, prop, declared, value, selector }: `declared` is the text now written for the property ('' to add it) and `value` what it
 * should become. Returns { edit: { file, find, replace }, selector } or { error }.
 */
function strictPlan({ dir, file, prop, declared = '', value, selector = '', classes = [], files = [], first = false }) {
  prop = String(prop ?? ''); value = String(value ?? '').trim(); declared = String(declared ?? '').trim()
  if (!PROPS.test(prop)) return { error: 'That property can’t be changed here. Ask chat instead.', hard: true }
  if (!VALUE.test(value) || /;|\{|\}/.test(value)) return { error: 'That value isn’t one the app can write.', hard: true }
  if (value === declared) return { error: 'Nothing changed.', hard: true }
  if (!file && classes.length) { const h = findHome({ dir, classes, files, base: !declared }); if (!h) return { error: CANT }; file = h.file; selector = h.selector; first = true }
  const rel = String(file).startsWith(`${dir}/`) ? String(file).slice(dir.length + 1) : null
  if (!rel || rel.split('/').includes('node_modules')) return { error: 'That style isn’t in this repository’s own files.' }
  const text = readText(dir, rel)
  if (text === null) return { error: `${rel} can’t be read.` }

  if (declared) {
    const re = new RegExp(`(^|[\\s{;])(${esc(prop)}\\s*:\\s*)${esc(declared).replace(/\s+/g, '\\s+')}(?=\\s*(;|!important|\\}|\\n|$))`, 'g')
    let hits = [...text.matchAll(re)].map((m) => ({ at: m.index + m[1].length, head: m[2], len: m[0].length - m[1].length }))
    if (hits.length === 0) { // the browser reports values in its own form (150ms as 0.15s): find the line by its rule and property instead
      const rule = ruleFor(text, selector), end = rule ? blockEnd(text, rule.open) : -1
      if (rule && end > 0) {
        const re2 = new RegExp(`(^|[\\s{;])(${esc(prop)}\\s*:\\s*)([^;}]+?)(?=\\s*(?:!important\\s*)?(?:;|\\}|$))`, 'g')
        const body = text.slice(rule.open + 1, end)
        const found = [...body.matchAll(re2)].map((m) => ({ at: rule.open + 1 + m.index + m[1].length, head: m[2], len: m[2].length + m[3].length }))
        if (found.length === 1) hits = found
      }
    }
    if (hits.length > 1) { // the same line in several rules: keep the one inside the rule the page named
      const rule = ruleFor(text, selector)
      const end = rule ? blockEnd(text, rule.open) : -1
      if (rule && end > 0) hits = hits.filter((h) => h.at > rule.open && h.at < end)
    }
    if (hits.length !== 1) return { error: hits.length ? 'That value is written in more than one place. Ask chat instead.' : CANT }
    const h = hits[0], end = h.at + h.len
    // The same line in another rule makes the text ambiguous for the writer: take the lines above it too until it is one place only.
    let from = h.at
    const count = (t) => text.split(t).length - 1
    for (let i = 0; i < 20 && count(text.slice(from, end)) > 1 && from > 0; i++) from = text.lastIndexOf('\n', from - 2) + 1
    if (count(text.slice(from, end)) > 1) return { error: 'That value is written in more than one place. Ask chat instead.' }
    return { edit: { file: rel, find: text.slice(from, end), replace: text.slice(from, h.at + h.head.length) + value } }
  }

  let rule = ruleFor(text, selector)
  if (!rule && first) rule = exactRules(text, selector)[0] ?? null
  if (!rule && classes.length) { const h = findHome({ dir, classes, files, base: !declared }); if (h && h.file !== `${dir}/${rel}`) return planStyle({ dir, file: h.file, prop, declared: '', value, selector: h.selector, files, first: true }) }
  if (!rule) return { error: CANT }
  // The rule already writes this property further down (the page gave no line for it): a line added at the top would lose to it, so it goes last in the rule.
  const endAt = blockEnd(text, rule.open)
  if (endAt > 0 && new RegExp(`(^|[\\s{;])${esc(prop)}\\s*:`).test(text.slice(rule.open + 1, endAt))) {
    const last = addAtEnd(text, rule, rel, prop, value)
    if (last) return { edit: last, selector: text.slice(rule.start, rule.open + 1).trim() }
  }
  const header = text.slice(rule.start, rule.open + 1)
  const body = text.slice(rule.open + 1).match(/^\s*\n([ \t]+)\S/)
  const indent = body ? body[1] : header.match(/^[ \t]*/)[0] + '  '
  // The same opening line can be in other rules too: take the lines above it until it is one place only.
  let from = rule.start
  const count = (t) => text.split(t).length - 1
  for (let i = 0; i < 20 && count(text.slice(from, rule.open + 1)) > 1 && from > 0; i++) from = text.lastIndexOf('\n', from - 2) + 1
  if (count(text.slice(from, rule.open + 1)) > 1) return { error: CANT }
  const find = text.slice(from, rule.open + 1)
  return { edit: { file: rel, find, replace: `${find}\n${indent}${prop}: ${value};` }, selector: header.trim() }
}

/** A line added as the last one of a rule, so it wins over the same property set earlier in it (a mixin's, say). */
function addAtEnd(text, rule, rel, prop, value) {
  const end = blockEnd(text, rule.open)
  if (end < 0) return null
  const nl = text.lastIndexOf('\n', end)
  const count = (t) => text.split(t).length - 1
  let from, find, replace
  if (nl <= rule.open) { // a rule on one line
    find = text.slice(rule.start, end + 1)
    replace = `${find.slice(0, -1).replace(/;?\s*$/, ';')} ${prop}: ${value}; }`
    from = rule.start
  } else {
    const lastStart = text.lastIndexOf('\n', nl - 1) + 1
    const last = text.slice(lastStart, nl), close = text.slice(nl + 1, end + 1)
    const indent = (last.match(/^[ \t]*/) ?? [''])[0]
    const fixed = /:[^{}]*[^;{}\s]\s*$/.test(last) && !/\{/.test(last) ? last.replace(/\s*$/, ';') : last // a last line with no semicolon needs one first
    from = lastStart
    for (let i = 0; i < 20 && count(text.slice(from, end + 1)) > 1 && from > 0; i++) from = text.lastIndexOf('\n', from - 2) + 1
    if (count(text.slice(from, end + 1)) > 1) return null
    find = text.slice(from, end + 1)
    replace = `${text.slice(from, lastStart)}${fixed}\n${indent}${prop}: ${value};\n${close}`
  }
  return { file: rel, find, replace }
}

/** A new rule at the end of a file, for a part that has no class of its own: `.header th { ... }` from its nearest ancestor with a rule. */
function addRuleAtEnd(text, rel, selector, prop, value) {
  const lines = text.replace(/\s+$/, '').split('\n')
  let from = lines.length - 1
  const count = (t) => text.split(t).length - 1
  let find = lines[from]
  while (count(find) > 1 && from > 0) { from--; find = `${lines[from]}\n${find}` }
  if (count(find) > 1 || !find.trim()) return null
  return { file: rel, find, replace: `${find}\n\n${selector} {\n  ${prop}: ${value};\n}` }
}

/**
 * Where nothing exact can be found (the value is written by a mixin, a shorthand, a built file, a rule that can't be told apart): the new line
 * goes last in the part's own rule, so it wins. The rule is the one named, else the component's own rule for one of its classes, else a new
 * rule from the nearest ancestor that has one. Only when none of them can be found is there an error.
 */
function addPlan({ dir, file, prop, value, selector = '', classes = [], files = [], trail = [] }) {
  const tryFile = (abs, sel, first) => {
    const rel = String(abs).startsWith(`${dir}/`) ? String(abs).slice(dir.length + 1) : null
    if (!rel || /(^|\/)(node_modules|dist|build)\//.test(rel)) return null
    const text = readText(dir, rel)
    if (text === null) return null
    const rule = ruleFor(text, sel) ?? (first ? exactRules(text, sel)[0] : null)
    const edit = rule ? addAtEnd(text, rule, rel, prop, value) : null
    return edit ? { edit, selector: text.slice(rule.start, rule.open + 1).trim() } : null
  }
  if (file) { const r = tryFile(file, selector, false); if (r) return r }
  const h = classes.length ? findHome({ dir, classes, files, base: true }) : null
  if (h) { const r = tryFile(h.file, h.selector, true); if (r) return r }
  for (let i = 1; i < trail.length; i++) {
    const anc = trail[i]
    if (!anc?.classes?.length) continue
    const home = findHome({ dir, classes: anc.classes, files })
    if (!home) continue
    const rel = home.file.slice(dir.length + 1), text = readText(dir, rel)
    const rule = text === null ? null : exactRules(text, home.selector)[0]
    if (!rule) continue
    const header = text.slice(rule.start, rule.open).trim()
    if (/[,{}]/.test(header) || !/^\.[\w-]+$/.test(header)) continue
    const tags = trail.slice(0, i).reverse().map((x) => x.tag).filter((t) => /^[a-z][a-z0-9-]*$/.test(t)).join(' ')
    const edit = tags ? addRuleAtEnd(text, rel, `${header} ${tags}`, prop, value) : null
    if (edit) return { edit, selector: `${header} ${tags}` }
  }
  return newRule({ dir, prop, value, classes, files, trail })
}

/** The source name of a class from the page: a hashed module class (`_set_ab12c_3`) is its first readable piece. */
const sourceClass = (c) => (/^_?[\w-]+?_[a-z0-9]{5,8}_\d+$/i.test(c) ? pieces(c)[0] : c)

/**
 * Nothing in any file styles this part yet (a class that has no rule, or no class at all): a new rule is added at the end of the last style
 * file that reaches the element (the one that wins the cascade), named by the part's own class, else by its nearest classed ancestor and its tags.
 */
function newRule({ dir, prop, value, classes = [], files = [], trail = [] }) {
  const rel = [...files].reverse().map((f) => String(f).split('?')[0]).filter((f) => f.startsWith(`${dir}/`) && !/(^|\/)(node_modules|dist|build)\//.test(f)).map((f) => f.slice(dir.length + 1)).find((f) => /\.(module\.)?(s?css|less)$/.test(f) && readText(dir, f) !== null)
  if (!rel) return { error: 'This part isn’t drawn by any style file in this repository, so there is no rule to change.' }
  const generated = (c) => /^[a-z]+_(?=[a-z0-9]*\d)[a-z0-9]{5,10}$/.test(c) // a vanilla-extract name (`dss_1m1yvv30`) is made from a .css.ts file: it never gets a rule in a CSS file
  const cls = [...classes].reverse().map(sourceClass).find((c) => /^[A-Za-z_][\w-]*$/.test(c) && !generated(c))
  let selector = cls ? `.${cls}` : ''
  if (!selector) {
    const at = trail.findIndex((x, i) => i > 0 && (x?.classes ?? []).some((c) => /^[A-Za-z_][\w-]*$/.test(sourceClass(c)) && !generated(sourceClass(c))))
    const anc = at > 0 ? trail[at].classes.map(sourceClass).filter((c) => /^[A-Za-z_][\w-]*$/.test(c) && !generated(c)).pop() : ''
    const tags = at > 0 ? trail.slice(0, at).reverse().map((x) => x.tag).filter((t) => /^[a-z][a-z0-9-]*$/.test(t)).join(' ') : ''
    if (!anc || !tags) return { error: 'This part has no class of its own to give a rule to, and no classed parent to put it under.' }
    selector = `.${anc} ${tags}`
  }
  const text = readText(dir, rel)
  // The file may already have this exact rule (one line, or several after earlier edits): the line goes in the last of them, not in a new block at the end of the file.
  const have = exactRules(text, selector)
  const into = have.length ? addAtEnd(text, have[have.length - 1], rel, prop, value) : null
  if (into) return { edit: into, selector }
  const edit = addRuleAtEnd(text, rel, selector, prop, value) ?? { file: rel, find: text.slice(-200), replace: `${text.slice(-200)}\n\n${selector} {\n  ${prop}: ${value};\n}` }
  return { edit, selector }
}

/** One style change as an exact find-and-replace. The edit itself when the line can be found; else a line added to the part's rule. */
export function planStyle(a) {
  const v = planVanilla(a) // styles written as vanilla-extract objects (`*.css.ts`), found from the page's class numbers (Change 33)
  if (v) return v
  const r = strictPlan(a)
  if (r.edit || r.hard) return r
  const prop = String(a.prop ?? ''), value = String(a.value ?? '').trim()
  return addPlan({ ...a, prop, value })
}

/** What the file says now for a property in the rule the page named: { declared } ('' when the rule has no such line), or { error }. */
export function readStyle({ dir, file, prop, selector = '' }) {
  prop = String(prop ?? '')
  if (!PROPS.test(prop)) return { error: 'unknown property' }
  const rel = String(file).startsWith(`${dir}/`) ? String(file).slice(dir.length + 1) : null
  const text = rel ? readText(dir, rel) : null
  if (text === null) return { error: 'unreadable' }
  const rule = ruleFor(text, selector)
  const end = rule ? blockEnd(text, rule.open) : -1
  if (!rule || end < 0) return { error: 'no rule' }
  const m = text.slice(rule.open + 1, end).match(new RegExp(`(?:^|[\\s{;])${esc(prop)}\\s*:\\s*([^;}]+?)\\s*(?:;|\\}|$)`))
  return { declared: m ? m[1].replace(/\s*!important$/, '').replace(/\s+/g, ' ') : '' }
}
