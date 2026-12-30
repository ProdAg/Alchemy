'use client'
import { LoaderCircle } from 'lucide-react'
import { Swatch } from './Tokens'

const KIND = { color: 'Colour', gradient: 'Colour', typography: 'Type', fontFamily: 'Type', fontWeight: 'Type', dimension: 'Size and shape', number: 'Size and shape', shadow: 'Shadow', duration: 'Motion', cubicBezier: 'Motion' }
const ORDER = ['Colour', 'Type', 'Size and shape', 'Shadow', 'Motion', 'Other']
const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`

/** The components page: a menu of every component on the left, the chosen one on the right. */
export function ComponentsView({ components, selected, onOpen, state, onFind, renderDetail }) {
  if (state?.state === 'running') return <p className="working" role="status"><LoaderCircle size={15} className="spin" /> Finding the components. This takes a few minutes; tokens stay editable meanwhile.</p>
  if (!components.length && onFind) return <div className="empty"><p>{state?.state === 'failed' ? `Components weren’t found: ${state.error}` : 'No components listed yet.'}</p><button type="button" className="button" onClick={onFind}>{state?.state === 'failed' ? 'Try again' : 'Find components'}</button></div>
  if (!components.length) return <p className="empty">This import has no components.</p>
  const current = components.find((c) => c.id === selected) ?? components[0]
  return (
    <div className="components-split">
      <nav className="component-nav" aria-label="Components">
        <ul>
          {components.map((c) => (
            <li key={c.id}>
              <button type="button" className="component-row" data-id={c.id} aria-current={c.id === current.id} onClick={() => onOpen(c.id)}>
                <span className="component-name">{c.name}</span>
                <span className="component-count">{c.uses.length}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div className="component-page-wrap">{renderDetail(current)}</div>
    </div>
  )
}

/** One component: what it is, and every token and type style it uses, each a link to the token. */
export function ComponentDetail({ component, byId, onToken, preview }) {
  const groups = new Map()
  for (const u of component.uses) {
    const t = byId.get(u.token)
    const kind = KIND[t?.type] ?? 'Other'
    groups.set(kind, [...(groups.get(kind) ?? []), { ...u, t }])
  }
  // What the component is made of: shown under the preview's tabs, or alone when there is no preview.
  const details = (
    <dl>
      {component.variants.length > 0 && <div className="group-card"><dt>Variants</dt><dd><ul>{component.variants.map((v) => <li key={v.name}>{v.name}: {v.values.length ? v.values.map((x) => <code key={x}>{x}</code>).reduce((a, b) => [a, ', ', b]) : 'none listed'}</li>)}</ul></dd></div>}
      {component.props.length > 0 && <div className="group-card"><dt>Props</dt><dd>{component.props.map((p) => <code key={p} className="prop">{p}</code>)}</dd></div>}
      <div className="group-card"><dt>Uses</dt>
      <dd>
        {component.uses.length === 0 ? 'No tokens.' : ORDER.filter((k) => groups.has(k)).map((k) => (
          <div key={k} className="uses-group">
            <p className="muted">{k} ({groups.get(k).length})</p>
            <ul className="uses-list">{groups.get(k).map((u) => (
              <li key={`${u.token}|${u.where}`}>{u.t && <Swatch value={u.t.swatch} />}<button type="button" className="token-link" onClick={() => onToken(u.token)}>{u.token}</button><span className="where">{u.where}</span></li>
            ))}</ul>
          </div>
        ))}
      </dd></div>
      {component.files.length > 0 && <div className="group-card"><dt>Found at</dt><dd><ul>{component.files.map((f) => <li key={f}><code>{f}</code></li>)}</ul></dd></div>}
    </dl>
  )
  return (
    <section className="component-page" aria-label={component.name}>
      {preview ? preview(details) : <><h3 className="component-title">{component.name}</h3>{component.purpose && <p>{component.purpose}</p>}{details}</>}
    </section>
  )
}
