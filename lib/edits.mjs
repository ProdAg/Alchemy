// The user's edits to token names and values. The import is never changed: edits are replayed on top of it.
import { createHash } from 'node:crypto'
import { build, written, refsOf, isTextStyle, isMix, linkWithinLayer, LAYER } from './model.mjs'
import { layerOfNeighbour } from './neighbour.mjs'
import { IS_PROBLEM } from './import/components.mjs'
import { heading, groupLockedBecause, groupOf, groupWords, defaultGroup, slug } from './view.mjs'

export class EditError extends Error {}
const fail = (message) => { throw new EditError(message) }

const NAME = /^[A-Za-z0-9_-]{1,120}$/
// Shadows and gradients have a text form below. No import holds the other combined types yet.
const COMPOSITE = ['border', 'transition', 'strokeStyle']
const WEIGHTS = ['thin', 'hairline', 'extra-light', 'ultra-light', 'light', 'normal', 'regular', 'book', 'medium', 'semi-bold', 'demi-bold', 'bold', 'extra-bold', 'ultra-bold', 'black', 'heavy', 'extra-black', 'ultra-black']
const NUM = '-?(?:\\d+(?:\\.\\d+)?|\\.\\d+)'

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const isShadow = (v) => isObject(v) && 'offsetX' in v
const isStop = (v) => isObject(v) && 'position' in v

const partText = (v) => (typeof v === 'string' ? v : written(v))
const shadowText = (s) => [s.offsetX, s.offsetY, s.blur, s.spread, s.color].map(partText).concat(s.inset ? ['inset'] : []).join(' ')

export const formulaText = (f) => `${f.ref} × ${f.multiply}`

/** The text shown in the value field for a raw value. */
export function toInput(raw) {
  if (raw === null || raw === undefined) return ''
  if (isShadow(raw)) return shadowText(raw)
  if (Array.isArray(raw) && raw.length && raw.every(isShadow)) return raw.map(shadowText).join(', ')
  if (Array.isArray(raw) && raw.length && raw.every(isStop)) return raw.map((s) => `${partText(s.color)} ${s.position}`).join(', ')
  if (Array.isArray(raw)) return raw.every((x) => typeof x === 'number') ? `cubic-bezier(${raw.join(', ')})` : raw.every((x) => typeof x === 'string') ? raw.join(', ') : JSON.stringify(raw)
  return written(raw)
}

export function lockedBecause(entry, css) {
  const raw = entry.raw
  // Set by the working-copy reader for values the code builds, such as with Sass.
  if (entry.readOnly) return entry.readOnly
  if (!css && raw !== null && typeof raw === 'object' && COMPOSITE.includes(entry.type)) return 'Values made of several parts can’t be edited yet.'
  return null
}

export function rgbParts(text) {
  const hex = text.match(/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i)?.[1]
  if (hex) {
    const full = hex.length < 6 ? [...hex].map((c) => c + c).join('') : hex
    return { rgb: [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)), alpha: full.length === 8 ? Math.round((parseInt(full.slice(6), 16) / 255) * 1000) / 1000 : 1 }
  }
  const m = text.match(new RegExp(`^rgba?\\(\\s*(${NUM})\\s*,\\s*(${NUM})\\s*,\\s*(${NUM})\\s*(?:,\\s*(${NUM})\\s*)?\\)$`, 'i'))
  if (!m) return null
  const rgb = [m[1], m[2], m[3]].map(Number)
  const alpha = m[4] === undefined ? 1 : Number(m[4])
  return rgb.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) && alpha >= 0 && alpha <= 1 ? { rgb, alpha } : null
}

/** Split on a separator, but not inside brackets or braces. */
function split(text, separator) {
  const out = []
  let depth = 0, part = ''
  for (const ch of text) {
    if (ch === '(' || ch === '{') depth++
    if (ch === ')' || ch === '}') depth--
    if (depth === 0 && separator.test(ch)) { out.push(part); part = '' } else part += ch
  }
  return [...out, part].map((x) => x.trim())
}

const SHADOW_HELP = 'Enter each layer as: x y blur spread colour, such as 0px 8px 16px 0px rgba(0, 0, 0, 0.08). Separate layers with commas.'
const GRADIENT_HELP = 'Enter two or more stops as: colour position, such as #ffffff 0, {color.blue} 1.'

