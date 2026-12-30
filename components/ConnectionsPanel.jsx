'use client'
// The services the app works with, each with its status and a way to sign in (Change 32). Used in Settings and in the sign-in window.
// Sign-in is the service's own: its page opens in the browser and the user approves there. The app stores nothing.
import { useCallback, useEffect, useRef, useState } from 'react'
import { LoaderCircle, Check, RefreshCw } from 'lucide-react'
import CodeBoxes from './CodeBoxes'

async function call(body) {
  const res = await fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({ error: 'The server sent an unreadable reply.' }))
  if (!res.ok) throw new Error(data.error)
  return data
}
const GROUPS = [['ai', 'AI'], ['github', 'GitHub'], ['hosting', 'Hosting'], ['npm', 'npm']]

/** `only`: ids to show (the sign-in window); `onStatus(map)`: every status change. */
export default function ConnectionsPanel({ only, onStatus }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState({}) // id -> 'install' | 'login' | 'git'
  const [login, setLogin] = useState({}) // id -> { url, code }
  const [note, setNote] = useState({}) // id -> text
  const [showAll, setShowAll] = useState({}) // group -> true: show the other choices even though one is signed in
  const poll = useRef({})
  const load = useCallback(() => call({ action: 'connections-status' }).then((d) => { setData(d); setError(''); onStatus?.(Object.fromEntries(d.status.map((s) => [s.id, s]))) }).catch((e) => setError(e.message)), [onStatus])
  useEffect(() => { load(); return () => Object.values(poll.current).forEach(clearInterval) }, [load])
  const say = (id, text) => setNote((n) => ({ ...n, [id]: text }))
  const stopPoll = (id) => { clearInterval(poll.current[id]); delete poll.current[id] }
  const patch = (st) => setData((d) => { const next = d && { ...d, status: d.status.map((s) => (s.id === st.id ? st : s)) }; if (next) onStatus?.(Object.fromEntries(next.status.map((s) => [s.id, s]))); return next })

  async function connect(id, scope = false) {
    setBusy((b) => ({ ...b, [id]: 'login' })); say(id, '')
    try {
      const was = await call({ action: 'connection-connect', service: id }) // lifts a disconnect; the tool may already be signed in
      if (was.state === 'connected' && !scope) { patch(was); setBusy((b) => ({ ...b, [id]: '' })); return }
      const r = await call({ action: 'connection-login', service: id, scope })
      if (r.error) { say(id, r.error); setBusy((b) => ({ ...b, [id]: '' })); return }
      setLogin((l) => ({ ...l, [id]: { url: r.url, code: r.code } }))
      poll.current[id] = setInterval(() => call({ action: 'connection-status', service: id }).then((st) => { if (st.state === 'connected' && !st.scopeMissing) { stopPoll(id); patch(st); setLogin((l) => ({ ...l, [id]: null })); setBusy((b) => ({ ...b, [id]: '' })) } }).catch(() => {}), 2000)
    } catch (e) { say(id, e.message); setBusy((b) => ({ ...b, [id]: '' })) }
  }
  async function cancel(id) { stopPoll(id); await call({ action: 'connection-login-cancel', service: id }).catch(() => {}); setLogin((l) => ({ ...l, [id]: null })); setBusy((b) => ({ ...b, [id]: '' })) }
  async function install(id) {
    setBusy((b) => ({ ...b, [id]: 'install' })); say(id, '')
    try { const r = await call({ action: 'connection-install', service: id }); if (!r.ok) say(id, r.error); await load() } catch (e) { say(id, e.message) }
    setBusy((b) => ({ ...b, [id]: '' }))
  }
  // Disconnect only stops the app using the service. The sign-in in the tool itself is left alone, so Connect brings it back at once.
  async function disconnect(id) {
    setBusy((b) => ({ ...b, [id]: 'out' })); say(id, '')
    try { await call({ action: 'connection-disconnect', service: id }); await load() } catch (e) { say(id, e.message) }
    setBusy((b) => ({ ...b, [id]: '' }))
  }
  async function gitUse(on) {
    setBusy((b) => ({ ...b, github: 'git' })); say('github', '')
    try { const r = await call({ action: 'connection-git-use', on }); if (!r.ok) say('github', r.error || 'It failed.'); await load() } catch (e) { say('github', e.message) }
    setBusy((b) => ({ ...b, github: '' }))
  }
  async function useAi(tool) { try { await call({ action: 'ai-select', tool }); await load() } catch (e) { setError(e.message) } }

  if (error && !data) return <p className="notice" role="alert">{error}</p>
  if (!data) return <p className="hint"><LoaderCircle size={14} className="spin" /> Checking connections…</p>
  const statusOf = (id) => data.status.find((s) => s.id === id)
  // A group of alternatives (AI tools, hosts): none signed in shows all; one signed in shows only it (the AI in use if it is signed in), with a link to the others.
  const ALT = ['ai', 'hosting']
  const shownOf = (g) => {
    const on = data.services.filter((s) => s.group === g && statusOf(s.id)?.state === 'connected')
    return showAll[g] || !on.length ? null : (on.find((s) => s.id === data.ai) ?? on[0]).id
  }
  const only1 = Object.fromEntries(ALT.map((g) => [g, shownOf(g)]))
  const rows = data.services.filter((s) => (!only || only.includes(s.id)) && !(ALT.includes(s.group) && only1[s.group] && s.id !== only1[s.group]))
  return (
    <div className="connections">
      {GROUPS.map(([g, title]) => {
        const list = rows.filter((s) => s.group === g)
        if (!list.length) return null
        return <section key={g} aria-label={title}>
          {!only && <h4>{title}</h4>}
          {list.map((s) => {
            const st = statusOf(s.id), lg = login[s.id], b = busy[s.id]
            const inUse = g === 'ai' && data.ai === s.id, lim = data.aiLimits?.[s.id]
            return <div className="setting" key={s.id}>
              <div>
                <strong>{s.label}</strong>{inUse && <span className="hint"> · in use</span>}
                <p>{st?.state === 'connected' ? <><Check size={13} aria-hidden="true" /> Connected{st.user ? ` as ${st.user}` : ''}</>
                  : st?.state === 'unchecked' ? 'Installed. Its sign-in can’t be checked from here.'
                  : st?.state === 'missing' ? 'Not installed.' : st?.state === 'disconnected' ? 'Disconnected from the app.' : 'Not connected.'}</p>
                {st?.state === 'connected' && st.scopeMissing && !lg && <p className="notice" role="status">Needs one more permission ({st.scopeMissing}) to upload workflow files. <button type="button" className="text-link" disabled={!!b} onClick={() => connect(s.id, true)}>Add permission</button></p>}
                {s.id === 'github' && st?.state === 'connected' && <label className="import-switch" title="Git uses this GitHub sign-in for pushes. Changes git’s settings on this Mac; remembered by git"><input type="checkbox" role="switch" checked={!!data.gitPushes} disabled={!!b} onChange={(e) => gitUse(e.target.checked)} /><span className="track" aria-hidden="true" /><span>Use for pushes</span></label>}
                {st?.state === 'connected' && ALT.includes(g) && !only && (only1[g] === s.id
                  ? <p><button type="button" className="text-link" onClick={() => setShowAll((x) => ({ ...x, [g]: true }))}>{g === 'ai' ? 'Change AI' : 'Change host'}</button></p>
                  : showAll[g] ? <p><button type="button" className="text-link" onClick={() => setShowAll((x) => ({ ...x, [g]: false }))}>Show only this one</button></p> : null)}
                {st?.state === 'missing' && (s.installCommand ? <p className="hint">In Terminal run: <code>{s.installCommand}</code></p> : s.installDocs ? <p className="hint">Install it from <a href={s.installDocs} target="_blank" rel="noopener noreferrer">{s.installDocs.replace('https://', '')}</a></p> : null)}
                {g === 'ai' && lim && !lim.verified && <p className="hint">Not verified yet. {lim.limits}</p>}
                {s.note && st?.state === 'unchecked' && <p className="hint">{s.note}</p>}
                {lg && <div className="hint"><p>Approve in your browser{lg.code ? ' and enter this code' : ''}. This continues by itself. {lg.url && <a href={lg.url} target="_blank" rel="noopener noreferrer">Open the page</a>}</p>{lg.code && <CodeBoxes code={lg.code} />}</div>}
                {note[s.id] && <p className="notice" role="status">{note[s.id]}</p>}
              </div>
              <div className="row-actions">
                {st?.state === 'missing' && s.installNpm && <button type="button" className="button" disabled={!!b} onClick={() => install(s.id)}>{b === 'install' ? 'Installing…' : 'Install'}</button>}
                {st && st.state !== 'missing' && st.state !== 'connected' && !lg && <button type="button" className="button primary" disabled={!!b} onClick={() => connect(s.id)}>{b === 'login' ? 'Opening…' : 'Connect'}</button>}
                {lg && <button type="button" className="button" onClick={() => cancel(s.id)}>Cancel</button>}
                {st?.state === 'connected' && <button type="button" className="button" disabled={!!b} onClick={() => disconnect(s.id)} title="The app stops using it. Your sign-in in the tool itself stays">{b === 'out' ? 'Disconnecting…' : 'Disconnect'}</button>}
                {g === 'ai' && !inUse && st && st.state !== 'missing' && st.state !== 'disconnected' && <button type="button" className="button" onClick={() => useAi(s.id)}>Use this AI</button>}
              </div>
            </div>
          })}
        </section>
      })}
      {!only && <p><button type="button" className="button" onClick={load}><RefreshCw size={13} aria-hidden="true" /> Refresh</button></p>}
    </div>
  )
}
