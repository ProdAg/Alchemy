// Reading and writing the values of CSS properties that are written as shorthands (Change 24). Pure, used by the screen and the app.

/** Split a CSS value at spaces that are not inside brackets. */
export function splitValue(v) {
  const out = []; let depth = 0, cur = ''
  for (const ch of String(v).trim()) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (/\s/.test(ch) && depth === 0) { if (cur) out.push(cur); cur = '' } else cur += ch
  }
  if (cur) out.push(cur)
  return out
}

/** `padding`-style values (1 to 4 parts) as [top, right, bottom, left]; null when it isn't one. */
export function toSides(v) {
  const p = splitValue(v)
  if (p.length < 1 || p.length > 4) return null
  const [t, r = t, b = t, l = r] = p
  return [t, r, b, l]
}

/** The shortest value for [top, right, bottom, left]: one part when all match, as Figma shows it. */
export function fromSides([t, r, b, l]) {
  if (t === r && r === b && b === l) return t
  if (t === b && r === l) return `${t} ${r}`
  if (r === l) return `${t} ${r} ${b}`
  return `${t} ${r} ${b} ${l}`
}

const STYLES = ['none', 'hidden', 'dotted', 'dashed', 'solid', 'double', 'groove', 'ridge', 'inset', 'outset']
const LENGTH = /^(thin|medium|thick|[\d.]+[a-z%]*)$/i

/** A `border` value as { width, style, color }; parts that aren't there are ''. */
export function parseBorder(v) {
  const parts = splitValue(v)
  const out = { width: '', style: '', color: '' }
  const rest = []
  for (const p of parts) {
    const name = (p.match(/^var\(\s*--([\w-]+)/) ?? [])[1] ?? '' // a token says what it is by its name: border-width, border-style, ui-border-color
    if (STYLES.includes(p.toLowerCase())) out.style = p
    else if (name && /width|size/i.test(name) && !out.width) out.width = p
    else if (name && /style/i.test(name) && !out.style) out.style = p
    else if (name && /colou?r/i.test(name) && !out.color) out.color = p
    else if (LENGTH.test(p) && !out.width) out.width = p
    else rest.push(p)
  }
  // A token could be the width or the colour: with no plain width, the first of two is the width.
  if (!out.width && !out.color && rest.length === 2) out.width = rest.shift()
  out.color = [out.color, ...rest].filter(Boolean).join(' ')
  return out
}

export const writeBorder = ({ width, style, color }) => [width, style, color].filter(Boolean).join(' ')

/** What a property's fields look like, from its name: 'sides' (four sides), 'border', or 'one'. */
export const kindOf = (prop) => (/^(padding|margin|border-radius)$/.test(prop) ? 'sides' : prop === 'border' ? 'border' : prop === 'transition' ? 'transition' : 'one')

/** The token type a property can use, for the token menu. */
export const typeOf = (prop) => (prop === 'transition' ? 'other' : /color$|^background$|^color$/.test(prop) ? 'color' : prop === 'font-weight' ? 'fontWeight' : prop === 'box-shadow' ? 'shadow' : 'dimension')

/** The property each inspector row adds, when nothing sets it yet. */
/** The properties the editor writes (the server checks the same list). */
export const EDITABLE = /^(outline(-offset)?|transform|pointer-events|box-sizing|order|backdrop-filter|filter|grid-template-columns|background-image|user-select|position|top|right|bottom|left|z-index|cursor|fill|stroke|white-space|text-overflow|font-family|text-transform|text-decoration|width|height|background(-color)?|border(-(width|style|color|radius))?|(padding|margin)(-(top|right|bottom|left))?|gap|(min|max)-(width|height)|opacity|display|flex(-(direction|wrap|grow|shrink|basis))?|align-(items|self|content)|justify-(content|items|self)|overflow(-[xy])?|text-align|font|font-style|box-shadow|transition|color|font-size|font-weight|line-height|letter-spacing)$/
export const ADDS = { Font: 'font-family', Case: 'text-transform', Decoration: 'text-decoration', Background: 'background-color', Border: 'border', Transition: 'transition', 'Corner radius': 'border-radius', Padding: 'padding', Margin: 'margin', Gap: 'gap', Shadow: 'box-shadow', Colour: 'color', Size: 'font-size', Weight: 'font-weight', 'Line height': 'line-height', 'Letter spacing': 'letter-spacing' }

const TIME = /^-?(\d*\.)?\d+m?s$/i
const EASE = /^(ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end|(cubic-bezier|steps|linear)\(.*\))$/i

/** Split at commas that are not inside brackets. */
const splitList = (v) => {
  const out = []; let depth = 0, cur = ''
  for (const ch of String(v)) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = '' } else cur += ch
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

/**
 * A `transition` value as a list of { property, duration, easing, delay, raw }. A token that could be the duration, the easing or the
 * delay is taken in that order, after any plain time or easing keyword has claimed its place. `raw` is the entry as written.
 */
export function parseTransitions(v) {
  if (/^\s*(none)?\s*$/i.test(v)) return []
  return splitList(v).map((raw) => {
    const e = { property: '', duration: '', easing: '', delay: '', raw }
    const rest = []
    for (const p of splitValue(raw)) {
      if (TIME.test(p)) { if (!e.duration) e.duration = p; else e.delay = p } else if (EASE.test(p)) e.easing = p
      else if (/^var\(/.test(p)) rest.push(p)
      else if (!e.property) e.property = p
      else rest.push(p)
    }
    for (const p of rest) { if (!e.duration) e.duration = p; else if (!e.easing) e.easing = p; else if (!e.delay) e.delay = p }
    return e
  })
}

/** The value for the list: an entry the user didn't change keeps its own text. */
export const writeTransitions = (entries) => entries.length
  ? entries.map((e) => (e.raw && !e.edited ? e.raw : [e.property || 'all', e.duration, e.easing, e.delay].filter(Boolean).join(' '))).join(', ')
  : 'none'