function parseShadow(text) {
  return split(text, /,/).map((layer) => {
    const words = split(layer, /\s/).filter(Boolean)
    const inset = words.at(-1) === 'inset' && !!words.pop()
    if (words.length < 3 || words.length > 5) fail(SHADOW_HELP)
    const color = parseValue('color', words.pop(), false)
    const [offsetX, offsetY, blur = { value: 0, unit: 'px' }, spread = { value: 0, unit: 'px' }] = words.map((w) => parseValue('dimension', w, false))
    return { color, offsetX, offsetY, blur, spread, ...(inset ? { inset: true } : {}) }
  })
}

function parseGradient(text) {
  const stops = split(text, /,/).map((stop) => {
    const words = split(stop, /\s/).filter(Boolean)
    const at = words.length === 2 ? words[1].match(/^(\d+(?:\.\d+)?|\.\d+)(%?)$/) : null
    if (!at) fail(GRADIENT_HELP)
    const position = at[2] ? Number(at[1]) / 100 : Number(at[1])
    if (position > 1) fail('A stop’s position runs from 0 to 1, or 0% to 100%.')
    return { color: parseValue('color', words[0], false), position }
  })
  if (stops.length < 2) fail(GRADIENT_HELP)
  return stops
}

/** `size.root.base × 4` (also written with * or a spaced x). Returns null for anything else. */
export function parseFormula(text) {
  const m = String(text).trim().match(new RegExp(`^\\{?([^{}\\s×*]+)\\}?(?:\\s*[×*]\\s*|\\s+x\\s+)(${NUM})$`))
  return m ? { ref: m[1], multiply: Number(m[2]) } : null
}

export const MIX_HELP = 'Enter a mix as: color-mix(in srgb, {color.brand} 8%, #ffffff). It takes a colour space and two colours, each with an optional percentage.'
const SPACE = /^in (srgb|srgb-linear|display-p3|lab|oklab|xyz|xyz-d50|xyz-d65|hsl|hwb|lch|oklch)( (shorter|longer|increasing|decreasing) hue)?$/
const KEYWORD = /^(transparent|white|black)$/i

