'use client'
import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import Select from './Select'
import { needsOf, askSignIn } from '../lib/needs'

/** Where this system is pushed: the GitHub repository link. Saved only when the link answers. */
export default function RepoModal({ systemId, systemName = '', current, onClose, onSaved }) {
  const ref = useRef(null)
  const [link, setLink] = useState(current ? current.replace(/\.git$/, '') : '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState(current ? 'link' : 'create') // a system with no repository yet starts on Create
  const [name, setName] = useState(systemName.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80))
  const [owner, setOwner] = useState('')
  const [owners, setOwners] = useState(null) // null = loading; [] = could not read
  const [visibility, setVisibility] = useState('private')
  const post = async (body) => {
    const res = await fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const data = await res.json().catch(() => ({ error: 'The server sent an unreadable reply.' }))
    if (!res.ok) throw new Error(data.error)
    return data
  }
  useEffect(() => { if (!ref.current.open) ref.current.showModal() }, [])
  useEffect(() => {
    if (mode !== 'create' || owners) return
    post({ action: 'github-owners', id: systemId }).then((r) => { setOwners(r.owners); setOwner((o) => o || r.me) }).catch((e) => { setOwners([]); setError(e.message); const need = needsOf(e.message); if (need) askSignIn(need, () => { setError(''); setOwners(null) }) })
  }, [mode, owners])
  async function create() {
    setBusy(true); setError('')
    try { onSaved(await post({ action: 'github-create', id: systemId, owner, name: name.trim(), visibility })) }
    catch (e) { setError(e.message); const need = needsOf(e.message); if (need) askSignIn(need, create) } finally { setBusy(false) }
  }
  async function save() {
    setBusy(true); setError('')
    try {
      const res = await fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'set-remote', id: systemId, remote: link }) })
      const data = await res.json().catch(() => ({ error: 'The server sent an unreadable reply.' }))
      if (!res.ok) throw new Error(data.error)
      onSaved(data)
    } catch (e) { setError(e.message === 'Failed to fetch' ? 'The local server is not responding. Run npm start again.' : e.message) } finally { setBusy(false) }
  }
  return (
    <dialog ref={ref} className="modal repo-modal" aria-labelledby="repo-title" onClose={onClose} onClick={(e) => { e.stopPropagation(); if (e.target === ref.current) onClose() }}>
      <div className="modal-head"><h2 id="repo-title">GitHub repository</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button></div>
      <div className="modal-main" aria-live="polite">
        <div className="seg" role="tablist" aria-label="Repository">
          <button type="button" role="tab" aria-selected={mode === 'create'} className={`row${mode === 'create' ? ' on' : ''}`} onClick={() => { setMode('create'); setError('') }}>Create on GitHub</button>
          <button type="button" role="tab" aria-selected={mode === 'link'} className={`row${mode === 'link' ? ' on' : ''}`} onClick={() => { setMode('link'); setError('') }}>Use a link</button>
        </div>
        {mode === 'create' ? <>
          <label className="import-field">Owner{owners && owners.length ? <Select value={owner} onChange={(e) => setOwner(e.target.value)}>{owners.map((o) => <option key={o} value={o}>{o}</option>)}</Select> : <input disabled placeholder={owners ? 'Not available' : 'Loading…'} />}</label>
          <label className="import-field">Repository name<input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && owner && name.trim() && !busy) create() }} /></label>
          <label className="import-field">Visibility<Select value={visibility} onChange={(e) => setVisibility(e.target.value)}><option value="private">Private: only you and people you invite</option><option value="public">Public: anyone can see it</option></Select></label>
          <p className="hint">Creates {owner && name.trim() ? <code>{owner}/{name.trim()}</code> : 'the repository'} on GitHub with your sign-in, then connects it. Nothing is created until you press the button.</p>
        </> : <>
          <label className="import-field">Repository link<input value={link} placeholder="https://github.com/owner/name" onChange={(e) => setLink(e.target.value)} autoFocus onKeyDown={(e) => { if (e.key === 'Enter' && link.trim() && !busy) save() }} /></label>
          <p className="hint">Commit and push sends this system here. You need write access: for someone else’s project, fork it on GitHub and use your fork’s link. Git must already be signed in to GitHub.</p>
        </>}
        {error && <p className="notice" role="alert">{error}</p>}
      </div>
      <div className="modal-foot"><button type="button" className="button" onClick={onClose}>Cancel</button>
        {mode === 'create'
          ? <button type="button" className="button primary" disabled={busy || !owner || !name.trim()} onClick={create}>{busy ? 'Creating…' : visibility === 'public' ? 'Create public repository' : 'Create private repository'}</button>
          : <button type="button" className="button primary" disabled={busy || !link.trim()} onClick={save}>{busy ? 'Checking…' : 'Connect'}</button>}</div>
    </dialog>
  )
}
