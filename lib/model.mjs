// Turns each import's token file into one shape and resolves references. Used by the data build and the tests.
import { evalExpr, parseTree, formulaRefs, formulaText } from './expr.mjs'

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

/** Flatten a DTCG-style tree into [id, token] pairs. */
export function walk(node, path = [], out = []) {
  if (!isObj(node)) return out
  if ('$value' in node) out.push([path.join('.'), node])
  else for (const [k, v] of Object.entries(node)) if (!k.startsWith('$')) walk(v, [...path, k], out)
  return out
}

const BRACE = /^\{([^{}"]+)\}$/
/*
 * An optional layer: values laid over the themes, which the source says aren't a theme. Its tokens are
 * sets.layer_<name>.<token>. As in CSS, while the layer is on, any link to a name the layer declares gets the layer's
 * value, and a theme it declares nothing for keeps the normal one.
 */
export const LAYER = /^(sets\.layer_[A-Za-z0-9_-]+\.)(.+)$/
/** Point links at the layer's own value wherever it has one. A token's link to its own name keeps meaning the normal one. */
export function linkWithinLayer(value, id, has) {
  const prefix = id.match(LAYER)[1]
  const walkValue = (v) => {
    if (typeof v === 'string') return v.replace(/\{([^{}"]+)\}/g, (whole, ref) => (!ref.startsWith(prefix) && prefix + ref !== id && has(prefix + ref) ? `{${prefix}${ref}}` : whole))
    if (Array.isArray(v)) return v.map(walkValue)
    return isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walkValue(x)])) : v
  }
  return walkValue(value)
}
const VAR = /var\(\s*--([\w-]+)\s*(?:,\s*((?:[^()]|\([^()]*\))*))?\)/g

/** Every token id a raw value points to. */
export function refsOf(raw, out = new Set()) {
  if (typeof raw === 'string') {
    const b = raw.match(BRACE)
    if (b) out.add(b[1])
    for (const m of raw.matchAll(VAR)) out.add(m[1])
  } else if (Array.isArray(raw)) raw.forEach((v) => refsOf(v, out))
  else if (isObj(raw)) Object.values(raw).forEach((v) => refsOf(v, out))
  return [...out]
}

const num = (d) => `${d.value}${d.unit ?? ''}`

/** A calculated colour, `color-mix()`: kept as written, with its links. The app never works out the result. */
export const isMix = (v) => isObj(v) && 'mix' in v
export const mixText = (v, part) => `color-mix(${v.mix.space}, ${v.mix.parts.map((p) => part(p.color) + (p.share ? ` ${p.share}` : '')).join(', ')})`
const colourAsWritten = (v) => (typeof v === 'string' ? v : isMix(v) ? mixText(v, colourAsWritten) : colour(v))

/** A text style: one token holding a font's family, weight, size, line height and perhaps letter spacing. */
export const isTextStyle = (v) => isObj(v) && 'fontSize' in v
export const TEXT_PARTS = ['fontFamily', 'fontWeight', 'fontSize', 'lineHeight', 'letterSpacing']
/** "weight size/line-height family", as CSS writes it, with letter spacing after a bar. `part` writes one value. */
export function textStyleText(v, part) {
  const one = (key) => part(v[key], key)
  const family = Array.isArray(v.fontFamily) ? v.fontFamily.map((f) => part(f, 'fontFamily')).join(', ') : one('fontFamily')
  return `${one('fontWeight')} ${one('fontSize')}/${one('lineHeight')} ${family}${v.letterSpacing === undefined ? '' : ` | ${one('letterSpacing')}`}`
}
/** One part of a value as written, links kept. */
const plain = (v) => (isObj(v) && 'unit' in v ? num(v) : String(v))

function colour(c) {
  if (!c.alpha && c.alpha !== 0) return c.hex
  if (c.alpha === 1) return c.hex
  const n = parseInt(c.hex.slice(1), 16)
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${c.alpha})`
}

/**
 * Resolve a raw value to display text. `lookup(id)` returns the raw value of another token (or undefined).
 * Returns { text, status }: status is 'ok' | 'broken' | 'circular'. Never guesses a value.
 */
export function resolve(raw, lookup, seen = []) {
  let status = 'ok'
  const worst = (s) => { if (s === 'circular' || (s === 'broken' && status === 'ok')) status = s }
  const follow = (id) => {
    if (seen.includes(id)) { worst('circular'); return null }
    const next = lookup(id)
    if (next === undefined || next === null) { worst('broken'); return null }
    const r = resolve(next, lookup, [...seen, id])
    worst(r.status)
    return r.status === 'ok' ? r.text : null
  }
  const go = (v) => {
    if (v === null || v === undefined) { worst('broken'); return '' }
    if (typeof v === 'number') return String(v)
    if (typeof v === 'string') {
      const b = v.match(BRACE)
      if (b) return follow(b[1]) ?? v
      return v.replace(VAR, (whole, id, fallback) => {
        if (lookup(id) == null && fallback !== undefined) return go(fallback.trim())
        return follow(id) ?? whole
      })
    }
    if (Array.isArray(v)) return v.every((x) => typeof x === 'number') ? `cubic-bezier(${v.join(', ')})` : v.map(go).join(', ')
    if ('hex' in v) return colour(v)
    if (isTextStyle(v)) return textStyleText(v, go)
    if (isMix(v)) return mixText(v, go)
    if ('unit' in v && 'value' in v) return num(v)
    if ('offsetX' in v) return [v.offsetX, v.offsetY, v.blur, v.spread, v.color].map(go).concat(v.inset ? ['inset'] : []).join(' ')
    return Object.entries(v).map(([k, x]) => `${k}: ${go(x)}`).join('; ')
  }
  const text = go(raw)
  return { text: status === 'ok' ? text : '', status }
}

/** How the value is written in the source, for display next to the resolved value. */
export function written(raw) {
  if (raw === null || raw === undefined) return ''
  if (typeof raw !== 'object') return String(raw)
  if (!Array.isArray(raw) && 'hex' in raw) return colour(raw)
  if (!Array.isArray(raw) && 'unit' in raw && 'value' in raw) return num(raw)
  if (isTextStyle(raw)) return textStyleText(raw, plain)
  if (isMix(raw)) return mixText(raw, colourAsWritten)
  return JSON.stringify(raw)
}

const SAFE_COLOUR = /^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([\d\s.,%/]+\)|transparent|white|black)$/i
const MIX = /^color-mix\(in (srgb|srgb-linear|display-p3|lab|oklab|xyz|xyz-d50|xyz-d65|hsl|hwb|lch|oklch)( (shorter|longer|increasing|decreasing) hue)?, (.+)\)$/
/** Whether text is a colour and nothing else: only such text goes into a style, where the browser draws it. */
export function isSafeColour(text, depth = 0) {
  if (SAFE_COLOUR.test(text)) return true
  const body = depth < 4 ? String(text).match(MIX)?.[4] : null
  if (!body) return false
  const parts = []
  let level = 0, part = ''
  for (const ch of body) {
    if (ch === '(') level++
    if (ch === ')') level--
    if (ch === ',' && level === 0) { parts.push(part); part = '' } else part += ch
  }
  parts.push(part)
  return parts.length === 2 && parts.every((p) => isSafeColour(p.trim().replace(/ \d+(\.\d+)?%$/, ''), depth + 1))
}
export const swatch = (type, text) => (type === 'color' && isSafeColour(text) ? text : null)

/**
 * entries: [{ id, type, raw, themes?: {name: raw}, ...meta }]
 * Adds value, status, refs, usedBy and per-theme values.
 */
/** Raised when how a token's status is worked out changes, so a system read before the change is read again. */
export const MODEL_VERSION = 3

/** A resolved calc() of plain numbers shown as its result: calc(8px / 2) reads 4px. Anything it can't work out stays as written. */
function worked(text) {
  if (typeof text !== 'string' || !/^calc\(/i.test(text)) return text
  try {
    const r = evalExpr(parseTree(text), () => undefined)
    return r.error ? text : `${r.n}${r.unit}`
  } catch { return text }
}

export function build(entries) {
  const byId = new Map(entries.map((e) => [e.id, e]))
  if (byId.size !== entries.length) throw new Error('duplicate token id')
  /** The normal token a layer token lies over, if there is one. */
  const under = (id) => { const m = id.match(LAYER); return m ? byId.get(m[2]) : undefined }
  const rawOf = (t, theme, working) => {
    if (theme && t.themes && theme in t.themes) return t.themes[theme]
    // Where the layer declares nothing, the normal value applies.
    const normal = under(t.id)
    if (normal && (theme || (t.raw === null && !t.broken && !t.formula))) return rawOf(normal, theme, working)
    if (!t.formula) return t.raw
    // A formula is worked out from the token it is based on, so it follows edits to that token.
    if (working.has(t.id)) return `{${t.id}}` // refers back to itself: resolves as a loop
    if (t.formula.expr) {
      // A calculation: each link is worked out first, then the sum.
      const seen = {}
      for (const id of formulaRefs(t.formula)) {
        if (!byId.has(id)) return null
        const r = resolve(`{${id}}`, (x) => { const y = byId.get(x); return y ? rawOf(y, theme, new Set([...working, t.id])) : undefined }, [t.id])
        if (r.status === 'circular') return `{${t.id}}`
        const m = r.status === 'ok' && r.text.match(/^(-?[\d.]+)([a-z%]*)$/i)
        if (!m) return null
        seen[id] = { n: Number(m[1]), unit: m[2].toLowerCase() }
      }
      const done = evalExpr(parseTree(t.formula.expr), (id) => seen[id])
      return done.error ? null : { value: done.n, unit: done.unit }
    }
    const base = byId.get(t.formula.ref)
    if (!base) return null
    const r = resolve(`{${base.id}}`, (id) => {
      const x = byId.get(id)
      return x ? rawOf(x, theme, new Set([...working, t.id])) : undefined
    }, [t.id])
    const m = r.status === 'ok' && r.text.match(/^(-?[\d.]+)([a-z%]*)$/i)
    if (r.status === 'circular') return `{${t.id}}`
    return m ? { value: Math.round(Number(m[1]) * t.formula.multiply * 10000) / 10000, unit: m[2] } : null
  }
  // `layer` is a layer's prefix while resolving inside it: its values then win, even for links made outside it.
  const lookupFor = (theme, layer) => (id) => {
    const t = (layer && byId.get(layer + id)) || byId.get(id)
    return t ? rawOf(t, theme, new Set()) : undefined
  }
  const themeNames = [...new Set(entries.flatMap((e) => Object.keys(e.themes ?? {})))]
  const partsOf = (raw, theme, id) => Object.fromEntries(TEXT_PARTS.filter((k) => raw[k] !== undefined).map((k) => [k, resolve(raw[k], lookupFor(theme, id.match(LAYER)?.[1]), [id]).text]))
  const tokens = entries.map((e) => {
    const own = rawOf(e, null, new Set())
    const layer = e.id.match(LAYER)?.[1]
    const r = resolve(own, lookupFor(null, layer), [e.id])
    const themes = Object.fromEntries(
      Object.entries(e.themes ?? {}).map(([name, raw]) => {
        const t = resolve(raw, lookupFor(name, layer), [e.id])
        return [name, { written: written(raw), value: t.text, status: t.status, swatch: swatch(e.type, t.text), refs: refsOf(raw) }]
      }),
    )
    const { raw, ...meta } = e
    let status = raw === null && Object.keys(themes).length && !e.broken && !e.formula ? 'theme-only' : r.status
    const shownAs = e.formula ? formulaText(e.formula) : e.written ?? written(raw)
    const refs = e.formula ? formulaRefs(e.formula) : refsOf(raw)
    const follows = {}
    // A name only the layer has gets no value in a theme the layer says nothing about for it.
    if (e.id.match(LAYER) && !under(e.id) && e.raw !== null) {
      for (const name of themeNames) if (e.themes?.[name] === undefined) follows[name] = { value: '', status: 'theme-only', swatch: null, unset: true }
    }
    // Values made of links, and layer values, can differ in a theme they say nothing about.
    if (((isTextStyle(raw) || isMix(raw)) && refs.length) || under(e.id)) {
      for (const name of themeNames) {
        if (e.themes?.[name] !== undefined || follows[name]) continue
        const theirs = rawOf(e, name, new Set())
        const t = resolve(theirs, lookupFor(name, layer), [e.id])
        if (t.text !== r.text || t.status !== r.status) follows[name] = { value: t.text, status: t.status, swatch: swatch(e.type, t.text), ...(isTextStyle(theirs) ? { parts: partsOf(theirs, name, e.id) } : {}) }
      }
    }
    // A link to a token that only has values inside themes has no default value, but it is not broken: in each theme it resolves.
    // It is then theme-only itself, and shows each theme's value.
    if (r.status === 'broken' && refs.length && !e.broken && !e.formula && !under(e.id) && themeNames.length) {
      const per = themeNames.map((name) => [name, e.themes?.[name] !== undefined ? null : resolve(rawOf(e, name, new Set()), lookupFor(name, layer), [e.id])])
      const mine = per.filter(([, t]) => t)
      if (mine.length && mine.every(([, t]) => t.status === 'ok') && Object.keys(e.themes ?? {}).every((n) => themes[n].status === 'ok')) {
        for (const [name, t] of mine) follows[name] = { value: t.text, status: 'ok', swatch: swatch(e.type, t.text) }
        status = 'theme-only'
      }
    }
    return { ...meta, written: shownAs, value: worked(r.text), status, swatch: swatch(e.type, r.text), refs, themes, usedBy: [], ...(isTextStyle(own) ? { parts: partsOf(own, null, e.id) } : {}), ...(Object.keys(follows).length ? { follows } : {}) }
  })
  const out = new Map(tokens.map((t) => [t.id, t]))
  for (const t of tokens) for (const ref of t.refs) out.get(ref)?.usedBy.push(t.id)
  return tokens
}
