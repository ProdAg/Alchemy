'use client'
// The first step of a new component: name it and say what it is for. Claude then drafts the layers, so the user edits a draft instead of an empty box.
import { useEffect, useRef, useState } from 'react'
import { LoaderCircle, X } from 'lucide-react'
import { NAME_RE, blank } from '../lib/component-spec.mjs'

export default function NewComponentModal({ system, defaultName, onCancel, onDone }) {
  const ref = useRef(null), nameRef = useRef(null), abort = useRef(null)
  const [name, setName] = useState(defaultName), [what, setWhat] = useState(''), [rel, setRel] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  useEffect(() => { ref.current?.showModal(); nameRef.current?.select() }, [])
  useEffect(() => () => abort.current?.abort(), [])
  const taken = (system.components ?? []).some((c) => c.name === name)
  const reason = !name ? 'Name it first.' : !NAME_RE.test(name) ? 'Start the name with a capital letter; letters and numbers only.' : taken ? `${name} already exists.` : ''
  async function go() {
    setBusy(true); setError('')
    const ac = new AbortController(); abort.current = ac
    try {
      const r = await fetch('/api/repo', { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'component-draft-ai', id: system.id, name, description: what, relations: rel }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error ?? 'That didn’t work.')
      onDone(d.spec)
    } catch (e) {
      if (e.name === 'AbortError') return
      setError(e.message === 'Failed to fetch' ? 'The local server isn’t responding. Run npm start again.' : e.message); setBusy(false)
    }
  }
  const cancel = () => { abort.current?.abort(); onCancel() }
  return (
    <dialog ref={ref} className="modal" aria-labelledby="newcomp-title" onClose={cancel} onCancel={(e) => { if (busy) e.preventDefault() }}>
      <div className="modal-head"><h2 id="newcomp-title">New component</h2><button type="button" className="icon-btn" onClick={cancel} aria-label="Close"><X size={16} /></button></div>
      <form className="modal-main" onSubmit={(e) => { e.preventDefault(); if (!reason && !busy) go() }}>
        <label className="cb-field"><span className="cb-label">Name</span>
          <input ref={nameRef} className="cb-input" aria-label="Component name" disabled={busy} aria-invalid={!!reason} value={name} onChange={(e) => setName(e.target.value.replace(/\s/g, '').slice(0, 40))} /></label>
        {reason && <p className="hint" role="alert">{reason}</p>}
        <label className="cb-field"><span className="cb-label">What it is for</span>
          <textarea className="cb-input" rows={3} aria-label="What it is for" disabled={busy} placeholder="For example: a button with an icon and a label that shows a spinner while it loads." value={what} onChange={(e) => setWhat(e.target.value.slice(0, 600))} /></label>
        <label className="cb-field"><span className="cb-label">How states relate</span>
          <textarea className="cb-input" rows={3} aria-label="How states relate" disabled={busy} placeholder="Optional. For example: Disabled can’t be hovered. Loading replaces the icon with a spinner." value={rel} onChange={(e) => setRel(e.target.value.slice(0, 1500))} /></label>
        {busy && <p className="working" role="status"><LoaderCircle size={15} className="spin" /> Claude is drafting {name}. This can take a minute.</p>}
        {error && <p className="notice" role="alert">{error}</p>}
      </form>
      <div className="modal-foot">
        {error && <button type="button" className="button" onClick={() => onDone({ ...blank(name), description: what, relations: rel })}>Start blank</button>}
        <button type="button" className="button" onClick={cancel}>Cancel</button>
        <button type="button" className="button primary" disabled={busy || !!reason} onClick={go}>{error ? 'Try again' : 'Continue'}</button>
      </div>
    </dialog>
  )
}
