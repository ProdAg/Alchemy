'use client'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { Check } from 'lucide-react'

/** The right-click menu on a token. `at` is where it opened; Escape or a click elsewhere closes it. */
export default function TokenMenu({ token, group, locked, sections, at, onOpen, onMove, onGroup, onAdd, onDelete, onDeleteGroup, onClose }) {
  const menu = useRef(null)
  useLayoutEffect(() => {
    const el = menu.current
    el.showPopover()
    const { offsetWidth: w, offsetHeight: h } = el
    el.style.left = `${Math.max(8, Math.min(at.x, window.innerWidth - w - 8))}px`
    el.style.top = `${Math.max(8, Math.min(at.y, window.innerHeight - h - 8))}px`
    el.querySelector('button:not(:disabled)')?.focus({ preventScroll: true })
  }, [at])
  useEffect(() => {
    // Closed by hand rather than by the browser's own light dismiss, which would close it on the click that follows the right-click.
    const opened = performance.now()
    // Scrolling right after it opens is the page settling, not the user moving away.
    const away = (e) => { if (!menu.current?.contains(e.target) && (e.type !== 'scroll' || performance.now() - opened > 500)) onClose() }
    const key = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('scroll', away, true)
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('keydown', key)
    window.addEventListener('resize', onClose)
    return () => { window.removeEventListener('scroll', away, true); window.removeEventListener('pointerdown', away, true); window.removeEventListener('keydown', key); window.removeEventListener('resize', onClose) }
  }, [onClose])
  const step = (e) => {
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return
    e.preventDefault()
    const items = [...menu.current.querySelectorAll('button:not(:disabled)')]
    const next = items.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1)
    items[(next + items.length) % items.length]?.focus()
  }
  if (group) {
    return (
      <div ref={menu} className="menu token-menu" popover="manual" role="menu" aria-label={`Actions for group ${group}`} onKeyDown={step}>
        <p className="menu-title"><code>{group}</code></p>
        <button type="button" role="menuitem" className="row" onClick={() => { onClose(); onOpen(group) }}>Open details</button>
        {!locked && <button type="button" role="menuitem" className="row" onClick={() => { onClose(); onAdd(group) }}>Add token…</button>}
        {!locked && <><hr className="menu-divider" /><button type="button" role="menuitem" className="row danger-row" onClick={() => { onClose(); onDeleteGroup(group) }}>Delete group…</button></>}
      </div>
    )
  }
  return (
    <div ref={menu} className="menu token-menu" popover="manual" role="menu" aria-label={`Actions for ${token.id}`} onKeyDown={step}>
      <p className="menu-title"><code>{token.id}</code></p>
      <button type="button" role="menuitem" className="row" onClick={() => { onClose(); onOpen(token.id) }}>Open details</button>
      {onGroup && <button type="button" role="menuitem" className="row" onClick={() => { onClose(); onGroup(token) }}>Move to group…</button>}
      <p className="menu-label">Move to section</p>
      {sections.map((name) => (
        <button key={name} type="button" role="menuitem" className="row" disabled={name === token.heading} onClick={() => { onClose(); onMove(name) }}>
          <span>{name}</span>{name === token.heading && <Check size={14} aria-label="Current section" />}
        </button>
      ))}
      {onDelete && <><hr className="menu-divider" /><button type="button" role="menuitem" className="row danger-row" onClick={() => { onClose(); onDelete(token) }}>Delete token…</button></>}
    </div>
  )
}
