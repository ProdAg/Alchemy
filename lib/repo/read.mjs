// A working copy read as a design system. The code says what everything is: `:root` is the default, a class that
// redefines those variables is a theme, a class that only works on top of a theme is a layer, and values inside
// @media are screen sizes. No AI is involved.
import { execFileSync } from 'node:child_process'
import { readFileSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { scan } from './css.mjs'
import { classify } from '../import/repo-kinds.mjs'

const STYLE = /\.(css|scss)$/i
// Component-local styles, copies and documentation sites hold variables that aren't the system's.
export const NOT_TOKENS = /(^|\/)(node_modules|dist|build|vendor|coverage|docs?|examples?|stories|storybook[^/]*|__tests__|tests?|website)\/|\.(module|min|stories|test)\./i
const MAX_FILE = 1e6

export const styleFiles = (dir) => execFileSync('git', ['-C', dir, 'ls-files', '-z'], { maxBuffer: 5e7 }).toString().split('\0').filter((f) => STYLE.test(f) && !/(^|\/)alchemy-overrides\.css$/.test(f)) // the app's own overrides file only carries edits to generated values; reading it would make edits land there

/** A file's text, or null for a shortcut, a missing file or a very large one. */
export function readText(dir, file) {
  try {
    const s = lstatSync(join(dir, file))
    return s.isFile() && s.size <= MAX_FILE ? readFileSync(join(dir, file), 'utf8') : null
  } catch (e) { if (e.code === 'ENOENT') return null; throw e }
}

const clean = (s) => s.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '')
const themeName = (cls) => clean(cls.replace(/(-app)?-theme$/, '').replace(/^theme-/, '')) || clean(cls)
const isRoot = (s) => /^(:root|html|:host)$/.test(s)
const single = (s) => s.match(/^(?:body|html|:root)?(?:\.([\w-]+)|\[data-(?:theme|mode|color-mode)=["']?([\w-]+)["']?\])$/)
const classes = (s) => [...s.matchAll(/\.([\w-]+)/g)].map((x) => x[1])

/** What one block of variables is, from its selectors and any @media around it. */
function shapeOf(path) {
  const rules = path.filter((p) => p.startsWith('@'))
  if (rules.some((r) => /^@(mixin|function|keyframes|include)/.test(r))) return { kind: 'mixin' }
  const media = rules.find((r) => r.startsWith('@media'))
  const selectors = path.filter((p) => !p.startsWith('@')).join(' ').split(',').map((s) => s.trim()).filter(Boolean)
  const root = !selectors.length || selectors.some(isRoot)
  if (media) {
    const scheme = media.match(/prefers-color-scheme:\s*(dark|light)/)?.[1]
    if (scheme) return root ? { kind: 'theme', name: scheme, selectors } : { kind: 'unknown', selectors }
    if (!root) return { kind: 'unknown', selectors }
    const width = media.match(/(min|max)-width:\s*([\d.]+)/)
    return { kind: 'size', name: width ? `${width[1]}_${clean(width[2])}` : clean(media.slice(6)).slice(0, 40) }
  }
  if (root) return { kind: 'default', selectors }
  if (selectors.every(single)) { const s = single(selectors[0]); return { kind: 'theme', name: themeName(s[1] ?? s[2]), cls: s[1], selectors } }
  return { kind: 'compound', selectors }
}

const COLOUR = /^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([^()]*\)|color-mix\(.*\)|transparent|white|black)$/i
const WHOLE_REF = /^var\(\s*--([\w-]+)\s*\)$/
export function typeOf(name, value) {
  if (COLOUR.test(value)) return 'color'
  if (/font-family/.test(name)) return 'fontFamily'
  if (/shadow/.test(name)) return 'shadow'
  if (/^-?(\d+(\.\d+)?|\.\d+)(px|rem|em|%|vh|vw)$/.test(value)) return 'dimension'
  if (/^(\d+(\.\d+)?|\.\d+)(ms|s)$/.test(value)) return 'duration'
  if (/^-?(\d+(\.\d+)?|\.\d+)$/.test(value)) return /weight/.test(name) ? 'fontWeight' : 'number'
  if (/^cubic-bezier\(/.test(value)) return 'cubicBezier'
  return 'other'
}

/**
 * { base, where, blocks, texts, fingerprint }. `where` says where each value is written: key `id|theme` to
 * { file, start, end, from, to }. `blocks` says where a new value for a theme can be added.
 */
export function readRepo(dir, { id, name, url }) {
  const files = styleFiles(dir)
  const parsed = []
  let empty = null // a default block with nothing in it yet: where a new system's first token goes
  for (const file of files) {
    if (NOT_TOKENS.test(file)) continue
    const text = readText(dir, file)
    if (text === null || !(text.includes('--') || text.includes(':root'))) continue
    const { blocks, decls } = scan(text)
    if (!decls.length) {
      const b = blocks.find((x) => x.path.length === 1 && x.path[0] === ':root')
      if (b && !empty && !NOT_TOKENS.test(file)) empty = { file, close: b.close }
      continue
    }
    parsed.push({ file, text, blocks, decls: decls.map((d) => ({ ...d, shape: shapeOf(blocks[d.block].path) })) })
  }
  const defaults = new Set(parsed.flatMap((p) => p.decls.filter((d) => d.shape.kind === 'default').map((d) => d.name)))
  // A class is a theme only if what it declares is mostly a redefinition of the defaults.
  const byBlock = new Map()
  for (const p of parsed) for (const d of p.decls) { const k = `${p.file}#${d.block}`; (byBlock.get(k) ?? byBlock.set(k, []).get(k)).push(d) }
  const themeClasses = new Map()
  for (const list of byBlock.values()) {
    const s = list[0].shape
    if (s.kind !== 'theme') continue
    // A class may be anything (a component's), so it must mostly redefine defaults. `[data-theme=dark]` names a theme outright, even when the theme is where the variables are first written (no :root default).
    if (s.cls && list.filter((d) => defaults.has(d.name)).length < list.length / 2) { for (const d of list) d.shape = { kind: 'other' } }
    else if (s.cls) themeClasses.set(s.cls, s.name)
  }
  // Classes listed beside :root are other names for the default.
  const defaultClasses = new Set(parsed.flatMap((p) => p.decls.filter((d) => d.shape.kind === 'default').flatMap((d) => d.shape.selectors.flatMap(classes))))
  const known = (c) => themeClasses.has(c) || defaultClasses.has(c)
  /** `.dark.rebrand` or `.rebrand .dark`: the layer is the class that is not a theme. */
  const asLayer = (shape) => {
    const each = shape.selectors.map((s) => { const c = classes(s); return { theme: c.find(known), others: c.filter((x) => !known(x)) } })
    const layer = each[0]?.others[0]
    if (!layer || !each.every((e) => e.theme && e.others.includes(layer))) return null
    const theme = each[0].theme
    return { kind: 'layer', name: themeName(layer), theme: themeClasses.get(theme) ?? null }
  }

  const tokens = new Map(), where = new Map(), blocks = new Map(), texts = new Map()
  const sources = new Map() // file -> { tokens, roles }
  const skipped = { mixin: new Set(), unknown: new Set() }
  const entry = (tid, cssName, file) => tokens.get(tid) ?? tokens.set(tid, { id: tid, type: null, layer: null, origin: 'stated', confidence: null, evidence: [`--${cssName} in ${file}`], provenance: url ? [url] : [], nameSource: 'source', raw: null, formula: null, proposedFix: null, contexts: null, responsive: null, themes: {} }).get(tid)
  for (const p of parsed) {
    for (const d of p.decls) {
      let s = d.shape
      if (s.kind === 'compound') s = asLayer(s) ?? { kind: 'unknown', selectors: s.selectors }
      if (s.kind === 'mixin') { skipped.mixin.add(p.file); continue }
      if (s.kind === 'unknown') { skipped.unknown.add(`${s.selectors?.join(', ')} in ${p.file}`); continue }
      if (s.kind === 'other') continue
      const tid = s.kind === 'size' ? `sets.breakpoint_${s.name}.${d.name}` : s.kind === 'layer' ? `sets.layer_${s.name}.${d.name}` : d.name
      const theme = s.kind === 'theme' || s.kind === 'layer' ? s.theme ?? (s.kind === 'theme' ? s.name : null) : null
      const t = entry(tid, d.name, p.file)
      if (theme) t.themes[theme] = d.value
      else t.raw = d.value
      if (/#\{|\$[\w-]/.test(d.value)) t.readOnly = 'Built by Sass. Edit it in the file.'
      const src = sources.get(p.file) ?? sources.set(p.file, { file: p.file, tokens: new Set(), roles: new Set() }).get(p.file)
      src.tokens.add(tid)
      src.roles.add(s.kind === 'default' ? 'default' : s.kind === 'theme' ? `theme ${s.name}` : s.kind === 'layer' ? `layer ${s.name}` : `screen size ${s.name}`)
      where.set(`${tid}|${theme ?? ''}`, { file: p.file, start: d.start, end: d.end, from: d.from, to: d.to })
      blocks.set(`${s.kind === 'size' || s.kind === 'layer' ? s.name : ''}|${theme ?? ''}`, { file: p.file, close: p.blocks[d.block].close, after: d.to })
      texts.set(p.file, p.text)
    }
  }
  // A value that is only a link has the type of what it points to.
  const list = [...tokens.values()]
  const resolveType = (t, seen = new Set()) => {
    const value = t.raw ?? Object.values(t.themes)[0] ?? ''
    const ref = value.match(WHOLE_REF)?.[1]
    const target = ref && !seen.has(t.id) ? tokens.get(ref) : null
    return target ? resolveType(target, seen.add(t.id)) : typeOf(t.id, value)
  }
  for (const t of list) t.type = resolveType(t)
  // Style files that declare variables but aren't read, and why, so nothing is left out silently.
  const left = []
  for (const file of files) {
    if (!NOT_TOKENS.test(file) || left.length >= 40) continue
    const text = readText(dir, file)
    if (text && /(^|[\s;{])--[\w-]+\s*:/.test(text)) left.push({ file, why: /\.module\./.test(file) ? 'Component styles: variables local to one component.' : 'Documentation, example, test or build copy.' })
  }
  const gaps = [
    ...(skipped.mixin.size ? [{ text: `Values set inside Sass mixins aren’t shown: ${[...skipped.mixin].join(', ')}. Edit them in the file.`, tokens: [] }] : []),
    ...[...skipped.unknown].slice(0, 20).map((u) => ({ text: `Not read, because it is neither the default, a theme, a layer nor a screen size: ${u}.`, tokens: [] })),
  ]
  const base = { id, name, run: url ? `Working copy of ${url.replace(/^https:\/\/github\.com\//, '')}` : 'Created here', captured: new Date().toISOString().slice(0, 10), summary: `Read from the code in ${dir}.`, css: true, tokens: list, problems: [], gaps }
  const hash = createHash('sha1')
  for (const [file, text] of [...texts].sort(([a], [b]) => a.localeCompare(b))) hash.update(`${file}\0${text}\0`)
  if (!texts.size && empty) { texts.set(empty.file, readText(dir, empty.file)); hash.update(`${empty.file}\0${texts.get(empty.file)}\0`) }
  const docs = execFileSync('git', ['-C', dir, 'ls-files', '-z'], { maxBuffer: 5e7 }).toString().split('\0').filter((f) => /\.(md|mdx|markdown)$/i.test(f) && classify(f) === 'docs').sort((a, b) => (/^readme/i.test(a) ? 0 : 1) - (/^readme/i.test(b) ? 0 : 1) || a.split('/').length - b.split('/').length || a.localeCompare(b)).slice(0, 80)
  return { base, where, blocks, texts, empty, docs, sources: [...sources.values()].map((x) => ({ file: x.file, tokens: x.tokens.size, roles: [...x.roles] })).sort((a, b) => a.file.localeCompare(b.file)), left, fingerprint: hash.digest('hex') }
}
