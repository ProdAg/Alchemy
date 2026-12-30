'use client'
import { useState } from 'react'
import { useA11y } from '../lib/a11y-store'
import { useMissing } from '../lib/missing'
import { hasThemes, motionTokens } from './Views'
import { Type, Boxes, Palette, Activity, BookOpen, GitCompare, Files, Shapes, Settings, MessageSquare, Trash2, TriangleAlert, Images, CircleDashed, FileText, LoaderCircle, Download } from 'lucide-react'
import { stateOf } from './import/api'

// Views about the import itself, kept apart from the sections of the design system.
export const VIEWS = [['problems', 'Problems', TriangleAlert], ['gaps', 'Gaps', CircleDashed], ['report', 'Report', FileText]]

export default function Sidebar({ chats, chatId, onChat, onDelete, tokensShown, onTokens, system, view, onViewChange, onSettings, busy, imports, importId, onImportOpen, open, onClose }) {
  const [confirming, setConfirming] = useState(null)
  const missing = useMissing(system)
  const a11y = useA11y(system?.id) // accessibility problems found in components count with the Problems
  return (
    <>
    {open && <div className="scrim" onClick={onClose} />}
    <nav className={`sidebar${open ? ' open' : ''}`} aria-label="Main">
      <div className="logo-bar"><span className="logo">Alchemy</span></div>
      <div className="side-scroll">
        {/* Form, Motion, Imagery, Components and Documentation join this list once their data is imported. */}
        <button className="row" aria-current={tokensShown} onClick={onTokens}><Shapes size={16} /><span className="label">Tokens</span></button>
        {system?.tokens?.some((t) => t.type === 'typography') && <button className="row view-row" aria-current={view === 'type'} onClick={() => onViewChange('type')}><Type size={16} /><span className="label">Type</span></button>}
        {hasThemes(system) && <button className="row view-row" aria-current={view === 'themes'} onClick={() => onViewChange('themes')}><Palette size={16} /><span className="label">Themes</span></button>}
        {motionTokens(system).length > 0 && <button className="row view-row" aria-current={view === 'motion'} onClick={() => onViewChange('motion')}><Activity size={16} /><span className="label">Motion</span></button>}
        {system && !system.error && <button className="row view-row" aria-current={view === 'icons'} onClick={() => onViewChange('icons')}><Images size={16} /><span className="label">Icons</span></button>}
        {(system?.components?.length > 0 || system?.componentsState) && <button className="row view-row" aria-current={view === 'components'} onClick={() => onViewChange('components')}><Boxes size={16} /><span className="label">Components</span></button>}
        {system?.docs?.length > 0 && <button className="row view-row" aria-current={view === 'docs'} onClick={() => onViewChange('docs')}><BookOpen size={16} /><span className="label">Documentation</span></button>}
        <hr className="menu-divider" />
        {system?.repo && <button className="row view-row" aria-current={view === 'changes'} onClick={() => onViewChange('changes')}><GitCompare size={16} /><span className="label">Changes</span></button>}
        {VIEWS.map(([key, label, Icon]) => (
          <button key={key} className="row view-row" aria-current={view === key} onClick={() => onViewChange(key)}>
            <Icon size={16} /><span className="label">{label}</span>
            {(key === 'problems' || key === 'gaps') && system && <span className="badge">{key === 'problems' ? system.problems.filter((n) => !n.fixed).length + Object.entries(a11y).filter(([n]) => (system.components ?? []).some((c) => c.name === n)).reduce((a, [, v]) => a + (v.issues?.length ?? 0), 0) : system.gaps.length + missing.length}</span>}
          </button>
        ))}
        {system?.repo && <button className="row view-row" aria-current={view === 'files'} onClick={() => onViewChange('files')}><Files size={16} /><span className="label">Files</span></button>}
        {imports.length > 0 && <div className="group">Imports</div>}
        {imports.map((j) => (
          <button key={j.id} className="row import-row" aria-current={j.id === importId} onClick={() => onImportOpen(j.id)} aria-label={`Import ${j.name}: ${stateOf(j)}`}>
            {j.status === 'running' ? <LoaderCircle size={15} className="spin" /> : <Download size={15} />}
            <span className="label">{j.name}<small data-state={j.status}>{stateOf(j)}</small></span>
          </button>
        ))}
        {chats.length > 0 && <div className="group">Chats</div>}
        {chats.map((c) => (
          <div key={c.id} className="chat-row" onMouseLeave={() => setConfirming(null)}
            onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setConfirming(null) }}
            onKeyDown={(e) => { if (e.key === 'Escape' && confirming === c.id) { e.stopPropagation(); setConfirming(null) } }}>
            <button className="row" aria-current={c.id === chatId} disabled={busy && c.id !== chatId} onClick={() => onChat(c.id)}>
              <MessageSquare size={15} /><span className="label">{c.title}</span>
            </button>
            {/* Deleting can't be undone, so the first click only asks. The chat with a reply running waits for it to finish. */}
            {!(busy && c.id === chatId) && (confirming === c.id
              ? <button className="confirm-delete" onClick={() => { setConfirming(null); onDelete(c.id) }} aria-label={`Confirm delete: ${c.title}`}>Delete?</button>
              : <button className="icon-btn delete-chat" onClick={() => setConfirming(c.id)} aria-label={`Delete chat: ${c.title}`} title="Delete chat"><Trash2 size={14} /></button>)}
          </div>
        ))}
      </div>
      <div className="side-foot"><button className="row" onClick={onSettings}><Settings size={16} /><span className="label">Settings</span></button></div>
    </nav>
    </>
  )
}
