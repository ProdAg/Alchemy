'use client'
import Select from './Select'
import { useEffect, useMemo, useState } from 'react'
import { WithColours, Look } from './Look'

export const KINDS = { all: 'All changes', fixed: 'Fixed problems', edit: 'Edits', rename: 'Renames', move: 'Moves', create: 'Created', delete: 'Deleted', resolve: 'Marked fixed', history: 'Undo and restore', push: 'Pushes' }
const keep = { all: () => true, fixed: (e) => e.fixed?.length > 0, history: (e) => ['undo', 'redo', 'restore'].includes(e.kind) }

const when = (at) => new Date(at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function Chips({ ids, byId, onToken }) {
  if (!ids?.length) return null
  return <div className="chips">{ids.slice(0, 8).map((t) => { const k = byId?.get(t); return <button key={t} className="token-link" onClick={() => onToken(t)}>{k && <Look type={k.type} value={k.value} swatch={k.swatch} parts={k.parts} />}{t}</button> })}</div>
}

/** The changes made to this system, newest first. Fixed problems appear here once fixed, not in Problems. */
export default function Log({ system, byId, onToken, onHistory }) {
  const [state, setState] = useState({ entries: null, error: '' })
  const [filter, setFilter] = useState('all')
  const [problem, setProblem] = useState('')
  const go = async (action, index) => setProblem((await onHistory(action, index)) ?? '')
  // Reloaded whenever the system changes, so a change made in the meantime shows at once.
  useEffect(() => {
    let live = true
    fetch('/api/log', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ systemId: system.id }) })
      .then((r) => r.json().then((b) => (r.ok ? b : Promise.reject(new Error(b.error)))))
      .then((b) => live && setState({ entries: b.entries, error: '' }))
      .catch((e) => live && setState({ entries: null, error: e.message === 'Failed to fetch' ? 'The local server is not responding.' : e.message }))
    return () => { live = false }
  }, [system])
  // Keep each entry's place in the log: restoring goes by it.
  const shown = useMemo(() => (state.entries ?? []).map((e, index) => ({ ...e, index })).filter(keep[filter] ?? ((e) => e.kind === filter)).reverse(), [state.entries, filter])
  const head = system.history?.head
  const current = head !== undefined ? [...(state.entries ?? [])].map((e, i) => [e, i]).reverse().find(([e]) => e.head === head || (head === null && e.n === 0))?.[1] : -1
  if (state.error) return <p className="notice" role="alert">{state.error}</p>
  if (!state.entries) return <p className="empty">Loading…</p>
  return (
    <>
      <div className="log-filter">
        <Select className="select" aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value)}>
          {Object.entries(KINDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </Select>
      </div>
      {problem && <p className="notice" role="alert">{problem}</p>}
      {!shown.length ? <p className="empty">{state.entries.length ? 'Nothing matches this filter.' : 'No changes yet.'}</p> : (
        <ul className="list log-list">
          {shown.map((e, i) => (
            <li key={`${e.at}-${i}`}>
              {filter !== 'fixed' && <>
                <div className="log-head"><span className="log-text"><WithColours text={e.text} />{e.index === current && <span className="badge info">now</span>}</span><time dateTime={e.at}>{when(e.at)}</time></div>
                {e.index !== current && (e.head !== undefined || e.n !== undefined) && <button type="button" className="link-quiet" onClick={() => go('restore', e.index)}>Restore to here</button>}
                {e.to !== undefined && e.from !== undefined && <div className="log-change"><WithColours text={e.from || '—'} /> → <WithColours text={e.to} /></div>}
                <Chips ids={e.tokens} byId={byId} onToken={onToken} />
              </>}
              {e.fixed?.map((p, j) => (
                <div key={j} className="log-fixed">
                  <div className="log-head"><span><span className="badge info">fixed</span> <WithColours text={p.text} /></span>{filter === 'fixed' && <time dateTime={e.at}>{when(e.at)}</time>}</div>
                  <Chips ids={p.tokens} byId={byId} onToken={onToken} />
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
