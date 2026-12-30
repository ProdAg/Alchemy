'use client'
import { useEffect, useState } from 'react'
import { describeEdit, parseCodeProposal } from '../lib/code-proposals.mjs'

const post = (body) => fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.error); return d })

/** Chat's proposed changes to component code: the lines out and in, checked against the files now, applied only on the button. */
export function CodeCard({ source, system, done, onDone, onApplied, onInspect }) {
  const { edits, error } = parseCodeProposal(source)
  const [rows, setRows] = useState(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  useEffect(() => {
    if (!edits || done || !system?.repo) return
    let stale = false
    post({ action: 'code-check', id: system.id, edits }).then((d) => !stale && setRows(d.rows)).catch((e) => !stale && setRows(edits.map(() => ({ ok: false, error: e.message }))))
    return () => { stale = true }
  }, [source, system, done])

  if (error) return <div className="change-card"><p className="notice">{error} Nothing was changed.</p></div>
  if (!system?.repo) return <div className="change-card"><p className="notice">Code changes need a system imported as code.</p></div>
  const ready = rows?.length === edits.length && rows.every((r) => r.ok)
  const files = [...new Set(edits.map((e) => e.file))]

  async function apply() {
    setBusy(true); setFailure('')
    try { const d = await post({ action: 'code-apply', id: system.id, edits }); onApplied?.(system.id, d.system); onDone({ status: 'applied', results: {}, changed: d.changed }) } catch (e) { setFailure(e.message) }
    setBusy(false)
  }

  return (
    <section className="change-card code-card" aria-label={`Proposed code changes to ${system.name}`}>
      <p className="change-title"><strong>{edits.length} proposed code change{edits.length > 1 ? 's' : ''}</strong> in {files.length} file{files.length > 1 ? 's' : ''}</p>
      {edits.map((e, i) => {
        const row = rows?.[i]
        return (
          <div className="code-edit" key={i}>
            <code className="code-file">{e.file}</code>
            {onInspect && <button type="button" className="token-link" onClick={() => onInspect(system.id, e)}>Show in component</button>}
            <pre className="diff"><code>{e.find.split('\n').map((l, n) => <span className="del" key={`d${n}`}>{`- ${l}\n`}</span>)}{e.replace.split('\n').map((l, n) => <span className="add" key={`a${n}`}>{`+ ${l}\n`}</span>)}</code></pre>
            {!done && row && !row.ok && <span className="change-error">Can’t be applied: {row.error}</span>}
          </div>
        )
      })}
      <p className="change-note">Not checked by a build. Check it in the Storybook preview; Undo reverts it.</p>
      {failure && <p className="change-error" role="alert">{failure}</p>}
      {done
        ? <p className="change-status" role="status">{done.status === 'dismissed' ? 'Dismissed. Nothing was changed.' : `Applied to ${done.changed} file${done.changed === 1 ? '' : 's'}.`}</p>
        : <div className="change-actions">
            <button type="button" className="button" disabled={busy} onClick={() => onDone({ status: 'dismissed', results: {} })}>Dismiss</button>
            <button type="button" className="button primary" disabled={busy || !ready} onClick={apply}>{busy ? 'Applying…' : 'Apply'}</button>
          </div>}
    </section>
  )
}
