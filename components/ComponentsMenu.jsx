'use client'
import { useEffect, useRef, useState } from 'react'
import { Ellipsis, Square, Trash2, X } from 'lucide-react'

/** The Components header's overflow menu: stop Storybook, delete the component being viewed (`building`: a new one not saved yet, so it is discarded). */
export function ComponentsMenu({ running, component, building, onStop, onDelete }) {
  const pop = useRef(null)
  const close = (fn) => () => { pop.current.hidePopover(); fn() }
  return (
    <>
      <button type="button" className="icon-btn" popoverTarget="components-menu" aria-label="Component options" title="Component options"
        onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); Object.assign(pop.current.style, { inset: `${r.bottom + 4}px auto auto ${Math.max(8, Math.min(r.right - 260, window.innerWidth - 268))}px`, width: '260px' }) }}><Ellipsis size={16} /></button>
      <div id="components-menu" className="menu" popover="auto" ref={pop}>
        {running && <button type="button" className="row" onClick={close(onStop)}><Square size={15} /><span className="label">Stop preview</span></button>}
        {running && (building || component) && <hr className="menu-divider" />}
        {building ? <button type="button" className="row danger-row" onClick={close(() => window.dispatchEvent(new Event('alchemy-builder-discard')))}><Trash2 size={15} /><span className="label">Delete component…</span></button> : component && <button type="button" className="row danger-row" aria-haspopup="dialog" onClick={close(onDelete)}><Trash2 size={15} /><span className="label">Delete component…</span></button>}
        {!running && !component && !building && <p className="hint">Nothing to do.</p>}
      </div>
    </>
  )
}

const call = (body, id) => fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, id }) }).then(async (r) => {
  const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error ?? 'That didn’t work.'); return d
})

/** Asks first, lists the files that go, and says how to get them back. */
export function DeleteComponent({ systemId, component, onClose, onDeleted }) {
  const ref = useRef(null), cancel = useRef(null)
  const [files, setFiles] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState('')
  useEffect(() => { ref.current?.showModal(); cancel.current?.focus() }, [])
  useEffect(() => { call({ action: 'component-delete', componentId: component.id, dry: true }, systemId).then((d) => setFiles(d.files)).catch((e) => setError(e.message)) }, [systemId, component.id])
  const go = async () => { setBusy(true); setError(''); try { await call({ action: 'component-delete', componentId: component.id }, systemId); onDeleted(component) } catch (e) { setError(e.message); setBusy(false) } }
  return (
    <dialog ref={ref} className="modal" aria-labelledby="delcomp-title" onClose={onClose}>
      <div className="modal-head"><h2 id="delcomp-title">Delete {component.name}</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button></div>
      <div className="modal-main">
        <p>Removes {files ? `${files.length} file${files.length === 1 ? '' : 's'}` : 'its files'} from the working copy. Code that imports it will break. Undo restores the files.</p>
        {files && <ul className="delete-files">{files.slice(0, 12).map((f) => <li key={f}><code>{f}</code></li>)}{files.length > 12 && <li>and {files.length - 12} more</li>}</ul>}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <div className="modal-foot"><button type="button" className="button" ref={cancel} onClick={onClose}>Cancel</button><button type="button" className="button danger" disabled={busy || !files?.length} onClick={go}>Delete</button></div>
    </dialog>
  )
}
