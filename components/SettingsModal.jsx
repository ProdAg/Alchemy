'use client'
import Select from './Select'
import { useEffect, useRef, useState } from 'react'
import { X, SlidersHorizontal, ShieldCheck, Database, Plug } from 'lucide-react'
import ConnectionsPanel from './ConnectionsPanel'

const SECTIONS = [['general', 'General', SlidersHorizontal], ['privacy', 'Chat and privacy', ShieldCheck], ['connections', 'Connections', Plug], ['data', 'Imported data', Database]]

export default function SettingsModal({ open, onClose, model, onModel, systems, chatCount, onClearChats, busy }) {
  const ref = useRef(null)
  const [section, setSection] = useState('general')
  const [confirming, setConfirming] = useState(false)
  useEffect(() => {
    const d = ref.current
    if (open && !d.open) { setConfirming(false); d.showModal() }
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog ref={ref} className="modal" aria-labelledby="settings-title" onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose() }}>
      <div className="modal-head"><h2 id="settings-title">Settings</h2><button className="icon-btn" onClick={onClose} aria-label="Close settings"><X size={16} /></button></div>
      <div className="modal-cols">
        <nav className="modal-nav" aria-label="Settings sections">
          {SECTIONS.map(([k, label, Icon]) => <button key={k} className="row" aria-current={section === k} onClick={() => setSection(k)}><Icon size={15} /><span className="label">{label}</span></button>)}
        </nav>
        <div className="modal-main">
          {section === 'general' && <>
            <h3>General</h3>
            <div className="setting"><div>Chat model<p>Uses your Claude Code sign-in. Your plan’s usage limits apply.</p></div>
              <Select className="select" aria-label="Chat model" value={model} onChange={(e) => onModel(e.target.value)}><option value="sonnet">Sonnet</option><option value="opus">Opus</option><option value="haiku">Haiku</option></Select></div>
          </>}
          {section === 'privacy' && <>
            <h3>Chat and privacy</h3>
            <div className="setting"><div>What chat can do<p>Read and search the imported data, and propose changes. Nothing is saved until you click Apply. It can offer to open Push to code, where you confirm. It cannot write files itself, run commands, browse the web or use your connectors.</p></div></div>
            <div className="setting"><div>What is sent to Anthropic<p>Your messages, what is on screen (system and selected token names) and the files the chat reads.</p></div></div>
            <div className="setting"><div>Chat history in this app<p>{chatCount} saved in this browser. Deleting here does not delete Claude Code’s own copies on this Mac, or anything Anthropic holds.</p></div>
              <button className="button" disabled={!chatCount || busy} onClick={() => { if (confirming) { onClearChats(); setConfirming(false) } else setConfirming(true) }}>{confirming ? 'Confirm: delete all' : 'Delete all'}</button></div>
          </>}
          {section === 'connections' && <>
            <h3>Connections</h3>
            <p className="hint">The services the app works with. Signing in happens in your browser, with the service itself. The app stores no password or token.</p>
            {open && <ConnectionsPanel />}
          </>}
          {section === 'data' && <>
            <h3>Imported data</h3>
            {systems.map((s) => <div className="setting" key={s.id}><div>{s.name}<p>{s.run}. {s.error ? 'Could not be read.' : `${s.tokens.length} tokens, captured ${s.captured}.`}</p></div></div>)}
            <p>New imports are run from the terminal. To rebuild this data, run <code>npm run data</code> and reload. Your edits are kept in <code>edits/</code> and are applied again.</p>
          </>}
        </div>
      </div>
    </dialog>
  )
}
