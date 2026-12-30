'use client'
import { useState } from 'react'
import { FolderOpen, LoaderCircle } from 'lucide-react'
import { repoApi } from './import/api'

/** A new design system from scratch: a folder with a CSS file and its own git history. */
export default function CreateForm({ onCreated, onCancel }) {
  const [name, setName] = useState('')
  const [folder, setFolder] = useState(null) // { pick, label }
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const bad = (field) => error?.field === field
  async function choose() {
    setError(null)
    try { setFolder(await repoApi({ action: 'pick' })) } catch (x) { setError({ message: x.message, field: 'folder' }) }
  }
  async function submit(e) {
    e.preventDefault()
    setBusy(true); setError(null)
    try { onCreated(await repoApi({ action: 'start', name, pick: folder.pick })) } catch (x) { setError({ message: x.message, field: x.field }) } finally { setBusy(false) }
  }
  return (
    <main className="import-page" aria-label="Build system">
      <div className="import-body"><div className="import-column">
        <div className="import-title"><h2>Build system</h2></div>
        <form className="import-form" onSubmit={submit} noValidate>
          <p>Makes a folder with a CSS file and its own git history. Add tokens here; commit and push when you are ready.</p>
          <label className="import-field">System name<input value={name} maxLength={60} autoFocus onChange={(e) => { setError(null); setName(e.target.value) }} aria-invalid={bad('name') || undefined} />{bad('name') && <p className="field-error" role="alert">{error.message}</p>}</label>
          <div className="import-field">Save to<div className="import-link"><button type="button" className="button with-icon" onClick={choose}><FolderOpen size={14} /> {folder ? `In ${folder.label}` : 'Choose a folder…'}</button></div></div>
          {bad('folder') && <p className="field-error" role="alert">{error.message}</p>}
          {error && !error.field && <p className="notice" role="alert">{error.message}</p>}
          {busy && <p className="working" role="status"><LoaderCircle size={15} className="spin" /> Creating the system…</p>}
          <div className="import-actions"><button type="button" className="button" onClick={onCancel}>Cancel</button><button type="submit" className="button primary" disabled={busy || !name.trim() || !folder}>{busy ? 'Building…' : 'Build system'}</button></div>
        </form>
      </div></div>
    </main>
  )
}
