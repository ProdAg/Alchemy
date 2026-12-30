'use client'
import { useCallback, useEffect, useState } from 'react'
import { Sparkles, Pencil, LoaderCircle } from 'lucide-react'

async function call(body) {
  const r = await fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || 'That didn’t work.')
  return d
}
// One note exists once; every place that shows it listens for a change and asks again, so an edit shows everywhere at once.
const CHANGED = 'alchemy-guidelines-changed'

/** The small mark on a note written by AI and not yet confirmed by a person. */
export const AiMark = () => <span className="ai-mark" title="Written by AI from the code and example pages. Edit it to confirm it."><Sparkles size={12} aria-label="AI-inferred" role="img" /></span>

function Note({ note, system, onOpen, onEdited }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(note.text)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { setText(note.text) }, [note.text])
  const save = async () => {
    setBusy(true); setError('')
    try { await call({ action: 'guidelines-edit', id: system.id, noteId: note.id, text }); setEditing(false); window.dispatchEvent(new Event(CHANGED)); onEdited?.() } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  return (
    <li className="note">
      {editing ? <>
        <textarea className="note-edit" value={text} maxLength={400} onChange={(e) => setText(e.target.value)} aria-label="Edit this note" autoFocus />
        {error && <p className="notice" role="alert">{error}</p>}
        <span className="row-actions"><button type="button" className="button primary" disabled={busy || text.trim().length < 15} onClick={save}>Save</button><button type="button" className="button" onClick={() => { setEditing(false); setText(note.text); setError('') }}>Cancel</button></span>
      </> : <>
        <p className="note-text">{note.status !== 'confirmed' && <AiMark />}{note.text}
          <button type="button" className="icon-btn note-edit-btn" onClick={() => setEditing(true)} aria-label="Edit this note" title="Edit this note"><Pencil size={13} /></button></p>
        {note.stale && <p className="hint note-stale">The code changed since this was written. It may be out of date.</p>}
        <details className="note-more"><summary>Seen in {note.count}</summary>
          {note.exceptions?.length > 0 && <p className="hint">Exceptions: {note.exceptions.join('; ')}</p>}
          <ul className="plain">{note.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul>
        </details>
        {note.refs.length > 1 && <p className="note-refs hint">Also applies to: {note.refs.map((r, i) => <span key={`${r.kind}${r.name}`}>{i > 0 && ', '}<button type="button" className="token-link" onClick={() => onOpen?.(r)}>{r.name}</button></span>)}</p>}
      </>}
    </li>
  )
}

/** The notes that refer to one component, token or icon. `onOpen({kind,name})` goes to another thing a note refers to. */
export default function NotesFor({ system, kind, name, onOpen }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [n, setN] = useState(0)
  const load = useCallback(() => call({ action: 'guidelines-for', id: system.id, kind, name }).then((d) => { setData(d); setError('') }).catch((e) => setError(e.message)), [system.id, kind, name])
  useEffect(() => { load() }, [load, n])
  useEffect(() => { const f = () => setN((x) => x + 1); window.addEventListener(CHANGED, f); return () => window.removeEventListener(CHANGED, f) }, [])
  // While they are being written, ask again until they are done.
  useEffect(() => { if (data?.state !== 'running') return; const t = setInterval(() => setN((x) => x + 1), 4000); return () => clearInterval(t) }, [data?.state])
  if (error) return <p className="notice" role="alert">{error}</p>
  if (!data) return <p className="working"><LoaderCircle size={15} className="spin" /> Loading guidelines…</p>
  return (
    <div className="guidelines">
      {data.state === 'running' && <p className="working" role="status"><LoaderCircle size={15} className="spin" /> Writing guidelines…</p>}
      {data.notes.length > 0 && <ul className="notes">{data.notes.map((x) => <Note key={x.id} note={x} system={system} onOpen={onOpen} />)}</ul>}
      {data.notes.length === 0 && data.state !== 'running' && <p className="hint">No guidelines for {name} yet.{data.state === 'none' ? ' They are written when a system is imported.' : ''}</p>}
      {data.state !== 'running' && <button type="button" className="button" onClick={async () => { await call({ action: 'guidelines-run', id: system.id }).catch(() => {}); setN((x) => x + 1) }}>Write guidelines again</button>}
    </div>
  )
}
