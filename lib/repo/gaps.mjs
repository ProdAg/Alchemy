// Keeps the gaps Claude wrote when it listed the components true as the system changes: each is checked again against the files
// and tokens as they are now, and dropped once it no longer holds. (Gaps the app works out itself are rebuilt on every read.)
import { readText } from './read.mjs'

const LITERAL = [/#[0-9a-f]{3,8}\b/i, /rgba?\([^)]*\)/i, /hsla?\([^)]*\)/i, /-?\d*\.?\d+(?:px|rem|em|vh|vw|ms|s|%)(?![\w-])/i]
const flat = (t) => t.toLowerCase().replace(/\s+/g, ' ')
const escape = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The part of a gap's wording that can be looked for in code (a colour, a size, a time), or null. */
export const literalIn = (text) => { for (const re of LITERAL) { const m = String(text).match(re); if (m) return m[0] } return null }

/**
 * `gaps` as saved ({ text, tokens }); `components` as read now (name, files); `ids` the token ids now; `dir` the working copy.
 * Returns the gaps that still hold, unchanged.
 */
export function liveGaps(gaps, { dir, components, ids, resolved = new Set() }) {
  const text = new Map()
  const filesOf = (name) => (components.find((c) => c.name === name)?.files ?? [])
  const has = (name, literal) => filesOf(name).some((f) => {
    if (!text.has(f)) text.set(f, flat(readText(dir, f) ?? ''))
    // The whole value, never part of another ("2px" is not in "12px").
    return new RegExp(`(?<![\\w.])${escape(flat(literal))}(?![\\w-])`).test(text.get(f))
  })
  return gaps.filter((g) => {
    if (resolved.has(g.text)) return false // the user applied the fix chat suggested for it
    const unknown = g.text.match(/^(.+?) uses (\S+), which is not a token in this system/)
    if (unknown) return !ids.has(unknown[2]) // the token has since been made
    const hard = g.text.match(/^(.+?) writes (.+) straight into its styles instead of using a token/)
    if (hard) {
      const lit = literalIn(hard[2])
      return !lit || !components.some((c) => c.name === hard[1]) || has(hard[1], lit) // the value has since been replaced
    }
    return true
  })
}
