'use client'
// The Type view: each text style shown as it looks. A font that isn't installed on this Mac falls back to the next one.
const WEIGHT = { thin: 100, hairline: 100, 'extra-light': 200, 'ultra-light': 200, light: 300, normal: 400, regular: 400, book: 400, medium: 500, 'semi-bold': 600, 'demi-bold': 600, bold: 700, 'extra-bold': 800, 'ultra-bold': 800, black: 900, heavy: 900, 'extra-black': 950, 'ultra-black': 950 }

export const sampleStyle = (parts) => ({
  fontFamily: parts.fontFamily, fontWeight: WEIGHT[parts.fontWeight] ?? parts.fontWeight, fontSize: parts.fontSize,
  lineHeight: parts.lineHeight, letterSpacing: parts.letterSpacing,
})

export default function TypeList({ tokens, selected, onSelect, labels }) {
  if (!tokens.length) return <p className="empty">No text styles match. Clear the search or change the filter.</p>
  return (
    <ul className="type-list">
      {tokens.map((t) => {
        const bad = t.status !== 'ok'
        return (
          <li key={t.id}>
            <button type="button" className="type-row" data-id={t.id} aria-current={t.id === selected} onClick={() => onSelect(t.id)}>
              <span className="type-name"><code>{t.id}</code>
                {bad && <span className="badge danger">{t.status === 'theme-only' ? 'only in a theme' : t.status}</span>}
                {labels && t.origin && <span className="badge origin">{t.origin}</span>}
                {t.confidence === 'low' && <span className="badge warn">low</span>}
              </span>
              {!bad && t.parts && <span className="type-sample" style={sampleStyle(t.parts)}>The quick brown fox jumps over the lazy dog</span>}
              <span className="type-value">{bad ? t.written : t.value}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
