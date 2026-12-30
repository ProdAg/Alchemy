'use client'
import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { cantLink, knockOn, waitingFor } from '../lib/view.mjs'

const keyOf = (w) => `${w.token.id} ${w.theme}`

/** Offers to connect the broken links that are asking for one token. Nothing is linked until the user says so. */
export default function RelinkModal({ targets, tokens, byId, onLink, onClose }) {
  const ref = useRef(null)
  const rows = targets.flatMap((target) => waitingFor(target, tokens).map((w) => {
    const goal = byId.get(target)
    return { ...w, target, why: goal ? cantLink(w.token, goal, w.theme, byId, new Set(knockOn(w.token.id, byId))) : 'has no working value' }
  })).filter((r, i, all) => all.findIndex((x) => keyOf(x) === keyOf(r)) === i)
  const [unticked, setUnticked] = useState(() => new Set())
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState([])
  const chosen = rows.filter((r) => !r.why && !unticked.has(keyOf(r)))

  useEffect(() => { if (!ref.current.open) ref.current.showModal() }, [])

  async function link() {
    setBusy(true)
    const failed = []
    // One at a time: each is checked and saved like any other edit.
    for (const r of chosen) {
      const error = await onLink(r.token.id, r.target, r.theme)
      if (error) failed.push(`${r.token.id}: ${error}`)
    }
    setBusy(false)
    setErrors(failed)
    if (!failed.length) onClose()
  }

  return (
    <dialog ref={ref} className="modal relink-modal" aria-labelledby="relink-title" onClose={onClose} onClick={(e) => { if (e.target === ref.current && !busy) onClose() }}>
      <div className="modal-head"><h2 id="relink-title">Link broken tokens</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button></div>
      <div className="modal-main">
        <p>{rows.length === 1 ? '1 broken link is' : `${rows.length} broken links are`} looking for {targets.map((t, i) => <span key={t}>{i > 0 && (i === targets.length - 1 ? ' and ' : ', ')}<code>{t}</code></span>)}.</p>
        {errors.length > 0 && <div className="notice" role="alert">Not linked:<ul>{errors.map((e) => <li key={e}>{e}</li>)}</ul></div>}
        <ul className="relink-list">
          {rows.map((r) => (
            <li key={keyOf(r)}>
              <label>
                <input type="checkbox" disabled={!!r.why || busy} checked={!r.why && !unticked.has(keyOf(r))}
                  onChange={(e) => setUnticked((s) => { const next = new Set(s); if (e.target.checked) next.delete(keyOf(r)); else next.add(keyOf(r)); return next })} />
                <span><code>{r.token.id}</code>{r.theme && <span className="badge">{r.theme} theme</span>}
                  <small>{r.why ? `Can’t be linked: ${r.why}` : <>Now reads <code>{r.theme ? r.token.themes[r.theme].written : r.token.written}</code>{targets.length > 1 && <>, links to <code>{r.target}</code></>}</>}</small></span>
              </label>
            </li>
          ))}
        </ul>
      </div>
      <div className="modal-foot">
        <button type="button" className="button" onClick={onClose} disabled={busy}>Not now</button>
        <span className="spacer" />
        <button type="button" className="button primary" disabled={!chosen.length || busy} onClick={link}>{busy ? 'Linking…' : `Link ${chosen.length} token${chosen.length === 1 ? '' : 's'}`}</button>
      </div>
    </dialog>
  )
}
