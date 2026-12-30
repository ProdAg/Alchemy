// The fixed check, not written by the AI: every value must really be in the captures.
// It proves a value was there. It can't prove that a name, role or link is right.
import { parseValue, rgbParts, PART_TYPES } from '../edits.mjs'
import { build, isTextStyle, isMix, mixText, written, linkWithinLayer, LAYER, TEXT_PARTS } from '../model.mjs'

export const TYPES = ['color', 'dimension', 'number', 'fontFamily', 'fontWeight', 'shadow', 'gradient', 'duration', 'cubicBezier', 'typography']
const ORIGINS = ['stated', 'observed', 'inferred']
const LAYERS = ['root', 'admin', 'intermediate', 'semantic', 'component']
const ID = /^[A-Za-z0-9_-]{1,60}(\.[A-Za-z0-9_-]{1,60}){0,7}$/

const colourKey = (rgb, alpha = 1) => `${rgb.join(',')},${Math.round(alpha * 100) / 100}`

function hslRgb(h, s, l) {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100)
  const f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))) }
  return [f(0), f(8), f(4)]
}

export function coloursIn(text, out = new Set()) {
  for (const [m] of text.matchAll(/#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![0-9a-zA-Z])/g)) { const c = rgbParts(m); if (c) out.add(colourKey(c.rgb, c.alpha)) }
  for (const [, r, g, b, a] of text.matchAll(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/g)) out.add(colourKey([r, g, b].map((n) => Math.round(Number(n))), a === undefined ? 1 : a.endsWith('%') ? parseFloat(a) / 100 : Number(a)))
  for (const [, h, s, l, a] of text.matchAll(/hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%(?:\s*[,/]\s*([\d.]+%?))?\s*\)/g)) out.add(colourKey(hslRgb(+h, +s, +l), a === undefined ? 1 : a.endsWith('%') ? parseFloat(a) / 100 : Number(a)))
  if (/\bwhite\b/i.test(text)) out.add('255,255,255,1')
  if (/\bblack\b/i.test(text)) out.add('0,0,0,1')
  return out
}

/** Everything a value can be checked against, gathered once per capture. */
export function indexOf(data) {
  const texts = []
  const styles = new Set()
  for (const p of data.pages) {
    texts.push(p.text, p.html)
    for (const list of Object.values(p.elements)) for (const e of list) for (const v of Object.values(e.s)) styles.add(v)
    for (const s of p.states) for (const d of [s.hover, s.focus]) for (const pair of Object.values(d)) for (const v of pair) styles.add(v)
  }
  for (const c of data.css) texts.push(c.text)
  // Repository files that can state a value. Not AI instructions, tests, old notes or settings.
  const states = ['tokens', 'styles', 'pipeline', 'docs', 'components', 'stories', 'types', 'package']
  for (const f of data.files ?? []) if (states.includes(f.kind)) texts.push(f.text)
  const all = `${[...styles].join('\n')}\n${texts.join('\n')}`
  const lengths = new Set(), times = new Set(), numbers = new Set()
  for (const [, n, unit] of all.matchAll(/(-?(?:\d+(?:\.\d+)?|\.\d+))(px|rem|em|%|vh|vw|ms|s)?(?![\w.])/g)) {
    const x = Number(n)
    numbers.add(x)
    if (unit === 'ms' || unit === 's') times.add(unit === 's' ? x * 1000 : x)
    else if (unit) { lengths.add(`${x}${unit}`); if (unit === 'rem') lengths.add(`${x * 16}px`); if (unit === 'px') lengths.add(`${x / 16}rem`) }
  }
  // The token format writes a size as a number and a unit apart.
  for (const [, a, b, c, d] of all.matchAll(/"value"\s*:\s*(-?[\d.]+)\s*,\s*"unit"\s*:\s*"(px|rem|ms|s)"|"unit"\s*:\s*"(px|rem|ms|s)"\s*,\s*"value"\s*:\s*(-?[\d.]+)/g)) {
    const x = Number(a ?? d), unit = b ?? c
    if (unit === 'ms' || unit === 's') times.add(unit === 's' ? x * 1000 : x)
    else { lengths.add(`${x}${unit}`); lengths.add(unit === 'rem' ? `${x * 16}px` : `${x / 16}rem`) }
  }
  return { colours: coloursIn(all), lengths, times, numbers, mixes: mixesIn(all), lower: all.toLowerCase() }
}

/** A mix as compared: no spacing or case, short hex written long, and each var() as the link it is. */
const mixKey = (text) => text.toLowerCase()
  .replace(/var\(\s*--([\w-]+)\s*(,[^()]*)?\)/g, '{$1}')
  .replace(/#([0-9a-f])([0-9a-f])([0-9a-f])(?![0-9a-z])/g, '#$1$1$2$2$3$3')
  .replace(/\s+/g, '')
/** Every whole color-mix() written in the captures. */
function mixesIn(text) {
  const out = new Set()
  for (const m of text.matchAll(/color-mix\(/gi)) {
    let depth = 0
    for (let i = m.index + m[0].length - 1; i < Math.min(text.length, m.index + 600); i++) {
      if (text[i] === '(') depth++
      if (text[i] === ')' && --depth === 0) { out.add(mixKey(text.slice(m.index, i + 1))); break }
    }
  }
  return out
}
/** A token's mix as the source would write it: links by their CSS names. */
const asSource = (v) => (typeof v === 'string' ? v.replace(/^\{(.+)\}$/, (_, id) => `{${styleName(id)}}`) : isMix(v) ? mixText(v, asSource) : written(v))

const isLink = (v) => typeof v === 'string' && /^\{[^{}]+\}$/.test(v)

/** Whether one raw value (in the import's format) is in the captures. Links are checked separately. */
export function found(raw, type, index) {
  if (isLink(raw)) return true
  if (Array.isArray(raw)) return type === 'cubicBezier' ? raw.every((n) => index.numbers.has(n)) : type === 'fontFamily' ? raw.every((f) => index.lower.includes(f.toLowerCase())) : raw.every((x) => found(x, type, index))
  if (raw && typeof raw === 'object') {
    if ('hex' in raw) { const c = rgbParts(raw.hex); return index.colours.has(colourKey(c.rgb, raw.alpha ?? 1)) }
    if ('offsetX' in raw) return found(raw.color, 'color', index) && [raw.offsetX, raw.offsetY, raw.blur, raw.spread].every((x) => found(x, 'dimension', index))
    if ('position' in raw) return found(raw.color, 'color', index)
    // The whole calculation must be written somewhere in the source, not only its colours.
    if (isMix(raw)) return index.mixes.has(mixKey(asSource(raw)))
    if (isTextStyle(raw)) return Object.entries(raw).every(([k, v]) => found(v, PART_TYPES[k].at(-1) === 'number' && typeof v === 'number' ? 'number' : PART_TYPES[k][0], index))
    if ('unit' in raw) return type === 'duration' ? index.times.has(raw.unit === 's' ? raw.value * 1000 : raw.value) : raw.value === 0 || index.lengths.has(`${raw.value}${raw.unit}`)
    return false
  }
  if (typeof raw === 'number') return index.numbers.has(raw)
  return index.lower.includes(String(raw).toLowerCase())
}

const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : null)
const list = (v, max, each) => (Array.isArray(v) ? v.slice(0, max).filter((x) => typeof x === 'string').map((x) => x.slice(0, each)) : [])

/** One token as the AI or its script gave it, as the app's own entry; or why it is refused. */
export function entry(t, source) {
  if (!t || !ID.test(t.id ?? '')) return { error: 'its name has characters that aren’t allowed' }
  if (!TYPES.includes(t.type)) return { error: `the type "${String(t.type).slice(0, 30)}" isn’t supported` }
  if (!ORIGINS.includes(t.origin)) return { error: 'it doesn’t say whether it was stated, observed or inferred' }
  const formula = t.formula && ID.test(t.formula.ref ?? '') && Number.isFinite(t.formula.multiply) ? { ref: t.formula.ref, multiply: t.formula.multiply } : null
  let raw = null
  const themes = {}
  // A stated link with only one of its braces is kept as the source wrote it.
  const half = !formula && t.origin === 'stated' && String(t.value ?? '').trim().match(/^\{([^{}\s]+)$|^([^{}\s]+)\}$/)
  try {
    const onlyThemes = /^sets\.layer_/.test(t.id) && (t.value === null || t.value === undefined || t.value === '') && Object.keys(t.themes ?? {}).length > 0
    if (!formula && !half && !onlyThemes) raw = parseValue(t.type, String(t.value ?? ''), false)
    for (const [name, value] of Object.entries(t.themes ?? {}).slice(0, 12)) if (/^[\w -]{1,40}$/.test(name) && name.toLowerCase() !== 'default') themes[name] = parseValue(t.type, String(value), false)
  } catch (e) { return { error: e.message } }
  return {
    half: half ? { ref: half[1] ?? half[2], written: String(t.value).trim() } : null,
    entry: {
      id: t.id, type: t.type, layer: LAYERS.includes(t.layer) ? t.layer : null, origin: t.origin,
      confidence: t.origin === 'stated' ? null : ['high', 'medium', 'low'].includes(t.confidence) ? t.confidence : 'low',
      evidence: list(t.evidence, 8, 300), provenance: [source], nameSource: t.nameSource === 'source' ? 'source' : 'tool',
      job: text(t.job, 200), raw, formula, proposedFix: null, themes, contexts: null, responsive: null,
    },
  }
}

const SIZE_NAME = /^(breakpoint|screen|viewport|device)?(x{0,3}(small|medium|large)|extralarge|expanded|x{0,2}(xs|sm|md|lg|xl)|mobile|phone|tablet|laptop|desktop|widescreen|wide|narrow|\d{3,4}(px)?)?(breakpoint|screen|viewport|device)?$/
export const isScreenSize = (name) => { const n = String(name).toLowerCase().replace(/[^a-z0-9]/g, ''); return !!n && (SIZE_NAME.test(n) || n.includes('breakpoint')) }

/**
 * Screen sizes are not themes. Unless the source itself declares one as a theme (shown by a quote that is really in
 * its pages), its values become separate tokens under sets.breakpoint_<size>, whatever the AI called them.
 */
export function separateScreenSizes(result, index) {
  const declared = new Set((Array.isArray(result?.sourceThemes) ? result.sourceThemes : [])
    .filter((d) => typeof d?.quote === 'string' && d.quote.length >= 8 && index.lower.includes(d.quote.toLowerCase()) && /theme|mode/i.test(d.quote))
    .map((d) => d.name))
  const extra = []
  const tokens = (Array.isArray(result?.tokens) ? result.tokens : []).map((t) => {
    const names = Object.keys(t?.themes ?? {})
    // "compact" can mean density; beside "medium" or "expanded" it is a window size.
    const windows = names.some((n) => /^(medium|expanded)$/i.test(n))
    const sizes = names.filter((n) => (isScreenSize(n) || (windows && /^compact$/i.test(n))) && !declared.has(n))
    if (!sizes.length) return t
    const themes = { ...t.themes }
    for (const name of sizes) {
      const size = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^breakpoint_/, '')
      const { formula, themes: _, ...rest } = t
      extra.push({ ...rest, id: `sets.breakpoint_${size}.${t.id}`, value: themes[name] })
      delete themes[name]
    }
    return { ...t, themes }
  })
  // A set the AI already gave properly wins over one rebuilt from a theme.
  const have = new Set(tokens.map((t) => t?.id))
  return [...tokens, ...extra.filter((t) => !have.has(t.id))]
}

/**
 * `result` is what the AI or its script returned for one source. Gives the tokens that pass,
 * what was refused and why, and colours in use that no token holds.
 */
export function checkResult(result, data, index = indexOf(data)) {
  const rejected = [], entries = [], ids = new Set(), repairs = []
  const source = data.url
  const declared = Map.groupBy(data.variables ?? [], (v) => v.name.toLowerCase())
  const proposed = separateScreenSizes(result, index).slice(0, 3000)
  const layers = declaredLayers(result, data)
  const names = new Set(proposed.map((t) => t?.id))
  for (const t of proposed) {
    const made = entry(t, source)
    const name = String(t?.id ?? '(no name)').slice(0, 80)
    if (made.error) { rejected.push({ id: name, why: made.error }); continue }
    const e = made.entry
    const layer = e.id.match(/^sets\.layer_([^.]+)\./)?.[1]
    if (layer !== undefined && !layers.has(layer)) { rejected.push({ id: name, why: 'the source’s own words don’t show that this is an optional layer' }); continue }
    if (layer !== undefined) {
      const within = (v) => linkWithinLayer(v, e.id, (id) => names.has(id))
      Object.assign(e, { raw: within(e.raw), themes: within(e.themes) })
    }
    if (ids.has(e.id)) { rejected.push({ id: name, why: 'two tokens had this name' }); continue }
    if (bareNumbers(e, declared)) { rejected.push({ id: name, why: 'the source writes it as a bare list of numbers, which isn’t a value on its own' }); continue }
    const wrong = made.half ?? mended(e, index)
    if (wrong) repairs.push(keepBroken(e, wrong))
    const values = [...(e.formula || e.broken || e.raw === null ? [] : [e.raw]), ...Object.values(e.themes)]
    const missing = values.find((v) => !found(v, e.type, index))
    if (missing !== undefined) { rejected.push({ id: name, why: `its value (${String(t.value ?? '').slice(0, 80)}) is not in the collected pages` }); continue }
    if (e.origin === 'stated' && !e.broken && built(e, declared)) {
      Object.assign(e, { origin: 'inferred', confidence: 'medium', evidence: [...e.evidence, 'The source doesn’t declare this value under this name, so it isn’t marked as stated.'] })
    }
    ids.add(e.id)
    entries.push(e)
  }
  // A link the source itself states may point nowhere: it is kept and shown as broken. A guessed one may not.
  // Removing a token can break others, so repeat until nothing changes.
  let kept = entries
  for (;;) {
    const built = new Map(build(kept).map((t) => [t.id, t]))
    const bad = kept.filter((e) => {
      const t = built.get(e.id)
      if (t.status === 'ok' && Object.values(t.themes).every((x) => x.status === 'ok')) {
        // A calculated value must be one that was seen, unless the source itself states the calculation.
        return e.formula && e.origin !== 'stated' && !found(parseSafe(e.type, t.value), e.type, index)
      }
      return e.origin !== 'stated' || t.status === 'circular'
    })
    if (!bad.length) {
      for (const e of kept) if (!e.broken && built.get(e.id).status === 'broken') { e.broken = true; e.written = e.formula ? `${e.formula.ref} × ${e.formula.multiply}` : typeof e.raw === 'string' ? e.raw : undefined; if (e.written) { e.raw = null; e.formula = null } else delete e.broken }
      break
    }
    for (const e of bad) rejected.push({ id: e.id, why: 'it points to a token that isn’t there, loops, or works out to a value that was never seen' })
    kept = kept.filter((e) => !bad.includes(e))
  }
  return { entries: kept, rejected, missed: missedColours(kept, data), repairs, questions: doubtfulSets(result, kept) }
}

/*
 * What the source declares under a token's name, from its named style values. Tokens with no such declaration (a token
 * file, a documentation table, a name the tool made for a component or screen size) are not judged here.
 */
const styleName = (id) => id.replace(LAYER, '$2').replace(/\./g, '-').toLowerCase()
// A layer token's name is also a normal token's, so its declarations can't be told apart here.
const declarationsOf = (id, declared) => (LAYER.test(id) ? [] : declared.get(styleName(id)) ?? [])
const bareNumbers = (e, declared) => { const d = declarationsOf(e.id, declared); return d.length > 0 && d.every((v) => /^\s*-?[\d.]+(\s*[, ]\s*-?[\d.]+){2,3}\s*$/.test(v.value)) && e.type !== 'cubicBezier' }

/** Whether a "stated" token was really built by the tool: split from a longer value, or not what its declaration says. */
function built(e, declared) {
  const mine = declarationsOf(e.id, declared)
  if (mine.length) return !mine.some((v) => says(v.value, e))
  const parts = e.id.split('.')
  return parts.length > 1 && declarationsOf(parts.slice(0, -1).join('.'), declared).some((v) => /\s/.test(v.value.trim()))
}

/** Whether one declaration's text is this token's value: the same link, or the same value. */
function says(text, e) {
  const css = text.trim().replace(/\s*!(default|important)$/, '')
  const link = css.match(/^var\(\s*--([\w-]+)\s*(,.*)?\)$/)?.[1]
  if (typeof e.raw === 'string' && /^\{[^{}]+\}$/.test(e.raw)) return !!link && styleName(e.raw.slice(1, -1)).endsWith(link.toLowerCase())
  if (e.formula) return true
  const plain = css.replace(/var\(\s*--([\w-]+)\s*\)/g, '{$1}')
  if (e.type === 'color' && typeof e.raw?.hex === 'string') {
    const c = rgbParts(e.raw.hex)
    if (e.raw.alpha === 0 && plain === 'transparent') return true
    return coloursIn(plain).has(colourKey(c.rgb, e.raw.alpha ?? 1))
  }
  try {
    if (e.type === 'typography') return sameFont(parseValue(e.type, plain, false), e.raw)
    return same(parseValue(e.type, plain, false), e.raw)
  } catch { return false }
}
// A CSS font shorthand has no letter spacing, so a style's own may come from elsewhere in the source.
const sameFont = (declared, mine) => TEXT_PARTS.filter((k) => k !== 'letterSpacing').every((k) => linkName(declared[k]) === linkName(mine[k]))
const linkName = (v) => (typeof v === 'string' && /^\{[^{}]+\}$/.test(v) ? styleName(v) : JSON.stringify([v].flat()))
// Sizes written "0" and "0px", and one-name font lists, are the same value.
const same = (a, b) => JSON.stringify([a].flat()) === JSON.stringify([b].flat())

/** Layers the AI names, each shown by the source's own words that it is laid over the themes and isn't one. */
function declaredLayers(result, data) {
  const plain = (text) => text.toLowerCase().replace(/^\s*(\*|\/\/)\s?/gm, '').replace(/\s+/g, ' ')
  const texts = [...(data.files ?? []), ...(data.css ?? []), ...(data.pages ?? [])].map((f) => plain(f.text ?? ''))
  return new Set((Array.isArray(result?.layers) ? result.layers : [])
    .filter((l) => /^[a-z0-9_]{1,30}$/.test(l?.name ?? '') && typeof l.quote === 'string' && l.quote.length >= 12 && /not a theme|layer|opt[- ]in|override/i.test(l.quote)
      && texts.some((t) => t.includes(plain(l.quote))))
    .map((l) => l.name))
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** The AI may have mended a link without saying so: the source then holds it only with a brace missing. */
function mended(e, index) {
  if (e.origin !== 'stated' || typeof e.raw !== 'string') return null
  const ref = e.raw.match(/^\{([^{}]+)\}$/)?.[1]
  if (!ref || index.lower.includes(`{${ref.toLowerCase()}}`)) return null
  return new RegExp(`\\{${escape(ref.toLowerCase())}(?![\\w.}-])`).test(index.lower) ? { ref, written: `{${ref}` } : null
}
function keepBroken(e, { ref, written }) {
  Object.assign(e, { raw: null, formula: null, broken: true, written, proposedFix: { ref, confidence: 'high', evidence: `The source writes this link as ${written}, with a brace missing.` } })
  return { text: `${e.id} has a link written as ${written}, with a closing brace missing, so it points at nothing. To fix it, link it to ${ref}.`, tokens: [e.id] }
}

/** Screen-size sets the AI couldn't name for certain: their tokens are low confidence, and the user is asked. */
function doubtfulSets(result, entries) {
  const out = []
  for (const q of Array.isArray(result?.questions) ? result.questions.slice(0, 12) : []) {
    const set = String(q?.set ?? '').replace(/^(sets\.)?(breakpoint_)?/, '')
    if (!/^[a-z0-9_]{1,30}$/.test(set) || typeof q.text !== 'string' || !q.text.trim() || out.some((x) => x.set === set)) continue
    const members = entries.filter((e) => e.id.startsWith(`sets.breakpoint_${set}.`))
    for (const e of members) e.confidence = 'low'
    if (members.length) out.push({ set, text: q.text.slice(0, 400) })
  }
  return out
}

function parseSafe(type, value) { try { return parseValue(type, value, false) } catch { return value } }

/** Colours used often on the pages that no token holds: a sign something was missed. */
export function missedColours(entries, data) {
  const held = coloursIn(build(entries).flatMap((t) => [t.value, ...Object.values(t.themes).map((x) => x.value)]).join('\n'))
  const count = new Map()
  for (const p of data.pages) {
    for (const e of p.elements[1440] ?? []) {
      for (const [prop, on] of [['color', e.text], ['background-color', true], ['border-top-color', e.s['border-top-style'] !== 'none' && e.s['border-top-width'] !== '0px']]) {
        if (!on) continue
        for (const key of coloursIn(e.s[prop] ?? '')) if (!key.endsWith(',0') && !held.has(key)) count.set(e.s[prop], (count.get(e.s[prop]) ?? 0) + 1)
      }
    }
  }
  return [...count].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([value, n]) => ({ value, count: n }))
}

export const notes = (v) => (Array.isArray(v) ? v.slice(0, 100).map((n) => (typeof n === 'string' ? { text: n.slice(0, 500), tokens: [] } : { text: String(n?.text ?? '').slice(0, 500), tokens: list(n?.tokens, 30, 200) })).filter((n, i, all) => n.text && all.findIndex((m) => m.text === n.text) === i) : [])
