// Which tokens suit which field. A field names what it holds (`hint`); the link menu shows the tokens made for it first,
// then those about the same area, then the rest. Matching is by the token's type and its name, which is all a CSS variable has.

const FONT = /font|text|type|heading|title|body|label/
const RULES = {
  'font-family': { first: { types: ['fontFamily'], name: /family|typeface|font-stack|\bstack\b/ }, then: { name: FONT, types: ['fontWeight', 'typography'] } },
  'font-size': { first: { name: /font-size|text-size|\bsize-(h\d|body|title|text|display)|fs-/ }, then: { name: FONT } },
  'font-weight': { first: { types: ['fontWeight'], name: /weight/ }, then: { name: FONT } },
  'line-height': { first: { name: /line-height|leading/ }, then: { name: FONT } },
  'letter-spacing': { first: { name: /letter-spacing|tracking/ }, then: { name: FONT } },
  'text-color': { first: { types: ['color'], name: /text|font|content|foreground|\bfg\b|on-|primary-text/ , both: true }, then: { types: ['color'] } },
  fill: { first: { types: ['color'], name: /bg|background|surface|fill|layer|brand|primary/, both: true }, then: { types: ['color'] } },
  stroke: { first: { types: ['color'], name: /border|stroke|outline|divider|line/, both: true }, then: { types: ['color'] } },
  space: { first: { name: /space|spacing|gap|padding|margin|gutter|inset/ }, then: { types: ['dimension'], name: /size|unit/ } },
  radius: { first: { name: /radius|rounded|corner/ }, then: { types: ['dimension'] } },
  size: { first: { name: /size|width|height|dimension|\bw-|\bh-/ }, then: { types: ['dimension'] } },
  'border-width': { first: { name: /border-width|stroke-width|border-size|outline-width|\bborder\b/ }, then: { types: ['dimension'] } },
  opacity: { first: { name: /opacity|alpha/ }, then: { types: ['number'] } },
  shadow: { first: { types: ['shadow'], name: /shadow|elevation/ }, then: { name: /elevation|depth/ } },
}
/** The hint for each style property the builder edits. */
export const HINT_OF = { gap: 'space', padding: 'space', margin: 'space', borderRadius: 'radius', fontFamily: 'font-family', fontSize: 'font-size', fontWeight: 'font-weight', lineHeight: 'line-height', letterSpacing: 'letter-spacing', color: 'text-color', background: 'fill', borderColor: 'stroke', borderWidth: 'border-width', opacity: 'opacity', boxShadow: 'shadow', width: 'size', height: 'size', minWidth: 'size', maxWidth: 'size' }

const hits = (t, rule) => {
  if (!rule) return false
  const byType = !!rule.types?.includes(t.type), byName = !!rule.name?.test(String(t.id).toLowerCase())
  return rule.both ? (byType && byName) || (byName && !rule.types) : byType || byName
}
/** 0: made for this field, 1: about the same area, 2: anything else. */
export function tierOf(token, hint) {
  const r = RULES[hint]; if (!r) return 2
  if (hits(token, r.first)) return 0
  if (hits(token, r.then)) return 1
  return 2
}
/** Choices ({ token, why }) split into tiers in order, empty ones dropped; with no hint, one tier. Choices that can't be used stay in their tier. */
export function tiered(choices, hint) {
  if (!RULES[hint]) return [choices]
  const out = [[], [], []]
  for (const c of choices) out[tierOf(c.token, hint)].push(c)
  return out.filter((t) => t.length)
}

/** The hint for a CSS property written as in a stylesheet (`padding-top`, `font-size`, `border-top-left-radius`). */
export function hintOfProp(prop) {
  const p = String(prop ?? '').toLowerCase()
  if (/radius/.test(p)) return 'radius'
  if (/^(padding|margin|gap|row-gap|column-gap|inset|top|left|right|bottom)/.test(p)) return 'space'
  if (/border.*width|outline-width/.test(p)) return 'border-width'
  if (/border.*color|outline-color/.test(p)) return 'stroke'
  if (/^(background|fill)/.test(p)) return 'fill'
  if (p === 'color') return 'text-color'
  if (/^(min-|max-)?(width|height)$/.test(p)) return 'size'
  return { 'font-family': 'font-family', 'font-size': 'font-size', 'font-weight': 'font-weight', 'line-height': 'line-height', 'letter-spacing': 'letter-spacing', opacity: 'opacity', 'box-shadow': 'shadow' }[p]
}
