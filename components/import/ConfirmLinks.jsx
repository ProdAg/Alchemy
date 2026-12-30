'use client'
import Select from '../Select'
import { useState } from 'react'

const KINDS = [['system', 'Website with a design system'], ['none', 'Website with no design system'], ['repo', 'Code repository'], ['skip', 'Don’t import this link']]
const kindsFor = (source) => KINDS.filter(([v]) => v === 'skip' || (source.type === 'repo') === (v === 'repo'))

/** The user says what each link is before anything is read in full. */
export default function ConfirmLinks({ job, onConfirm, busy, before }) {
  const [kinds, setKinds] = useState(() => Object.fromEntries(job.sources.filter((s) => !s.error).map((s) => [s.id, s.suggested])))
  const usable = Object.values(kinds).some((k) => k !== 'skip')
  return (
    <section>
      <ul className="import-sources">
        {job.sources.map((s) => (
          <li key={s.id}>
            <p className="source-name"><strong>{s.title || s.url}</strong><code>{s.url}</code></p>
            {s.error
              ? <p className="notice">This link can’t be read and will be left out: {s.error}</p>
              : <div className="source-pick">
                  <Select className="select" title={`Suggested: ${KINDS.find((k) => k[0] === s.suggested)?.[1].toLowerCase()}. ${s.why ?? ''}`} aria-label={`What is ${s.url}`} value={kinds[s.id]} onChange={(e) => setKinds({ ...kinds, [s.id]: e.target.value })}>
                    {kindsFor(s).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                  </Select>
                </div>}
          </li>
        ))}
      </ul>
      <div className="import-actions">{before}<button type="button" className="button primary" disabled={!usable || busy} onClick={() => onConfirm(kinds)}>Start the import</button></div>
    </section>
  )
}
