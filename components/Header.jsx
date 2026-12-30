'use client'
import GitHubUpdate from './GitHubUpdate'
import PanelToggle from './PanelToggle'
import { useEffect, useRef, useState } from 'react'
import { ExternalLink, ChevronDown, Check, Download, FilePlus, Ellipsis, GitCommitHorizontal, Menu, Trash2, Pencil, Coffee, Upload, History, Undo2, Redo2 } from 'lucide-react'

export default function Header({ focused, systems, system, onSystem, onBurger, chatOpen, panelOpen, onToggle, onPush, onCommit, onDelete, onRename, onPreview, onLog, onHistory, onImport, onCreate, importing, title }) {
  const more = useRef(null)
  const [moreOpen, setMore] = useState(false)
  const menu = useRef(null)
  const [open, setOpen] = useState(false)
  const [builder, setBuilder] = useState(null) // the New component view, when it is showing: Undo and Redo go to it
  useEffect(() => { const on = (e) => setBuilder(e.detail); window.addEventListener('alchemy-builder-state', on); return () => window.removeEventListener('alchemy-builder-state', on) }, [])
  // Links to the system's own pages, from its GitHub address: the repository, its Storybook on GitHub Pages, and the registry set up in the push window.
  const gh = system?.repo?.remote?.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)/i)
  // Kept in this browser, so read after the page has loaded: reading it while drawing makes the server's page differ from the browser's.
  const [regProject, setRegProject] = useState('')
  useEffect(() => {
    let v = ''
    if (gh) { try { v = JSON.parse(localStorage.getItem(`alchemy-push-${system.id}`) ?? '{}').registryProject ?? '' } catch {} }
    setRegProject(v) // the same value does nothing, so this runs after every draw to catch a change made in the push window
  })
  const links = gh ? [{ label: 'GitHub', href: system.repo.remote }, { label: 'Storybook', href: `https://${gh[1]}.github.io/${gh[2]}/` }, ...(regProject ? [{ label: 'Published registry', href: `https://${regProject}.vercel.app` }] : [])] : []
  const go = (k) => (builder ? window.dispatchEvent(new Event(`alchemy-builder-${k}`)) : onHistory(k))
  return (
    <header className="app-header">
      {focused ? <span className="logo">Alchemy</span> : <button type="button" className="icon-btn burger" onClick={onBurger} aria-label="Open menu"><Menu size={16} /></button>}
      {!focused && system && <PanelToggle where="header" side="left" open={chatOpen} onClick={() => onToggle('left')} />}
      {focused && <span className="switcher-name header-title">{title ?? 'Import a system'}</span>}
      {!focused && <>
        <button type="button" className="switcher" popoverTarget="system-menu" aria-expanded={open} aria-label={`Design system: ${system?.name}. Change system`}>
          <span className="switcher-name">{system?.name ?? 'Design system'}</span>
          <ChevronDown size={14} />
        </button>
        <div id="system-menu" className="menu" popover="auto" ref={menu} onToggle={(e) => setOpen(e.newState === 'open')}>
          {systems.length > 0 && <div className="menu-title">Design system</div>}
          {systems.map((s) => (
            <button type="button" key={s.id} className="row system" aria-current={s.id === system?.id} onClick={() => { onSystem(s.id); menu.current.hidePopover() }}>
              <span className="label">{s.name}<small>{s.run}</small></span>
              {s.id === system?.id && <Check size={15} />}
            </button>
          ))}
          {systems.length > 0 && <hr className="menu-divider" />}
          <button type="button" className="row import-entry" onClick={() => { menu.current.hidePopover(); onCreate() }}><FilePlus size={15} /><span className="label">Build system…</span></button>
          <button type="button" className="row import-entry" onClick={() => { menu.current.hidePopover(); onImport() }}><Download size={15} /><span className="label">Import a system…</span></button>
        </div>
      </>}
      <div className="history-btns">
        <button type="button" className="icon-btn" onClick={() => go('undo')} disabled={builder ? !builder.canUndo : !system?.history?.undo || importing} aria-label="Undo" title={builder ? 'Undo (⌘Z)' : system?.history?.undo ? `Undo: ${system.history.undo}` : 'Nothing to undo'}><Undo2 size={16} /></button>
        <button type="button" className="icon-btn" onClick={() => go('redo')} disabled={builder ? !builder.canRedo : !system?.history?.redo || importing} aria-label="Redo" title={builder ? 'Redo (⇧⌘Z)' : system?.history?.redo ? `Redo: ${system.history.redo}` : 'Nothing to redo'}><Redo2 size={16} /></button>
      </div>
      {system?.repo && <GitHubUpdate system={system} disabled={!!system.error || importing} />}
      {system?.repo
        ? <button type="button" className="push-btn" onClick={onCommit} disabled={!!system.error || importing} aria-haspopup="dialog"><GitCommitHorizontal size={15} />Push/Publish</button>
        : <button type="button" className="push-btn" onClick={onPush} disabled={!system || !!system.error || importing} aria-haspopup="dialog">
          <Upload size={15} />Push to code
        </button>}
      <button type="button" className="icon-btn more-btn" popoverTarget="more-menu" disabled={!system || importing} aria-expanded={moreOpen} aria-label="More options" title="More options"><Ellipsis size={16} /></button>
      <div id="more-menu" className="menu more-menu" popover="auto" ref={more} onToggle={(e) => setMore(e.newState === 'open')}>
        {system?.repo && <button type="button" className="row" onClick={() => { more.current.hidePopover(); onPreview() }}><Coffee size={15} /><span className="label">Preview</span></button>}
        {system?.repo && <button type="button" className="row" onClick={() => { more.current.hidePopover(); onRename() }}><Pencil size={15} /><span className="label">Rename system…</span></button>}
        <button type="button" className="row" onClick={() => { more.current.hidePopover(); onLog() }}><History size={15} /><span className="label">Change log</span></button>
        {links.length > 0 && <><hr className="menu-divider" />{links.map((l) => <a key={l.label} className="row" href={l.href} target="_blank" rel="noopener noreferrer" onClick={() => more.current.hidePopover()}><ExternalLink size={15} /><span className="label">{l.label}</span></a>)}</>}
        <hr className="menu-divider" />
        <button type="button" className="row danger-row" aria-haspopup="dialog" onClick={() => { more.current.hidePopover(); onDelete() }}><Trash2 size={15} /><span className="label">Delete system…</span></button>
      </div>
      {!focused && system && <PanelToggle where="header" side="right" open={panelOpen} onClick={() => onToggle('right')} />}
    </header>
  )
}
