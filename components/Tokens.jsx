'use client'
import { memo, useState } from 'react'
import { ChevronDown, Link2 } from 'lucide-react'
import { layout } from '../lib/view.mjs'

export function Swatch({ value }) {
  return value ? <span className="swatch" style={{ '--c': value }} aria-hidden="true" /> : <span />
}

/** The link button in a token field. It shows on hover or keyboard focus. */
export function LinkButton({ id, onLink }) {
  return <button type="button" className="link-btn" aria-label={`Link ${id} to another token`} title="Link to a token" onClick={(e) => onLink(id, e.currentTarget.getBoundingClientRect())}><Link2 size={14} /></button>
}

function Row({ token, label, selected, onSelect, onLink, labels }) {
  const bad = token.status === 'broken' || token.status === 'circular'
  const linked = token.refs.length > 0
  // The name of the token it points to comes first, even when two values look the same.
  // A text style or a colour mix is more than the one token it may point to, so it is shown whole.
  const calculated = token.type === 'typography' || /^color-mix\([^]*\{/.test(token.written)
  const main = linked ? (token.refs.length === 1 && !token.formula && !calculated ? token.refs[0] : token.written) : token.value || token.written
  return (
    <div className="token" data-id={token.id} aria-current={selected}>
    <button type="button" className="token-open" onClick={() => onSelect(token.id)} title={token.id}>
      <span className="name">{label}</span>
      <Swatch value={token.swatch} />
      <span className={`value${linked ? ' ref' : ''}${bad ? ' bad' : ''}`}>
        <span className="text">{token.unset ? 'Not set in this theme' : token.status === 'theme-only' ? 'Only set in a theme' : main}</span>
        {!bad && linked && <span className="resolved">{token.value}</span>}
        <span className="end">
          {bad && <span className="badge danger">{token.status}</span>}
          {/* How it was found: shown only while looking at low confidence. */}
          {labels && token.origin && <span className="badge origin">{token.origin}</span>}
          {token.confidence === 'low' && <span className="badge warn">low</span>}
        </span>
      </span>
    </button>
    {!token.locked && <LinkButton id={token.id} onLink={onLink} />}
    </div>
  )
}

/** Consecutive tokens share one grid so their names and values line up. */
function Items({ items, selected, selectedGroup, onSelect, onLink, onGroup, labels }) {
  const blocks = []
  for (const item of items) {
    if (item.items) blocks.push(item)
    else if (blocks.at(-1)?.rows) blocks.at(-1).rows.push(item)
    else blocks.push({ rows: [item] })
  }
  return blocks.map((b) => b.rows
    ? <div className="rows" key={b.rows[0].token.id}>{b.rows.map((r) => <Row key={r.token.id} {...r} selected={r.token.id === selected} onSelect={onSelect} onLink={onLink} labels={labels} />)}</div>
    : <Group key={`group ${b.name}`} group={b} selected={selected} selectedGroup={selectedGroup} onSelect={onSelect} onLink={onLink} onGroup={onGroup} labels={labels} />)
}

function Group({ group, top, selected, selectedGroup, onSelect, onLink, onGroup, labels }) {
  const [open, setOpen] = useState(true)
  return (
    <details className={top ? 'set' : 'set nested'} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      {/* Only the arrow opens and closes the group; its name opens the details. */}
      <summary tabIndex={-1} onClick={(e) => e.preventDefault()}>
        <button type="button" className="twist" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${group.name}`} onClick={() => setOpen((o) => !o)}><ChevronDown size={top ? 14 : 12} /></button>
        {group.path
          ? <button type="button" className="group-name" data-group={group.path} aria-current={group.path === selectedGroup} onClick={() => onGroup(group.path)}>{group.name}</button>
          : <span className="group-name plain" title="These names have no group part">{group.name}</span>}
      </summary>
      <div className="set-body"><Items items={group.items} selected={selected} selectedGroup={selectedGroup} onSelect={onSelect} onLink={onLink} onGroup={onGroup} labels={labels} /></div>
    </details>
  )
}

function Tokens({ tokens, all, selected, selectedGroup, selectedSection, onSelect, onLink, onGroup, onSection, labels }) {
  if (!tokens.length) return <p className="empty">No tokens match. Clear the search or change the filter.</p>
  return (
    <div className="board">
      {layout(tokens, all).map((s) => (
        <section className="tier" key={s.name} aria-label={s.name}>
          <div className="tier-head"><h2><button type="button" className="tier-title" data-section={s.name} aria-current={s.name === selectedSection} onClick={() => onSection(s.name)}>{s.name}<span className="badge">{s.count}</span></button></h2></div>
          <div className="columns">
            {s.columns.map((sets) => (
              <div className="column" key={sets[0].name}>
                {sets.map((g) => <Group key={g.name} group={g} top selected={selected} selectedGroup={selectedGroup} onSelect={onSelect} onLink={onLink} onGroup={onGroup} labels={labels} />)}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

export default memo(Tokens)
