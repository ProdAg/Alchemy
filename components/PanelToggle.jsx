'use client'
import { PanelBottom, PanelLeft, PanelRight, PanelTop } from 'lucide-react'

/** `where` is the header (wide screens) or the panel's own header (narrow screens, where the panels stack).
 * Show or hide one of the two panels. Side by side the left one is the chat; stacked, the right one is on top. */
export default function PanelToggle({ side, open, onClick, where = 'bar' }) {
  const name = side === 'left' ? 'left panel' : 'right panel'
  return (
    <button type="button" className={`icon-btn panel-toggle in-${where}`} onClick={onClick} aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} ${name}`} title={`${open ? 'Hide' : 'Show'} ${name}`}>
      <span className="wide-only">{side === 'left' ? <PanelLeft size={16} /> : <PanelRight size={16} />}</span>
      <span className="narrow-only">{side === 'left' ? <PanelBottom size={16} /> : <PanelTop size={16} />}</span>
    </button>
  )
}
