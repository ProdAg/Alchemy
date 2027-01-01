'use client'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { Swatch } from './Tokens'
import { fullPath, linkChoices } from '../lib/view.mjs'
import { tiered } from '../lib/token-hints.mjs'

/** The menu behind a field's link button: search on top, every token below. `anchor` is the button's rectangle. */
export default function LinkPicker({ token, tokens, byId, theme, anchor, title, hint, onCreate, onReset, onPick, onClose }) {
  const menu = useRef(null)
  const [query, setQuery] = useState('')
  const choices = useMemo(() => linkChoices(token, tokens, theme, byId, query), [token, tokens, theme, byId, query])
  const usable = tiered(choices, hint).flat().filter((c) => !c.why)

  useLayoutEffect(() => {
    const el = menu.current
    el.showPopover()
    // Below the button, or above it when there isn't room; never off the screen.
    const width = el.offsetWidth, height = el.offsetHeight
    const below = anchor.bottom + 4
    el.style.left = `${Math.max(8, Math.min(anchor.right - width, window.innerWidth - width - 8))}px`
    el.style.top = `${below + height <= window.innerHeight - 8 ? below : Math.max(8, anchor.top - height - 4)}px`
    el.querySelector('input').focus()
  }, [anchor])

  useEffect(() => {
    // The menu is pinned to where the button was, so close it if anything behind it moves.
    const moved = (e) => { if (!menu.current?.contains(e.target)) onClose() }
    window.addEventListener('scroll', moved, true)
    window.addEventListener('resize', onClose)
    return () => { window.removeEventListener('scroll', moved, true); window.removeEventListener('resize', onClose) }
  }, [onClose])

  const keys = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); return }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (step) {
      e.preventDefault()
      const items = [menu.current.querySelector('input'), ...menu.current.querySelectorAll('.choice:not(:disabled)')]
      items[Math.max(0, Math.min(items.length - 1, items.indexOf(document.activeElement) + step))]?.focus()
    }
    if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); if (usable[0]) onPick(usable[0].token.id) }
  }

  return (
    <div ref={menu} className="picker" popover="auto" role="dialog" aria-label={title ?? `Link ${token.id} to a token`} onKeyDown={keys}
      onToggle={(e) => { if (e.newState === 'closed') onClose() }}>
      <label className="field"><Search size={14} /><span className="sr">Search tokens to link</span>
        <input type="search" placeholder="Search tokens" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
      {onReset && <button type="button" className="choice picker-new" onClick={onReset}>Same as default</button>}
      {onCreate && <button type="button" className="choice picker-new" onClick={onCreate}>New token…</button>}
      <p className="picker-count" role="status">{choices.length ? `${usable.length} of ${choices.length} can be linked` : 'No tokens match'}</p>
      <ul>
        {tiered(choices, hint).map((tier, i) => [i > 0 && <li key={`sep${i}`} className="picker-divider" role="separator" />, ...tier.map(({ token: t, why }) => (
          <li key={t.id}>
            <button type="button" className="choice" disabled={!!why} onClick={() => onPick(t.id)} data-choice={t.id}>
              <Swatch value={t.swatch} />
              <span className="choice-name" title={fullPath(t)}>{fullPath(t)}</span>
              <span className="choice-value">{why ?? t.value}</span>
            </button>
          </li>
        ))])}
      </ul>
    </div>
  )
}
