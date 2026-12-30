'use client'
import { useMemo, useState } from 'react'
import { fixesIn, missingPart, withoutPart, startFor, suggestFor, referenceTo } from '../lib/view.mjs'
import LinkPicker from './LinkPicker'

/** Create it: makes the token at once with the value suggested from similar tokens; its own page opens to change it. */
export function CreateIt({ name, start, byId, busy, onCreate }) {
  const suggestion = useMemo(() => suggestFor(name, start, byId), [name, start, byId])
  return <button type="button" className="button" disabled={busy} title={suggestion.why} onClick={() => onCreate(suggestion.type, suggestion.value)}>Create it</button>
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

function Group({ group, system, byId, onEdit, onToken }) {
  const { name, users } = group
  const [off, setOff] = useState(() => new Set())
  const [state, setState] = useState({ busy: false, error: '' })
  const [picking, setPicking] = useState(null)
  const chosen = users.filter((u) => !off.has(u.id))
  const start = users[0].type === 'typography' && users[0].part ? startFor(users[0].input, users[0].part) : null
  const removable = chosen.length > 0 && chosen.every((u) => u.part && u.type === 'typography' && withoutPart(u.input, u.part) !== u.input)
  async function run(texts, tokenId, field = 'value', extra = {}) {
    setState({ busy: true, error: '' })
    for (const [id, text] of texts) {
      const message = await onEdit({ tokenId: id ?? tokenId, field, text, theme: '', quiet: true, ...extra })
      if (message) return setState({ busy: false, error: `${id ?? tokenId}: ${message}` })
    }
    setState({ busy: false, error: '' })
  }
  const all = chosen.length === users.length
  return (
    <div className="fix-card">
      <p><code className="missing">{name}</code> doesn’t exist. {plural(users.length, 'token uses', 'tokens use')} it.</p>
      <ul>
        {users.map((u) => (
          <li key={u.id}>
            <label><input type="checkbox" checked={!off.has(u.id)} onChange={(e) => setOff((o) => { const n = new Set(o); if (e.target.checked) n.delete(u.id); else n.add(u.id); return n })} />
              <button type="button" className="token-link" onClick={() => onToken(u.id)}>{u.id}</button></label>
          </li>
        ))}
      </ul>
      <div className="fix-actions">
        {start && <CreateIt name={name} start={start} byId={byId} busy={state.busy} onCreate={(type, value) => run([[name, value]], name, 'add', { type })} />}
        <button type="button" className="button" disabled={state.busy || !chosen.length} onClick={(e) => setPicking(e.currentTarget.getBoundingClientRect())}>Choose another token{all ? '' : ` for ${chosen.length}`}</button>
        {removable && <button type="button" className="button" disabled={state.busy} onClick={() => run(chosen.map((u) => [u.id, withoutPart(u.input, u.part)]))}>{all ? (users.length > 1 ? `Remove from all ${users.length}` : 'Remove it') : `Remove from ${chosen.length} selected`}</button>}
        {state.error && <span className="change-error" role="alert">{state.error}</span>}
      </div>
      {picking && chosen.length > 0 && (
        <LinkPicker token={byId.get(chosen[0].id)} tokens={system.tokens} byId={byId} theme="" anchor={picking} onClose={() => setPicking(null)}
          onPick={(id) => { setPicking(null); run(chosen.map((u) => [u.id, u.input.replace(u.part, referenceTo(id, system.css))])) }} />
      )}
    </div>
  )
}

export default function Fixes({ system, byId, onEdit, onToken }) {
  const { groups, unreadable } = useMemo(() => fixesIn(system, byId), [system, byId])
  if (!groups.length && !unreadable.length) return null
  return (
    <div className="fixes">
      {groups.map((g) => <Group key={g.name} group={g} system={system} byId={byId} onEdit={onEdit} onToken={onToken} />)}
      {unreadable.length > 0 && (
        <div className="fix-card">
          <p><strong>{plural(unreadable.length, 'token has a value', 'tokens have values')} that can’t be read.</strong> Open one to fix it.</p>
          <ul>{unreadable.map((id) => <li key={id}><button type="button" className="token-link" onClick={() => onToken(id)}>{id}</button></li>)}</ul>
        </div>
      )}
    </div>
  )
}
