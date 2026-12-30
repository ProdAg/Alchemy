'use client'
// Start-up window: the app needs an AI to work, so with none connected it asks for one (Adam, 2026-12-29). It cannot be dismissed.
// An icon per tool; choosing one hides the others and shows what that tool needs (install, sign in) through the same connection panel as Settings.
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, LoaderCircle } from 'lucide-react'
import ConnectionsPanel from './ConnectionsPanel'

// Logos: lobe-icons (github.com/lobehub/lobe-icons), the colour version. They belong to their owners and only name the tool.
const TOOLS = [
  { id: 'claude', label: 'Claude Code', icon: '/ai/claude.svg' },
  { id: 'codex', label: 'Codex CLI', icon: '/ai/codex.svg' },
]
async function call(body) {
  const r = await fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'It failed.'); return d
}

export default function ConnectAiModal() {
  const ref = useRef(null)
  const [need, setNeed] = useState(false)
  const [pick, setPick] = useState(null)
  const [status, setStatus] = useState({})
  useEffect(() => { call({ action: 'ai-status' }).then((d) => { if (d.required && !d.ready) setNeed(true) }).catch(() => {}) }, [])
  useEffect(() => { const d = ref.current; if (need && d && !d.open) d.showModal(); if (!need && d?.open) d.close() }, [need])
  if (!need) return null
  const st = pick ? status[pick] : null
  const ok = st && (st.state === 'connected' || st.state === 'unchecked') && !st.scopeMissing
  const done = async () => { try { await call({ action: 'ai-select', tool: pick }) } catch {} setNeed(false); window.dispatchEvent(new CustomEvent('alchemy-ai-connected')) }
  return (
    <dialog ref={ref} className="modal connect-ai" aria-labelledby="connect-ai-title" onCancel={(e) => e.preventDefault()}>
      <div className="modal-head"><h2 id="connect-ai-title">Connect an AI</h2></div>
      <div className="modal-main">
        <p>Alchemy needs an AI to work. It uses your own subscription; nothing is stored here.</p>
        {!pick
          ? <div className="ai-choices" role="group" aria-label="AI tools">{TOOLS.map(({ id, label, icon }) => <button type="button" key={id} className="ai-choice" onClick={() => { setStatus({}); setPick(id) }}><img src={icon} width={32} height={32} alt="" /><span>{label}</span></button>)}</div>
          : <>
            <button type="button" className="text-link ai-back" onClick={() => setPick(null)}><ArrowLeft size={13} aria-hidden="true" /> Choose another</button>
            <ConnectionsPanel only={[pick]} onStatus={setStatus} />
            {!st && <p className="hint"><LoaderCircle size={14} className="spin" /> Checking…</p>}
          </>}
      </div>
      {pick && <div className="modal-foot"><button type="button" className="button primary" disabled={!ok} onClick={done}>Continue</button></div>}
    </dialog>
  )
}
