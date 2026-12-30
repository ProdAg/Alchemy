'use client'
import { isSafeColour } from '../lib/model.mjs'
import { sampleStyle } from './TypeList'

const COLOUR = /#[0-9a-f]{3,8}\b|(?:rgba?|hsla?)\(\s*[\d.%]+(?:\s*[,/]?\s*[\d.%]+){2,3}\s*\)/gi
const SAFE = /^[\w\s.,%#()/'"-]+$/

/** `weight size/line-height family | letter-spacing`, as far as it reads. Parts that are still links are left out. */
export function partsOf(text) {
  const m = String(text ?? '').match(/^(\S+)\s+([^\s/{]+)\/([^\s{]+)\s+(.+?)(?:\s*\|\s*(\S+))?$/)
  if (!m || /url\(/i.test(text)) return null
  const clean = (v) => (v && !/[{}]|var\(/.test(v) ? v : undefined)
  return { fontWeight: clean(m[1]), fontSize: clean(m[2]), lineHeight: clean(m[3]), fontFamily: clean(m[4]), letterSpacing: clean(m[5]) }
}

export const Swatch = ({ value }) => (value && isSafeColour(value) ? <span className="swatch" style={{ '--c': value }} aria-hidden="true" /> : null)

/** What a token looks like: a colour as a swatch, a text style as text, a shadow as a shadow. Nothing for the rest. */
export function Look({ type, value, swatch, parts }) {
  if (swatch || (type === 'color' && isSafeColour(String(value ?? '')))) return <Swatch value={swatch || value} />
  if (type === 'typography') {
    const p = parts ?? partsOf(value)
    return p ? <span className="look-type" style={sampleStyle(p)} aria-hidden="true">Aa</span> : null
  }
  if (type === 'shadow' && SAFE.test(String(value ?? '')) && !/var\(|url\(/i.test(value)) return <span className="look-shadow" style={{ boxShadow: value }} aria-hidden="true" />
  if (type === 'fontFamily' && SAFE.test(String(value ?? '')) && !/var\(/.test(value)) return <span className="look-type" style={{ fontFamily: value }} aria-hidden="true">Aa</span>
  if (type === 'fontWeight' && /^\d{3}$/.test(String(value ?? ''))) return <span className="look-type" style={{ fontWeight: Number(value) }} aria-hidden="true">Aa</span>
  return null
}

/** A note's text with a swatch beside each plain colour in it. */
export function WithColours({ text }) {
  const out = []
  let at = 0
  for (const m of String(text).matchAll(COLOUR)) {
    out.push(text.slice(at, m.index))
    out.push(<span key={m.index}><Swatch value={m[0]} />{m[0]}</span>)
    at = m.index + m[0].length
  }
  out.push(text.slice(at))
  return <>{out}</>
}
