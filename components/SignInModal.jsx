'use client'
// Opens where the user is when something needs a service they are not signed in to (Change 32, C8). Continue runs what they had started.
import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import ConnectionsPanel from './ConnectionsPanel'

export default function SignInModal() {
  const ref = useRef(null)
  const [need, setNeed] = useState(null) // { services, why, retry }
  const [ids, setIds] = useState(null)
  const [status, setStatus] = useState({})
  useEffect(() => {
    const open = async (e) => {
      let services = e.detail.services
      const AI = ['ai', 'claude', 'codex']
      if (services.some((x) => AI.includes(x))) {
        // The AI in use is signed out or disconnected: if another AI is connected, switch to it and run the action again (no window); else offer all four.
        const post = (body) => fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((x) => x.json())
        try {
          const r = await post({ action: 'ai-status' }); const other = r.status.find((x) => x.state === 'connected' && x.id !== r.ai)
          if (other) { await post({ action: 'ai-select', tool: other.id }); e.detail.retry?.(); return }
        } catch {}
        services = ['claude', 'codex']
      }
      setIds(services); setStatus({}); setNeed(e.detail)
    }
    window.addEventListener('alchemy-sign-in', open)
    return () => window.removeEventListener('alchemy-sign-in', open)
  }, [])
  useEffect(() => { const d = ref.current; if (need && d && !d.open) d.showModal(); if (!need && d?.open) d.close() }, [need])
  if (!need) return null
  const connected = ids?.some((id) => status[id]?.state === 'connected' && !status[id]?.scopeMissing)
  const close = () => setNeed(null)
  return (
    <dialog ref={ref} className="modal sign-in" aria-labelledby="signin-title" onClose={close} onClick={(e) => { if (e.target === ref.current) close() }} style={{ width: 'min(520px, calc(100vw - 32px))', height: 'auto', maxHeight: 'calc(100dvh - 32px)' }}>
      <div className="modal-head"><h2 id="signin-title">Sign in</h2><button className="icon-btn" onClick={close} aria-label="Close"><X size={16} /></button></div>
      <div className="modal-main">
        <p>{need.why}</p>
        {ids && <ConnectionsPanel only={ids} onStatus={setStatus} />}
      </div>
      <div className="modal-foot">
        <button type="button" className="button" onClick={close}>Cancel</button>
        <button type="button" className="button primary" disabled={!connected} onClick={() => { const r = need.retry; close(); r?.() }}>Continue</button>
      </div>
    </dialog>
  )
}
