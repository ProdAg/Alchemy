'use client'
import { useCallback, useEffect, useState } from 'react'
import { ArrowDownToLine, LoaderCircle } from 'lucide-react'

async function call(body) {
  const res = await fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({ error: 'The server sent an unreadable reply.' }))
  if (!res.ok) throw new Error(data.error)
  return data
}

/** "3 new on GitHub": developers' pushes, checked on open, on return to the window and every three minutes. One click brings them in (fast-forward only). */
export default function GitHubUpdate({ system, disabled }) {
  const [state, setState] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const check = useCallback(() => call({ action: 'remote-state', id: system.id }).then((s) => setState(s)).catch(() => {}), [system.id])
  useEffect(() => {
    setState(null); setError(''); check()
    const t = setInterval(() => { if (document.visibilityState === 'visible') check() }, 180000)
    const v = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', v)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', v) }
  }, [check])
  if (!state?.behind) return error ? <span className="push-note" role="alert">{error} <button type="button" className="link-btn" onClick={() => setError('')}>Dismiss</button></span> : null
  const n = state.behind
  const go = async () => { setBusy(true); setError(''); try { await call({ action: 'update-from-github', id: system.id }); await check() } catch (e) { setError(e.message) } finally { setBusy(false) } }
  return (
    <>
      <button type="button" className="push-btn" onClick={go} disabled={busy || disabled} title={`${state.incoming.slice(0, 8).join(', ')}${state.incoming.length > 8 ? ' and more' : ''}`}>
        {busy ? <LoaderCircle size={15} className="spin" /> : <ArrowDownToLine size={15} />}{busy ? 'Updating…' : `${n} new on GitHub`}
      </button>
      {error && <span className="push-note" role="alert">{error} <button type="button" className="link-btn" onClick={() => setError('')}>Dismiss</button></span>}
    </>
  )
}
