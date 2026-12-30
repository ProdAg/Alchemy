'use client'
import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'

/** The name the system goes by: in the menu, and in its documentation. */
export default function RenameModal({ system, onClose, onRenamed }) {
  const ref = useRef(null)
  const [name, setName] = useState(system.name)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (!ref.current.open) ref.current.showModal() }, [])
  async function save() {
    setBusy(true); setError('')
    try {
      const res = await fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'rename', id: system.id, name }) })
      const data = await res.json().catch(() => ({ error: 'The server sent an unreadable reply.' }))
      if (!res.ok) throw new Error(data.error)
      onRenamed(data.system)
    } catch (e) { setError(e.message === 'Failed to fetch' ? 'The local server is not responding. Run npm start again.' : e.message) } finally { setBusy(false) }
  }
  return (
    <dialog ref={ref} className="modal repo-modal" aria-labelledby="rename-title" onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose() }}>
      <div className="modal-head"><h2 id="rename-title">Rename system</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button></div>
      <div className="modal-main" aria-live="polite">
        <label className="import-field">Name<input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoFocus onKeyDown={(e) => { if (e.key === 'Enter' && name.trim() && !busy) save() }} /></label>
        <p className="hint">Used in the system menu and as the name in the documentation, which is rewritten to match.</p>
        {error && <p className="notice" role="alert">{error}</p>}
      </div>
      <div className="modal-foot"><button type="button" className="button" onClick={onClose}>Cancel</button><button type="button" className="button primary" disabled={busy || !name.trim() || name.trim() === system.name} onClick={save}>{busy ? 'Saving…' : 'Rename'}</button></div>
    </dialog>
  )
}
