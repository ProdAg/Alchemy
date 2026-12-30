'use client'
import Select from './Select'
import { useCallback, useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'

const Names = ({ title, list, bad }) => (list.length ? (
  <details open={bad || list.length <= 8}>
    <summary>{title} <span className={`badge ${bad ? 'danger' : ''}`}>{list.length}</span></summary>
    <ul>{list.map((x) => <li key={x}><code>{x}</code></li>)}</ul>
  </details>
) : null)

/** Shows what a push would do; writes only when the user continues. */
export default function PushModal({ system, onClose, onShowBroken, onPushed }) {
  const ref = useRef(null)
  const [state, setState] = useState({ loading: true })

  const latest = useRef(0)
  const ask = useCallback(async (confirm, options, fingerprint) => {
    const mine = ++latest.current
    try {
      const res = await fetch('/api/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ systemId: system.id, confirm, options, fingerprint }) })
      const body = await res.json().catch(() => ({ error: res.status === 403 ? 'Restart the app with npm start.' : 'The server sent an unreadable reply.' }))
      if (!res.ok) throw new Error(body.error)
      // A later choice has been made since this was asked for.
      if (mine !== latest.current) return
      // A finished push closes this summary; the toast takes over.
      if (body.pushed) return onPushed(body.summary)
      setState({ summary: body.summary })
    } catch (e) {
      const message = e.message === 'Failed to fetch' ? 'The local server is not responding. Run npm start again.' : e.message
      // If the system changed under the summary, show the new one beside the reason.
      if (confirm && /changed after the summary/.test(message)) { await ask(false, options); setState((s) => ({ ...s, error: message })) }
      else if (mine === latest.current) setState((s) => ({ summary: s.summary, error: message }))
    }
  }, [system.id, onPushed])

  useEffect(() => { if (!ref.current.open) ref.current.showModal(); ask(false) }, [ask])

  const s = state.summary
  const choose = (patch) => {
    const options = { ...s.options, ...patch }
    // Show the choice at once; Continue waits until the matching preview has arrived.
    setState({ summary: { ...s, options }, busy: true })
    ask(false, options)
  }
  // Fixed problems are in the log, not open.
  const open = system.problems.filter((n) => !n.fixed)
  const broken = s?.omitted.filter((o) => o.broken) ?? []
  const warned = !!s && (s.omitted.length > 0 || s.warnings.length > 0 || s.breaking)
  return (
    <dialog ref={ref} className="modal push-modal" aria-labelledby="push-title" onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose() }}>
      <div className="modal-head"><h2 id="push-title">Push to code</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button></div>
      {(open.length > 0 || system.gaps.length > 0) && (
        <p className="push-banner" role="status">Results may vary due to gaps and issues in this design system. Fix before release.
          <small>{[open.length && `${open.length} problem${open.length > 1 ? 's' : ''}`, system.gaps.length && `${system.gaps.length} gap${system.gaps.length > 1 ? 's' : ''}`].filter(Boolean).join(', ')}</small></p>
      )}
      <div className="modal-main" aria-live="polite">
        {state.loading && <p className="working">Checking {system.name}…</p>}
        {state.error && <p className="notice" role="alert">{state.error}</p>}
        {s && (
          <>
            <h3>{system.name}</h3>
            <div className="push-options">
              <label className="push-layout">File layout
                <Select className="select" value={s.options.layout} onChange={(e) => choose({ layout: e.target.value })}>
                  <option value="one">One file (recommended)</option>
                  <option value="sections">Files by section headers</option>
                </Select>
              </label>
              <label className="push-check">
                <input type="checkbox" checked={s.options.json} onChange={(e) => choose({ json: e.target.checked })} />
                <span>Include token file (.json)<small>For tools that can read the shared design-token format.</small></span>
              </label>
            </div>
            <p>{s.unchanged ? `Nothing has changed since version ${s.lastVersion}.` : `Version ${s.version}: ${s.included} of ${s.total} tokens, written to files on this Mac.`}</p>
            {s.breaking && <p className="notice">Breaking: names or files that apps may use have been renamed or removed since version {s.lastVersion}.</p>}
            {s.omitted.length > 0 && (
              <div className="warning">
                <p><strong>{s.omitted.length} token{s.omitted.length > 1 ? 's' : ''} will be left out.</strong></p>
                <ul>{s.omitted.map((o) => <li key={o.id}><code>{o.id}</code>: {o.why}</li>)}</ul>
              </div>
            )}
            {s.warnings.map((w) => <p className="warning" key={w}>{w}</p>)}
            {s.lastVersion && !s.unchanged && <>
              <Names title="Files removed" list={s.changes.filesRemoved} bad /><Names title="Files added" list={s.changes.filesAdded} />
              <Names title="Renamed" list={s.changes.renamed} bad /><Names title="Removed" list={s.changes.removed} bad />
              <Names title="Changed" list={s.changes.changed} /><Names title="Added" list={s.changes.added} />
            </>}
            <h3 id="preview-title">Preview: {s.preview.length} files</h3>
            <div className="file-preview" aria-labelledby="preview-title" aria-busy={!!state.busy}>
              {s.preview.map((f) => (
                <details key={f.name} className="file">
                  <summary><code>{f.name}</code>{f.count && <span className="badge">{f.count}</span>}</summary>
                  <pre tabIndex={0}>{f.text}</pre>
                </details>
              ))}
            </div>
            <p className="hint">Folder: <code className="path">{s.folder}</code></p>
          </>
        )}
      </div>
      <div className="modal-foot">
        {s ? (
          <>
            <button type="button" className="button" onClick={onClose}>Cancel</button>
            <span className="spacer" />
            {broken.length > 0 && <button type="button" className="button" onClick={onShowBroken}>Show broken tokens</button>}
            <button type="button" className="button primary" disabled={s.unchanged || state.busy}
              onClick={() => { setState((x) => ({ ...x, busy: true, error: null })); ask(true, s.options, s.fingerprint) }}>{warned ? 'Continue' : 'Push'}</button>
          </>
        ) : <><span className="spacer" /><button type="button" className="button" onClick={onClose}>Close</button></>}
      </div>
    </dialog>
  )
}
