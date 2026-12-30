'use client'
// A component design proposed in chat (Change 27). Only data until the user opens it in the builder and saves it there.
import { useEffect, useMemo, useState } from 'react'
import { Component } from 'lucide-react'
import { count, normalise } from '../lib/component-spec.mjs'

export function ComponentCard({ source, system, fresh = false }) {
  const read = useMemo(() => { try { return normalise(JSON.parse(source)) } catch { return null } }, [source])
  if (!read) return <div className="notice" role="alert">This component design could not be read.</div>
  const { spec, problems } = read
  const [applied, setApplied] = useState(false)
  const open = typeof window !== 'undefined' ? window.__alchemyBuilder : null // a design is open in the builder
  // A design just written in chat goes straight into an open builder (one undo step); an older one waits for its button.
  useEffect(() => { if (fresh && read && window.__alchemyBuilder) { window.__alchemyBuilder.apply(read.spec); setApplied(true) } }, [])
  const exists = (system?.components ?? []).some((c) => c.name === spec.name)
  return (
    <div className="card change-card">
      <p><Component size={14} aria-hidden="true" /> <strong>{spec.name || 'New component'}</strong>: {count(spec.root)} layers, {spec.states.length} {spec.states.length === 1 ? 'state' : 'states'}{spec.code ? ', with code' : ''}</p>
      {spec.description && <p className="hint">{spec.description}</p>}
      {problems.length > 0 && <p className="hint">{problems[0]}</p>}
      {!open && exists && <p className="hint">{spec.name} already exists. Rename it in the builder.</p>}
      <div className="change-actions">{open && <button type="button" className="button" disabled={applied} onClick={() => { window.__alchemyBuilder?.apply(spec); setApplied(true) }}>{applied ? 'Applied to builder' : 'Apply to builder'}</button>}
        {!open && <button type="button" className="button" disabled={!system?.repo} onClick={() => window.dispatchEvent(new CustomEvent('alchemy-open-builder', { detail: spec }))}>Open in builder</button>}</div>
    </div>
  )
}
