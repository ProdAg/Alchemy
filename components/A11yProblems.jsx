'use client'
import { useA11y } from '../lib/a11y-store'

const COLOUR = { critical: 'danger', serious: 'danger', moderate: 'warn', minor: 'warn' }

/** The components of the system with accessibility problems (what their last check found), each opening its component. */
export default function A11yProblems({ system, onOpen }) {
  const all = useA11y(system.id)
  const names = new Set((system.components ?? []).map((c) => c.name))
  const rows = Object.entries(all).filter(([name, v]) => names.has(name) && v.issues?.length)
  if (!rows.length) return null
  return (
    <section className="a11y-problems" aria-label="Accessibility problems">
      <h3>Accessibility</h3>
      <p className="hint">Found by the automatic check in each component’s preview. Open a component’s Accessibility tab to fix them.</p>
      <ul className="plain">
        {rows.map(([name, v]) => (
          <li key={name}>
            <button type="button" className="token-link" onClick={() => onOpen((system.components ?? []).find((c) => c.name === name)?.id)}>{name}</button>
            <span className="muted"> {v.issues.length} {v.issues.length === 1 ? 'problem' : 'problems'}</span>
            <ul>{v.issues.map((x) => <li key={x.id}><span className={`badge ${COLOUR[x.impact] ?? 'warn'}`}>{x.impact}</span> {x.help} <span className="muted">({x.count})</span></li>)}</ul>
          </li>
        ))}
      </ul>
    </section>
  )
}
