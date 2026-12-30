'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'

const size = (kb) => (kb >= 1e6 ? `${(kb / 1e6).toFixed(1)} GB` : kb >= 1e3 ? `${Math.round(kb / 1e3)} MB` : `${kb} KB`)
const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Names the system and what goes with it. Nothing happens until Delete. */
export default function DeleteModal({ system, chats, busy, onClose, onDeleted }) {
  const ref = useRef(null)
  const cancel = useRef(null)
  const [about, setAbout] = useState(null)
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)

  const ask = useCallback(async (confirm) => {
    const res = await fetch('/api/delete', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ systemId: system.id, confirm }) })
    const body = await res.json().catch(() => ({ error: res.status === 403 ? 'Restart the app with npm start.' : 'The server sent an unreadable reply.' }))
    if (!res.ok) throw new Error(body.error)
    return body
  }, [system.id])
  const explain = (e) => setError(e.message === 'Failed to fetch' ? 'The local server is not responding. Run npm start again.' : e.message)

  useEffect(() => {
    if (!ref.current.open) ref.current.showModal()
    cancel.current.focus()
    ask(false).then(setAbout).catch(explain)
  }, [ask])

  async function confirm() {
    setWorking(true)
    try { await ask(true); onDeleted(system.id) } catch (e) { explain(e); setWorking(false) }
  }

  return (
    <dialog ref={ref} className="modal delete-modal" aria-labelledby="delete-title" onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose() }}>
      <div className="modal-head"><h2 id="delete-title">Delete system</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button></div>
      <div className="modal-main" aria-live="polite">
        <h3>{system.name}</h3>
        {error && <p className="notice" role="alert">{error}</p>}
        {!about && !error && <p className="working">Checking what it has saved…</p>}
        {about && <>
          <p><strong>This erases it for good and frees disk space. It can’t be undone.</strong></p>
          <ul>
            <li>Its import, your edits ({about.edits === null ? 'number unknown: the edits file can’t be read' : many(about.edits, 'edit')}), change log, preview and Storybook files are erased.</li>
            <li>{about.folder?.canErase
              ? <>Its working copy is erased too: <code>{about.folder.dir}</code>{about.folder.kb ? ` (${size(about.folder.kb)})` : ''}. Everything in it is already on GitHub.</>
              : about.folder?.dir ? <>Its working copy <code>{about.folder.dir}</code> is kept. {about.folder.why}</> : <>{about.folder?.why || 'It has no working copy.'}</>}</li>
            <li>{chats ? `Its ${many(chats, 'chat')} will be permanently deleted. ${chats === 1 ? 'It' : 'They'} can’t be restored.` : 'It has no chats.'}</li>
            <li>{about.published ? 'Code you pushed (the published folder, and GitHub) is left as it is.' : 'It has no pushed code.'}</li>
          </ul>
        </>}
        {busy && <p className="notice">Wait for the chat reply to finish, or stop it, before deleting.</p>}
      </div>
      <div className="modal-foot">
        <span className="spacer" />
        <button ref={cancel} type="button" className="button" onClick={onClose}>Cancel</button>
        <button type="button" className="button danger" disabled={!about || busy || working} onClick={confirm}>{working ? 'Deleting…' : 'Delete'}</button>
      </div>
    </dialog>
  )
}
