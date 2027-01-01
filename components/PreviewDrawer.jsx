'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { X, RotateCw, LoaderCircle, Square } from 'lucide-react'
import { RiskModal, useRun, editsHash, tokenSig } from './Preview'
import { useResize } from './useResize'
import { nextLayer } from './Drawer'

const SIDES = [['published', 'Published'], ['local', 'Local']]

const post = (body) => fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json())

/** Level 2: the page built from the system's real components, drawn by that copy's own Storybook server. */
function Real({ system, side, round }) {
  const rid = side === 'published' ? `${system.id}~published` : system.id
  const { run, poll, stop } = useRun(rid, true, { coffee: true })
  const [page, setPage] = useState({ state: 'writing', missing: [] })
  const [setup, setSetup] = useState(false)
  const [again, setAgain] = useState(0)
  useEffect(() => {
    let live = true, t
    const tick = () => post({ action: 'coffee-page', id: system.id }).then((p) => {
      if (!live) return
      setPage(p.error && !p.state ? { state: 'failed', error: p.error, missing: [] } : p)
      if (p.state === 'writing') t = setTimeout(tick, 3000)
    }).catch(() => live && setPage({ state: 'failed', error: 'The app didn’t answer.', missing: [] }))
    tick()
    return () => { live = false; clearTimeout(t) }
  }, [system.id, again])
  const starting = run.state === 'installing' || run.state === 'starting'
  const src = run.state === 'running' && run.coffee && page.state === 'ready' ? `http://127.0.0.1:${run.port}${run.coffee}` : null
  // Edited token values reach the page as a stylesheet, as in the Components preview: the built packages only change when they are built again.
  const frame = useRef(null)
  const sendEdits = () => { if (run.port) frame.current?.contentWindow?.postMessage({ alchemy: 'overrides', css: run.overrides ?? '' }, `http://127.0.0.1:${run.port}`) }
  useEffect(sendEdits, [run.overrides, run.port, round]) // eslint-disable-line react-hooks/exhaustive-deps
  // The page says which edits it has drawn. Until that matches what was saved it is covered, never shown with old values. A page that never answers is shown after 10 s.
  const [applied, setApplied] = useState(null), [gaveUp, setGaveUp] = useState(false)
  const expected = editsHash(run.overrides ?? '')
  useEffect(() => {
    const on = (e) => { if (e.source === frame.current?.contentWindow && e.origin === `http://127.0.0.1:${run.port}` && e.data?.alchemy === 'editsApplied' && Number.isFinite(e.data.h)) setApplied(e.data.h) }
    window.addEventListener('message', on); return () => window.removeEventListener('message', on)
  }, [run.port])
  useEffect(() => { setApplied(null) }, [src, round])
  useEffect(() => { setGaveUp(false); const t = setTimeout(() => setGaveUp(true), 10000); return () => clearTimeout(t) }, [expected, src, round])
  const sig = useMemo(() => tokenSig(system), [system?.tokens]) // eslint-disable-line react-hooks/exhaustive-deps
  const [settled, setSettled] = useState(true), sigSeen = useRef(sig)
  useEffect(() => { if (sigSeen.current === sig) return; sigSeen.current = sig; setSettled(false); Promise.resolve(poll()).catch(() => {}).finally(() => setSettled(true)) }, [sig]) // eslint-disable-line react-hooks/exhaustive-deps
  const lagging = !!src && (!settled || (applied !== expected && !gaveUp))
  return (
    <div className="pd-body">
      {src && lagging && <div className="pd-cover" role="status"><LoaderCircle size={20} className="spin" /> <span>Updating preview</span></div>}
      {src && <iframe ref={frame} onLoad={() => { setApplied(null); sendEdits() }} key={`${src}-${round}`} className="pd-frame" title={`${system.name}, ${side}, components`} sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer" src={src} />}
      {!src && !(setup && side === 'published') && (
        <div className="pd-state">
          {page.state === 'failed' && <><p>{page.error || 'The page couldn’t be written.'}</p><button type="button" className="button" onClick={() => setAgain((n) => n + 1)}>Try again</button></>}
          {page.state !== 'failed' && (starting || page.state === 'writing') && <p><LoaderCircle size={15} className="spin" /> {page.state === 'writing' ? 'Writing the page from the components…' : run.step ?? 'Starting preview…'}</p>}
          {page.state !== 'failed' && run.loading && !starting && <p><LoaderCircle size={15} className="spin" /> Loading…</p>}
          {page.state !== 'failed' && !run.loading && !starting && ['off', 'stopped', 'failed'].includes(run.state) && <>
            <p>{run.state === 'failed' ? run.error : side === 'published' ? 'Starts a preview of the last pushed copy, beside the local one.' : 'Starts a preview of this system to draw its components.'}</p>
            <button type="button" className="button primary" onClick={() => setSetup(true)}>Set up preview</button>
          </>}
        </div>
      )}
      {src && <div className="pd-foot">{page.missing?.length ? <span>Not on the page: {page.missing.join(', ')}. </span> : null}<button type="button" className="link-quiet" onClick={stop}><Square size={11} /> Stop preview</button></div>}
      {setup && <RiskModal inline={side === 'published'} system={{ ...system, id: rid }} onClose={() => setSetup(false)} onStarted={() => { setSetup(false); poll() }} />}
    </div>
  )
}

/**
 * A coffee shop website built from the system (Change 22). Published is the last pushed commit, Local the files as they are now,
 * unpushed changes included.
 */
export default function PreviewDrawer({ system, onClose }) {
  const [layer] = useState(nextLayer) // on a small screen, over a drawer opened before it
  const [side, setSide] = useState('local')
  const [round, setRound] = useState(0)
  const { width, handle } = useResize('alchemy.preview-width', { min: 360 })
  // A side stays mounted once opened, so switching back is instant and its page isn't reloaded.
  const [seen, setSeen] = useState({ local: true })
  const pick = (k) => { setSide(k); setSeen((s) => ({ ...s, [k]: true })) }
  return (
    <aside className="preview-drawer" aria-label="Preview" style={{ ...(width ? { width } : {}), '--layer': layer }}>
      <div className="resize-handle" {...handle((h) => h.parentElement.offsetWidth, 560)} />
      <div className="pd-head">
        <div role="tablist" aria-label="Which version" className="pd-tabs">
          {SIDES.map(([k, name]) => <button key={k} type="button" role="tab" aria-selected={side === k} className="pd-tab" onClick={() => pick(k)}>{name}</button>)}
        </div>
        <button type="button" className="icon-btn" onClick={() => setRound((n) => n + 1)} aria-label="Reload" title="Reload"><RotateCw size={15} /></button>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close preview"><X size={16} /></button>
      </div>
      {system.components?.length
        ? SIDES.filter(([k]) => seen[k]).map(([k]) => <div key={k} className="pd-side" hidden={side !== k}><Real system={system} side={k} round={round} /></div>)
        : <div className="pd-state"><p>This system has no components yet, so there is nothing to build the page from.</p></div>}
    </aside>
  )
}