/** `color-mix()` as a value of its own parts, so the links inside it work like any other link. Nothing is calculated. */
function parseMix(text, depth = 0) {
  const body = text.match(/^color-mix\(([^]*)\)$/i)?.[1]
  const [first, ...colours] = split(body ?? '', /,/)
  const space = (first ?? '').replace(/\s+/g, ' ').toLowerCase()
  if (depth > 2 || !SPACE.test(space) || colours.length !== 2) fail(MIX_HELP)
  const parts = colours.map((colour) => {
    const words = split(colour, /\s/).filter(Boolean)
    const shares = words.filter((w) => /^(\d+(\.\d+)?|\.\d+)%$/.test(w))
    const rest = words.filter((w) => !shares.includes(w))
    if (rest.length !== 1 || shares.length > 1 || (shares.length && parseFloat(shares[0]) > 100)) fail(MIX_HELP)
    const word = rest[0]
    const value = /^color-mix\(/i.test(word) ? parseMix(word, depth + 1) : KEYWORD.test(word) ? word.toLowerCase() : parseValue('color', word, false)
    return { color: value, ...(shares.length ? { share: shares[0] } : {}) }
  })
  return { mix: { space, parts } }
}

export const TEXT_STYLE_HELP = 'Enter: weight size/line-height family, such as 700 32px/42px Poppins, sans-serif. Letter spacing goes after a bar: | -0.5px. Any part can be a reference.'
/** The kind of token each part of a text style may point to. */
export const PART_TYPES = { fontFamily: ['fontFamily'], fontWeight: ['fontWeight'], fontSize: ['dimension'], lineHeight: ['dimension', 'number'], letterSpacing: ['dimension'] }

function parseTextStyle(text) {
  const [main, spacing, ...rest] = split(text, /\|/)
  const words = split(main.replace(/\s*\/\s*/g, '/'), /\s/).filter(Boolean)
  const size = split(words[1] ?? '', /\//)
  if (rest.length || words.length < 3 || size.length !== 2 || spacing === '') fail(TEXT_STYLE_HELP)
  const part = (type, value) => parseValue(type, value, false)
  const line = /^\{/.test(size[1]) || /[a-z]$/i.test(size[1]) ? part('dimension', size[1]) : part('number', size[1])
  return { fontFamily: part('fontFamily', words.slice(2).join(' ')), fontWeight: part('fontWeight', words[0]), fontSize: part('dimension', size[0]), lineHeight: line, ...(spacing === undefined ? {} : { letterSpacing: part('dimension', spacing) }) }
}

/** Typed text to a raw value in the import's own format. Throws with a reason the user can act on. */
export function parseValue(type, text, css) {
  const t = String(text).trim()
  if (!t) fail('Enter a value.')
  if (t.length > 500) fail('That value is too long.')
  const ref = t.match(/^\{([^{}"]+)\}$/)?.[1] ?? (css ? t.match(/^var\(\s*--([\w-]+)\s*\)$/)?.[1] : null)
  if (ref) return css ? `var(--${ref})` : `{${ref}}`
  if (!css && type === 'shadow') return parseShadow(t)
  if (!css && type === 'gradient') return parseGradient(t)
  if (!css && type === 'color' && /^color-mix\(/i.test(t)) return parseMix(t)
  if (!css && type === 'typography') return parseTextStyle(t)
  if (type === 'color') {
    if (css) {
      // A mix is kept as the code writes it, once it is plainly only a mix.
      if (/^color-mix\(in [^;{}<>\\@]*\)$/i.test(t) && !/url\s*\(|expression\s*\(|\/\*/i.test(t)) return t
      const hsl = new RegExp(`^hsla?\\(\\s*${NUM}\\s*,\\s*${NUM}%\\s*,\\s*${NUM}%\\s*(,\\s*${NUM}\\s*)?\\)$`, 'i')
      if (rgbParts(t) || hsl.test(t) || /^(transparent|white|black)$/i.test(t)) return t
      fail('Enter a colour such as #ff9580 or rgb(255, 149, 128), or a reference such as var(--name).')
    }
    const c = rgbParts(t) ?? fail('Enter a colour such as #ff9580 or rgba(0, 0, 0, 0.08), or a reference such as {color.root.salmon.300}.')
    const raw = { colorSpace: 'srgb', components: c.rgb.map((n) => Math.round((n / 255) * 10000) / 10000), hex: '#' + c.rgb.map((n) => n.toString(16).padStart(2, '0')).join('') }
    return c.alpha === 1 ? raw : { ...raw, alpha: c.alpha }
  }
  if (type === 'dimension') {
    if (t === '0') return css ? '0' : { value: 0, unit: 'px' }
    const m = t.match(new RegExp(`^(${NUM})(${css ? 'px|rem|em|%|vh|vw' : 'px|rem'})$`)) ?? fail(`Enter a size with a unit, such as 16px or 1rem, or a reference.`)
    return css ? t : { value: Number(m[1]), unit: m[2] }
  }
  if (type === 'duration') {
    const m = t.match(/^(\d+(?:\.\d+)?|\.\d+)(ms|s)$/) ?? fail('Enter a time such as 150ms or 0.2s, or a reference.')
    return css ? t : { value: Number(m[1]), unit: m[2] }
  }
  if (type === 'number') return new RegExp(`^${NUM}$`).test(t) ? Number(t) : fail('Enter a number, or a reference.')
  if (type === 'fontWeight') {
    if (/^\d+$/.test(t) && Number(t) >= 1 && Number(t) <= 1000) return Number(t)
    return WEIGHTS.includes(t) ? t : fail('Enter a weight from 1 to 1000, or a name such as bold.')
  }
  if (type === 'cubicBezier') {
    const n = (t.match(/^(?:cubic-bezier)?\(?([^()]+)\)?$/)?.[1] ?? '').split(',').map((x) => (x.trim() === '' ? NaN : Number(x)))
    if (n.length !== 4 || n.some((x) => !Number.isFinite(x)) || [n[0], n[2]].some((x) => x < 0 || x > 1)) fail('Enter four numbers such as cubic-bezier(0.2, 0, 0, 1). The first and third must be from 0 to 1.')
    return css ? t : n // CSS keeps the user's own writing of the numbers
  }
  // Free text must not be able to load anything or break out of a style value.
  let depth = 0
  for (const ch of t) { if (ch === '(') depth++; if (ch === ')' && --depth < 0) break }
  if (/[;{}<>\\@]|url\s*\(|expression\s*\(|\/\*/i.test(t) || depth !== 0) fail('That value contains characters that aren’t allowed.')
  if (type === 'fontFamily' && !css) { const list = t.split(',').map((x) => x.trim().replace(/^["']|["']$/g, '')); if (list.some((x) => !x)) fail('Enter font names separated by commas.'); return list.length === 1 ? list[0] : list }
  if (!css) fail('This value can’t be edited yet. You can enter a reference instead.')
  return t
}

/** Point every reference to a renamed token at its new name, anywhere inside a value. `names` maps old to new. */
function relink(value, names) {
  if (typeof value === 'string') {
    return value
      .replace(/\{([^{}"]+)\}/g, (whole, id) => (names.has(id) ? `{${names.get(id)}}` : whole))
      .replace(/var\(\s*--([\w-]+)(?=\s*[,)])/g, (whole, id) => (names.has(id) ? `var(--${names.get(id)}` : whole))
  }
  if (Array.isArray(value)) return value.map((v) => relink(v, names))
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, relink(v, names)]))
  return value
}

/** Give tokens new names and move every link with them. No value changes. */
function renameAll(entries, names) {
  const to = new Set(names.values())
  if (entries.some((e) => [e.raw, ...Object.values(e.themes ?? {})].some((v) => refsOf(v).some((r) => to.has(r) && !names.has(r))))) {
    fail('Something already points to a new name, which doesn’t exist yet. Renaming would silently change it.')
  }
  const follow = (ref) => names.get(ref) ?? ref
  return entries.map((e) => ({
    ...e,
    id: follow(e.id),
    raw: relink(e.raw, names),
    themes: relink(e.themes ?? {}, names),
    contexts: relink(e.contexts, names),
    responsive: relink(e.responsive, names),
    formula: e.formula && names.has(e.formula.ref) ? { ...e.formula, ref: follow(e.formula.ref) } : e.formula,
    proposedFix: e.proposedFix && names.has(e.proposedFix.ref) ? { ...e.proposedFix, ref: follow(e.proposedFix.ref) } : e.proposedFix,
  }))
}

/** A layer's value goes by its normal token's name, as in the code, so the two are renamed together. */
function withLayers(entries, names) {
  const out = new Map(names)
  for (const e of entries) {
    const m = e.id.match(LAYER)
    if (m && names.has(m[2])) out.set(e.id, m[1] + names.get(m[2]))
  }
  return out
}

export const nameOf = (id, css) => (css ? id : id.split('.').at(-1))

function rename(entries, edit, css) {
  const from = edit.token
  const name = String(edit.to).trim()
  if (!NAME.test(name)) fail('Use letters, numbers, hyphens and underscores only, with no spaces or dots.')
  const to = css ? name : [...from.split('.').slice(0, -1), name].join('.')
  if (to === from) return { entries, id: from, names: new Map() }
  if (entries.some((e) => e.id === to)) fail(`There is already a token called ${to}.`)
  if (!css && entries.some((e) => e.id.startsWith(`${to}.`))) fail(`${to} is already the name of a group.`)
  const normal = from.match(LAYER)?.[2]
  if (normal && entries.some((e) => e.id === normal)) fail(`This is the layer’s value of ${normal}. Rename that token, and the layer follows.`)
  const names = withLayers(entries, new Map([[from, to]]))
  return { id: to, entries: renameAll(entries, names), names }
}

/** Each entry's group: the one it was given, else the one its name suggests. */
const groupsOf = (entries) => { const words = groupWords(entries); return (e) => groupOf(e, words) }
const inside = (g, path) => g === path || g.startsWith(`${path}.`)

/** Rename one part of the path of a group, for every token in it. Only where they are listed changes: no name, value or link. */
function renameGroup(entries, edit, css) {
  const from = edit.token
  const of = groupsOf(entries)
  const members = entries.filter((e) => inside(of(e), from))
  if (!members.length) fail(`There is no group called ${from}.`)
  const why = groupLockedBecause(from, css)
  if (why) fail(why)
  const name = String(edit.to).trim()
  // In CSS names a group has one level, so its own name cannot hold a dot.
  if (!NAME.test(name)) fail('Use letters, numbers, hyphens and underscores only, with no spaces or dots.')
  const to = css ? name : [...from.split('.').slice(0, -1), name].join('.')
  if (to === from) return { entries, id: from, names: new Map() }
  if (entries.some((e) => inside(of(e), to))) fail(`There is already a group called ${to}. Renaming would merge the two.`)
  const mine = new Set(members)
  return { id: to, entries: entries.map((e) => (mine.has(e) ? { ...e, group: to + of(e).slice(from.length) } : e)), names: new Map() }
}

/** Put one token in a group (a path, or none), without touching its name. */
function regroup(entries, edit, css) {
  const id = String(edit.token)
  if (/^sets\./.test(id)) fail('A screen size or layer value can’t be moved to a group yet.')
  const to = String(edit.to).trim()
  if (to && (!to.split('.').every((p) => NAME.test(p)) || (css && to.includes('.')) || /^sets(\.|$)/.test(to))) fail(`Use letters, numbers, hyphens and underscores in a group name${css ? '' : ', with dots between levels'}.`)
  return { entries: entries.map((e) => (e.id === id ? { ...e, group: to } : e)), id }
}

const originalHeading = (e) => heading({ ...e, refs: e.formula ? [e.formula.ref] : refsOf(e.raw) })

/** Section headings by the name the tool first gave each: first name to current name. */
export const sectionsOf = (entries) => new Map(entries.map((e) => [originalHeading(e), originalHeading(e)]))

const SECTION_NAME = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,59}$/
const RESERVED = ['tokens', 'changes', 'release']

/** A section's name is also its file name when files follow headings, so two may never come to the same file. */
function renameSection(entries, edit, sections) {
  const from = [...sections].find(([, now]) => now === edit.token)?.[0] ?? fail(`There is no section called ${edit.token}.`)
  const to = String(edit.to).trim().replace(/\s+/g, ' ')
  if (to === edit.token) return { entries, id: to, names: new Map() }
  if (!SECTION_NAME.test(to) || !slug(to)) fail('Use up to 60 letters, numbers, spaces, hyphens and underscores, starting with a letter or number.')
  if (RESERVED.includes(slug(to))) fail(`“${to}” is kept for the export’s own files. Choose another name.`)
  const clash = [...sections].find(([first, now]) => first !== from && slug(now) === slug(to))
  if (clash) fail(`There is already a section called ${clash[1]}. Two sections would share one file name.`)
  sections.set(from, to)
  return { entries, id: to, names: new Map() }
}

/** Put one token under another existing section. The section is remembered by its first name, so renaming the section takes the token with it. */
function moveToken(entries, edit, sections) {
  const from = [...sections].find(([, now]) => now === String(edit.to).trim())?.[0] ?? fail(`There is no section called ${edit.to}.`)
  return { entries: entries.map((e) => (e.id === edit.token ? { ...e, movedTo: from } : e)), id: edit.token }
}

/** Fill in what a theme inherits from the theme it sits on. */
export function layer(entries, bases = {}) {
  return entries.map((e) => {
    const inherited = Object.entries(bases).filter(([child, parent]) => e.themes?.[child] === undefined && e.themes?.[parent] !== undefined)
    return inherited.length ? { ...e, themes: { ...e.themes, ...Object.fromEntries(inherited.map(([child, parent]) => [child, e.themes[parent]])) } } : e
  })
}

function problemsIn(tokens) {
  const bad = new Set()
  for (const t of tokens) {
    if (t.status === 'broken' || t.status === 'circular') bad.add(`${t.id} `)
    for (const [name, v] of Object.entries(t.themes)) if (v.status !== 'ok') bad.add(`${t.id} ${name}`)
  }
  return bad
}

function setValue(entries, edit, css, themes, bases) {
  const entry = entries.find((e) => e.id === edit.token)
  const theme = edit.theme || null
  if (theme && !themes.includes(theme)) fail('That theme doesn’t exist.')
  const locked = lockedBecause(entry, css)
  if (locked) fail(locked)
  const formula = !css && !theme && entry.type === 'dimension' ? parseFormula(edit.to) : null
  let raw = formula ? null : parseValue(entry.type, edit.to, css)
  // A single shadow layer stays in whichever shape it arrived in.
  if (!css && entry.type === 'shadow' && Array.isArray(raw) && raw.length === 1 && !(Array.isArray(entry.raw) && entry.raw.length === 1)) raw = raw[0]
  const byId = new Map(entries.map((e) => [e.id, e]))
  const wants = (id, type) => {
    const target = byId.get(id) ?? fail(`There is no token called ${id}.`)
    if (target.type !== type && target.type !== 'other' && type !== 'other') fail(`${id} is a ${target.type} token; a ${type} is needed here.`)
  }
  if (formula) wants(formula.ref, 'dimension')
  if (LAYER.test(entry.id)) {
    // A link to a name the layer declares means the layer's value, as in the code.
    raw = linkWithinLayer(raw, entry.id, (id) => byId.has(id))
    if (refsOf(raw).includes(entry.id.match(LAYER)[2])) fail('That would make the links go round in a loop.')
  }
  const outside = [...refsOf(raw), ...(formula ? [formula.ref] : [])].find((ref) => LAYER.test(ref) && !entry.id.startsWith(ref.match(LAYER)[1]))
  if (outside) fail(`${outside} belongs to an optional layer, so only that layer’s values can point to it.`)
  if (isMix(raw)) {
    for (const ref of refsOf(raw)) {
      const target = byId.get(ref) ?? fail(`There is no token called ${ref}.`)
      if (!['color', 'other'].includes(target.type)) fail(`${ref} is a ${target.type} token; a color is needed here.`)
    }
  }
  if (isTextStyle(raw)) {
    for (const [key, v] of Object.entries(raw)) for (const ref of refsOf(v)) {
      const target = byId.get(ref) ?? fail(`There is no token called ${ref}.`)
      if (![...PART_TYPES[key], 'other'].includes(target.type)) fail(`${ref} is a ${target.type} token; it can’t be a text style’s ${key}.`)
    }
  }
  // Inside a shadow or gradient, each part must point at the right kind of token.
  const parts = [raw].flat().filter((p) => isShadow(p) || isStop(p))
  for (const part of parts) {
    for (const [key, v] of Object.entries(part)) if (typeof v === 'string') for (const ref of refsOf(v)) wants(ref, key === 'color' ? 'color' : 'dimension')
  }
  for (const ref of refsOf(raw)) {
    const target = byId.get(ref)
    if (!target) fail(`There is no token called ${ref}.`)
    const whole = typeof raw === 'string' && /^(\{[^{}]+\}|var\(\s*--[\w-]+\s*\))$/.test(raw)
    if (whole && target.type !== entry.type && target.type !== 'other' && entry.type !== 'other') fail(`${ref} is a ${target.type} token; this one is a ${entry.type}.`)
  }
  const next = entries.map((e) => {
    if (e !== entry) return e
    if (theme) return { ...e, themes: { ...e.themes, [theme]: raw } }
    const { written: _w, ...rest } = e
    return { ...rest, raw, formula, broken: false, proposedFix: null }
  })
  // Refuse anything that leaves this token, or any other, with a loop or a missing link that wasn't there before.
  const before = problemsIn(build(layer(entries, bases)))
  const after = build(layer(next, bases))
  const mine = after.find((t) => t.id === edit.token)
  const status = theme ? mine.themes[theme].status : mine.status
  const added = [...problemsIn(after)].filter((k) => !before.has(k))
  if (status === 'circular' || added.some((k) => after.find((t) => k.startsWith(`${t.id} `))?.status === 'circular')) fail('That would make the links go round in a loop.')
  if (status !== 'ok' && status !== 'theme-only') fail('That points to a token with no working value.')
  if (added.length) fail(`That would break ${added.length} other token${added.length > 1 ? 's' : ''}, including ${added[0].split(' ')[0]}.`)
  return { entries: next, id: edit.token }
}

/** A name up to its last part: tokens that share it belong together (`letter-spacing-h1-` for `letter-spacing-h1-bold`). */
export const stemOf = (id) => { const at = Math.max(id.lastIndexOf('-'), id.lastIndexOf('.')); return at > 2 ? id.slice(0, at + 1) : null }
const ADDABLE = ['dimension', 'number', 'fontWeight', 'fontFamily', 'color', 'duration']

/** A new token, made so that links already asking for its name have something to find. Marked low confidence: its value is a starting point. */
function addToken(entries, edit, css, sections = new Map()) {
  const id = String(edit.token)
  if (/^sets\./.test(id) || !id.split('.').every((p) => NAME.test(p)) || (css && id.includes('.'))) fail('That isn’t a name a token can have.')
  if (entries.some((e) => e.id === id)) fail(`There is already a token called ${id}.`)
  if (!ADDABLE.includes(edit.type)) fail('A token of that type can’t be created here.')
  const raw = parseValue(edit.type, edit.to, css)
  const entry = { id, type: edit.type, layer: layerOfNeighbour(id, entries) ?? null, origin: 'inferred', confidence: 'low', evidence: [], provenance: [edit.hand ? 'created here by hand' : 'created here because other tokens link to it'], nameSource: 'source', raw, formula: null, proposedFix: null, contexts: null, responsive: null, themes: {}, importedId: id }
  // Placed where the user said: a group by name (made by naming it) and one of the sections that exist.
  if (edit.group != null && String(edit.group).trim()) {
    const group = String(edit.group).trim()
    if (!group.split('.').every((p) => NAME.test(p)) || (css && group.includes('.')) || /^sets(\.|$)/.test(group)) fail(`Use letters, numbers, hyphens and underscores in a group name${css ? '' : ', with dots between levels'}.`)
    entry.group = group
  }
  if (edit.heading != null && String(edit.heading).trim()) {
    const name = String(edit.heading).trim().toLowerCase()
    const found = [...sections].find(([, now]) => now.toLowerCase() === name)
    if (!found) fail(`There is no section called ${edit.heading}. Sections can’t be created here.`)
    entry.movedTo = found[0]
  }
  // It goes in with the tokens it is most like: right after the last one that shares its name up to the last part.
  const stem = stemOf(id)
  let after = -1
  if (stem) entries.forEach((e, i) => { if (stemOf(e.id) === stem && !/^sets\./.test(e.id)) after = i })
  return { entries: after < 0 ? [...entries, entry] : [...entries.slice(0, after + 1), entry, ...entries.slice(after + 1)], id }
}

/** A short, stable name for a problem note, so a decision about it can be saved. */
export const problemKey = (text) => createHash('sha1').update(String(text)).digest('hex').slice(0, 12)

/** Remove one token. Tokens that linked to it are left broken, so they show as problems to fix. */
function deleteToken(entries, edit) {
  const id = String(edit.token)
  if (!entries.some((e) => e.id === id)) fail(`There is no token called ${id}.`)
  if (/^sets\./.test(id)) fail('A screen size or layer value can’t be deleted yet.')
  return { entries: entries.filter((e) => e.id !== id), id }
}

/** Remove every token in a group. */
function deleteGroup(entries, edit, css) {
  const path = String(edit.token)
  const of = groupsOf(entries)
  const members = entries.filter((e) => inside(of(e), path))
  if (!members.length) fail(`There is no group called ${path}.`)
  const why = groupLockedBecause(path, css)
  if (why) fail(why.replace('rename', 'delete'))
  if (members.some((e) => /^sets\./.test(e.id))) fail('A screen size or layer value can’t be deleted yet.')
  const gone = new Set(members.map((e) => e.id))
  return { entries: entries.filter((e) => !gone.has(e.id)), id: path }
}

/** Apply one edit. New saves and the replay of saved edits both come through here, so both get the same checks. */
export function applyEdit(entries, edit, { css, themes, bases, sections }) {
  // Marking a problem fixed changes no token: compose reads it from the saved edits.
  if (edit.field === 'resolve') return { entries }
  if (edit.field === 'delete') return deleteToken(entries, edit)
  if (edit.field === 'deletegroup') return deleteGroup(entries, edit, css)
  if (edit.field === 'section') return renameSection(entries, edit, sections)
  if (edit.field === 'group') return renameGroup(entries, edit, css)
  if (edit.field === 'add') return addToken(entries, edit, css, sections)
  if (!entries.some((e) => e.id === edit.token)) fail(`There is no token called ${edit.token}.`)
  if (edit.field === 'regroup') return regroup(entries, edit, css)
  // A renamed token stays in the group it was in.
  if (edit.field === 'name') { const of = groupsOf(entries); return rename(entries.map((e) => (e.id === edit.token && e.group === undefined ? { ...e, group: of(e) } : e)), edit, css) }
  if (edit.field === 'move') return moveToken(entries, edit, sections)
  if (edit.field === 'value') return setValue(entries, edit, css, themes, bases)
  return fail('Unknown kind of edit.')
}

export const themesOf = (entries) => [...new Set(entries.flatMap((e) => Object.keys(e.themes ?? {})))]
const shownInput = (e) => (e.formula ? formulaText(e.formula) : e.written ?? toInput(e.raw))

/** The raw (unresolved) value of every token as it stands now, by current id, with themes layered. */
export function replay(base, edits = []) {
  let entries = base.tokens.map((e) => ({ ...e }))
  const ctx = { css: base.css, themes: themesOf(base.tokens), bases: base.themeBases, sections: sectionsOf(base.tokens) }
  for (const edit of edits) { try { entries = applyEdit(entries, edit, ctx).entries } catch (err) { if (!(err instanceof EditError)) throw err } }
  return new Map(layer(entries, base.themeBases).map((e) => [e.id, e]))
}

/** The import plus the user's edits: what the screens and the chat read. */
export function compose(base, edits = []) {
  const themes = themesOf(base.tokens)
  const sections = sectionsOf(base.tokens)
  const ctx = { css: base.css, themes, bases: base.themeBases, sections }
  let entries = base.tokens.map((e) => ({ ...e, importedId: e.id }))
  const moved = new Map(base.tokens.map((e) => [e.id, e.id]))
  const skipped = []
  // ponytail: each value edit rebuilds the model twice; cache it if there are ever thousands of edits.
  for (const edit of edits) {
    try {
      const done = applyEdit(entries, edit, ctx)
      entries = done.entries
      if (done.names?.size) for (const [first, now] of moved) if (done.names.has(now)) moved.set(first, done.names.get(now))
    } catch (err) {
      if (!(err instanceof EditError)) throw err
      skipped.push({ text: `Your saved edit to ${edit.token} (${edit.field}) was skipped: ${err.message} The token keeps its imported ${edit.field}. Make the edit again if you still want it.`, tokens: [] })
    }
  }
  const imported = new Map(base.tokens.map((e) => [e.id, e]))
  const byId = new Map(entries.map((e) => [e.id, e]))
  // An imported reference that only differs because its target was renamed is not a value edit.
  const renamed = new Map([...moved].filter(([first, now]) => first !== now))
  const asNow = (value) => relink(value, renamed)
  // What the import alone could not resolve: a link can be broken without the import flagging it.
  const wasBad = new Map(build(layer(base.tokens, base.themeBases)).map((t) => [t.id, t.status === 'broken' || t.status === 'circular']))
  const layered = layer(entries, base.themeBases)
  const shownById = new Map(layered.map((e) => [e.id, e]))
  const words = groupWords(layered)
  const tokens = build(layered).map(({ importedId, ...t }) => {
    const e = byId.get(t.id) // the token's own values, which is what "edited" is judged on
    // A token created here has no import to compare with: it takes the section of the tokens it is most like.
    const like = imported.has(importedId) ? null : entries.find((x) => stemOf(x.id) && stemOf(x.id) === stemOf(t.id) && imported.has(x.importedId))
    const was = imported.get(importedId) ?? e
    const home = imported.has(importedId) ? was : like ? imported.get(like.importedId) : e
    // What the imported value would read as today, allowing for renamed tokens.
    const expected = was.formula ? formulaText({ ...was.formula, ref: moved.get(was.formula.ref) ?? was.formula.ref }) : toInput(asNow(was.written ?? was.raw))
    const edited = {}
    if (nameOf(t.id, base.css) !== nameOf(importedId, base.css)) edited.name = importedId
    if (shownInput(e) !== expected) edited.value = shownInput(was)
    for (const [name, raw] of Object.entries(e.themes ?? {})) {
      const old = was.themes?.[name]
      if (old === undefined || toInput(raw) !== asNow(toInput(old))) (edited.themes ??= {})[name] = old === undefined ? null : toInput(old)
    }
    const locked = lockedBecause(e, base.css)
    return {
      ...t,
      importedId, // never changes, even when the token is renamed
      group: e.group ?? defaultGroup(t.id, words),
      heading: e.movedTo ? sections.get(e.movedTo) : sections.get(originalHeading(home)) ?? originalHeading(home),
      headingFrom: e.movedTo ?? originalHeading(home),
      input: shownInput(e),
      themes: Object.fromEntries(Object.entries(t.themes).map(([n, v]) => [n, {
        ...v, input: toInput(shownById.get(t.id).themes[n]), ...(e.themes?.[n] === undefined ? { from: base.themeBases[n] } : {}),
      }])),
      ...(locked ? { locked } : {}),
      ...(Object.keys(edited).length ? { edited } : {}),
      ...((was.broken || wasBad.get(importedId)) && t.status === 'ok' ? { repaired: true } : {}),
    }
  })
  const follow = (n) => ({ ...n, tokens: n.tokens.map((i) => moved.get(i) ?? i) })
  const now = new Map(tokens.map((t) => [t.id, t]))
  // A problem shows as fixed once every token it names was imported broken and now works, whatever its wording.
  // The user can also say a problem is fine as it is.
  // A token that was in the import and is no longer there was deleted.
  const deleted = new Set([...moved.values()].filter((id) => !now.has(id)))
  const resolved = new Set(edits.filter((e) => e.field === 'resolve').map((e) => e.token))
  const mark = (n) => {
    const id = problemKey(n.text)
    if (resolved.has(id)) return { ...n, id, fixed: true, manual: true }
    const dealt = (i) => now.get(i)?.repaired || (!now.has(i) && deleted.has(i))
    return n.tokens.length && n.tokens.every(dealt) ? { ...n, id, fixed: true } : { ...n, id }
  }
  // A component follows the tokens it uses through renames, and drops a use of one that was deleted.
  const components = (base.components ?? []).map((c) => ({ ...c, uses: c.uses.map((u) => ({ ...u, token: moved.get(u.token) ?? u.token })).filter((u) => now.has(u.token)) }))
  return { ...base, themes, tokens, components, problems: [...[...base.problems, ...base.gaps.filter((n) => IS_PROBLEM.test(n.text))].map(follow).map(mark), ...skipped], gaps: base.gaps.filter((n) => !IS_PROBLEM.test(n.text)).map(follow) }
}
