'use client'
import { useEffect, useState } from 'react'
import { Upload, LoaderCircle, Check, X, Circle } from 'lucide-react'
import { parseProposal, asEdit, describe, hasValue } from '../lib/proposals.mjs'

/** Changes proposed in a chat reply. Nothing is saved until Apply; each change then goes through the drawer's own save. */
export function ChangeCard({ source, system, done, onDone, onApply }) {
  const { changes, error } = parseProposal(source)
  const [unticked, setUnticked] = useState(() => new Set())
  const [rows, setRows] = useState(null)
  const [busy, setBusy] = useState(false)
  const [checking, setChecking] = useState(true)
  const [applied, setApplied] = useState(0)
  const [now, setNow] = useState(null) // the change being saved
  const [live, setLive] = useState({}) // what each change came to, as they finish
  const chosen = (changes ?? []).map((c, i) => i).filter((i) => !unticked.has(i))

  // Ask what the ticked changes would do now; asked again whenever the data or the ticks change.
  useEffect(() => {
    if (!changes || done || busy || !system) return
    let stale = false
    setChecking(true)
    fetch('/api/edit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ systemId: system.id, check: chosen.map((i) => asEdit(changes[i])) }) })
      .then(async (r) => { const body = await r.json(); if (!r.ok) throw new Error(body.error); return body.rows })
      .then((list) => { if (!stale) { setRows(new Map(chosen.map((i, n) => [i, list[n]]))); setChecking(false) } })
      .catch((e) => { if (!stale) setRows(new Map(chosen.map((i) => [i, { ok: false, error: e.message === 'Failed to fetch' ? 'The local server is not responding.' : e.message }]))); setChecking(false) })
    return () => { stale = true }
  }, [source, system, unticked, done, busy])

  if (error) return <div className="change-card"><p className="notice">{error} Nothing was changed.</p><pre><code>{source}</code></pre></div>
  if (!system) return <div className="change-card"><p className="notice">The system these changes were for is no longer here.</p></div>
  const usable = chosen.filter((i) => rows?.get(i)?.ok && !rows.get(i).unchanged)

  async function apply() {
    setBusy(true)
    setApplied(0)
    setLive({})
    const results = {}
    // One at a time, in order: a later change can depend on an earlier one.
    for (const i of chosen) {
      if (rows.get(i)?.unchanged) { results[i] = 'Already like this'; setLive((l) => ({ ...l, [i]: results[i] })); continue }
      // One already shown as refused is not sent: the button counts only what will be saved.
      if (!rows.get(i)?.ok) { results[i] = `Not saved: ${rows.get(i)?.error}`; setLive((l) => ({ ...l, [i]: results[i] })); continue }
      setNow(i)
      const failed = await onApply(system.id, asEdit(changes[i]))
      results[i] = failed ? `Not saved: ${failed}` : 'Applied'
      setApplied((n) => n + 1)
      setLive((l) => ({ ...l, [i]: results[i] }))
    }
    setNow(null)
    onDone({ status: 'applied', results })
    setBusy(false)
  }

  return (
    <section className="change-card" aria-label={`Proposed changes to ${system.name}`}>
      <p className="change-title"><strong>{changes.length} proposed change{changes.length > 1 ? 's' : ''}</strong> to {system.name}</p>
      <ul>
        {changes.map((c, i) => {
          const row = rows?.get(i)
          const result = done?.results?.[i]
          return (
            <li key={i}>
              <label>
                {(busy || done) && (done ? result !== undefined : !unticked.has(i))
                  ? <Status result={done ? result : live[i]} running={now === i} />
                  : !done && <input type="checkbox" checked={!unticked.has(i)} disabled={busy}
                    onChange={(e) => setUnticked((s) => { const next = new Set(s); if (e.target.checked) next.delete(i); else next.add(i); return next })} />}
                <span>
                  <code>{c.target}</code> <span className="change-kind">{describe(c)}</span>
                  {c.field === 'add' && (c.section || c.group) && <span className="change-note">In {[c.section, c.group].filter(Boolean).join(' › ')}</span>}
                  {hasValue(c) && <span className="change-to">{!done && row?.ok && c.field !== 'add' && <><code>{row.from || 'none'}</code> → </>}{(done || !row?.ok) && c.field !== 'add' ? 'to ' : ''}<code>{c.value}</code></span>}
                  {!done && row && !row.ok && <span className="change-error">Can’t be applied: {row.error}</span>}
                  {!done && row?.unchanged && <span className="change-note">Already like this</span>}
                  {!done && row?.ok && !row.unchanged && <span className="change-note change-affects">{row.affects === 0 ? 'No other tokens affected' : `Affects ${row.affects} other token${row.affects === 1 ? '' : 's'}`}</span>}
                  {done?.status === 'applied' && <span className={result?.startsWith('Not saved') ? 'change-error' : 'change-note'}>{result ?? 'Not applied (unticked)'}</span>}
                </span>
              </label>
            </li>
          )
        })}
      </ul>
      {!done && !busy && checking && <p className="working" role="status"><LoaderCircle size={15} className="spin" /> Checking the changes…</p>}
      {done
        ? <p className="change-status" role="status">{done.status === 'dismissed' ? 'Dismissed. Nothing was changed.' : `${Object.values(done.results).filter((r) => r === 'Applied').length} of ${changes.length} applied.`}</p>
        : <div className="change-actions">
            <button type="button" className="button" disabled={busy} onClick={() => onDone({ status: 'dismissed', results: {} })}>Dismiss</button>
            <button type="button" className="button primary" disabled={busy || checking || !usable.length} onClick={apply}>{busy ? `Applying ${applied} of ${usable.length}…` : checking ? 'Checking…' : `Apply ${usable.length} change${usable.length === 1 ? '' : 's'}`}</button>
          </div>}
    </section>
  )
}

/** Where one change stands while the card applies them in order, and after. */
function Status({ result, running }) {
  if (running) return <LoaderCircle size={16} className="spin change-state" role="img" aria-label="Applying" />
  if (result === undefined) return <Circle size={16} className="change-state wait" role="img" aria-label="Waiting" />
  return result.startsWith('Not saved') ? <X size={16} className="change-state bad" role="img" aria-label="Not saved" /> : <Check size={16} className="change-state ok" role="img" aria-label="Done" />
}

/** Chat can't push. This opens the usual pop-up, where the user checks and confirms. */
export function PushOffer({ system, onOpen }) {
  if (!system) return null
  return (
    <section className="change-card">
      <p className="change-title">Push <strong>{system.name}</strong> to code. You’ll see the files and warnings first.</p>
      <div className="change-actions"><button type="button" className="button primary" aria-haspopup="dialog" onClick={() => onOpen(system.id)}><Upload size={14} /> Open Push to code</button></div>
    </section>
  )
}
