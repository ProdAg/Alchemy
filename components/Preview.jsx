'use client'
// A component's live preview: the repository's own Storybook, run on this Mac (Change 16).
import { saveA11y } from '../lib/a11y-store'
import Select from './Select'
import { createPortal } from 'react-dom'
import { pinFor } from '../lib/pin.mjs'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { X, LoaderCircle, Play, Square, Ellipsis } from 'lucide-react'
import { Swatch } from './Tokens'
import NotesFor from './Guidelines'
import CodeView, { CopyButton } from './CodeView'
import { controlsFromStory, valueFor } from '../lib/repo/controls.mjs'

async function call(body) {
  const res = await fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({ error: 'The server sent an unreadable reply.' }))
  if (!res.ok) throw new Error(data.error)
  return data
}

/** The state of this system's Storybook, polled while the Components view is open. */
/** The same sum the preview pages compute (see shell.mjs): what the app sent against what the page says it applied. */
/** The saved colour values, as one string: when it changes the preview is behind until the app has asked the preview again. */
export const tokenSig = (system) => (system?.tokens ?? []).map((t) => t.id + Object.values(t.themes ?? {}).map((v) => v?.value ?? '').join(',') + (t.value ?? '')).join('|')
export const editsHash = (t) => { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return h }

export function useRun(systemId, active, extra = {}) {
  const [run, setRun] = useState({ state: 'off', stories: [], loading: true })
  const poll = useCallback(() => call({ action: 'run-status', id: systemId, ...extra }).then(setRun, (e) => setRun((r) => ({ ...r, loading: false, ...(r.state === 'running' ? {} : { state: 'failed', error: e?.message || 'The preview didn’t answer.' }) }))).catch(() => {}), [systemId])
  // A preview the user already approved starts by itself when the Components view opens (once per system and page load).
  const tried = useRef(new Set())
  useEffect(() => {
    if (!active || run.loading || !['off', 'stopped'].includes(run.state) || tried.current.has(systemId)) return
    tried.current.add(systemId)
    call({ action: 'run-auto', id: systemId }).then((r) => r.started && poll()).catch(() => {})
  }, [active, run.loading, run.state, systemId, poll])
  useEffect(() => {
    if (!active) return
    poll()
    const t = setInterval(() => { if (!document.hidden) poll() }, run.state === 'installing' || run.state === 'starting' || (run.state === 'running' && !run.stories?.length) || run.rebuilding ? 1500 : 5000)
    return () => clearInterval(t)
  }, [active, poll, run.state])
  return { run, poll, stop: () => call({ action: 'run-stop', id: systemId }).then(poll) }
}

/** What will run, from the files. Nothing starts until the button. */
export function RiskModal({ system, onClose, onStarted, inline = false }) {
  const ref = useRef(null)
  const [s, setS] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (ref.current && !ref.current.open) ref.current.showModal(); call({ action: 'run-screen', id: system.id }).then(setS).catch((e) => setError(e.message)) }, [system.id])
  async function go() {
    setBusy(true); setError('')
    try { await call({ action: 'run-start', id: system.id, hash: s.hash }); onStarted() } catch (e) { setError(e.message); setBusy(false) }
  }
  const Shell = inline ? 'div' : 'dialog'
  return (
    <Shell {...(inline ? { className: 'risk-inline', role: 'region', 'aria-labelledby': 'risk-title' } : { ref, className: 'modal push-modal', 'aria-labelledby': 'risk-title', onClose, onClick: (e) => { if (e.target === ref.current) onClose() } })}>
      <div className="modal-head"><h2 id="risk-title">Run this system’s preview</h2>{!inline && <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button>}</div>
      <div className="modal-main" aria-live="polite">
        {!s && !error && <p className="hint">Checking the files…</p>}
        {s && !s.found && <p>This repository has no Storybook, so there is nothing to preview.</p>}
        {s?.found && <>
          <p className="notice">This runs the repository’s code on your Mac. It can do anything you can, including reading your files and sign-ins. Run it only if you trust the repository.</p>
          {s.free !== null && s.free < s.need && <p className="notice" role="alert">Only {(s.free / 1e9).toFixed(1)} GB of disk space is free. Installing needs about {(s.need / 1e9).toFixed(0)} GB. Free some space first.</p>}
          {s.place && <p className="notice" role="alert">{s.place === 'space' ? 'This folder’s path has a space in it. Many projects’ build tools fail in such folders (Vibe’s does).' : 'This folder may be synced by iCloud, Google Drive or similar (Desktop and Documents often are). Installing thousands of files there is slow and can fail with timeouts.'} Make the working copy again in a plain folder such as <code>~/Github</code> if the preview fails.</p>}
          <h3 className="risk-h">What will run</h3>
          <ol className="risk-list">
            {s.install ? <li>Install packages: <code>{s.install}</code>{s.packages ? ` (about ${s.packages.toLocaleString()} packages)` : ''}. Install scripts are turned off.</li> : <li>Packages are already installed here. Nothing is installed.</li>}
            {s.setup.map((x) => <li key={x.script}>Run the project’s own <code>{x.script}</code> script (once): <code>{x.command}</code></li>)}
            {(s.builds ?? []).map((b) => <li key={b.name}>Build its package <code>{b.name}</code> (its own <code>build</code> script): <code>{b.command}</code></li>)}
            <li>Start the preview: <code>{s.start}</code>. It uses the project’s own Vite, Storybook settings and add-ons{s.config.length ? <> (<code>{s.config.join(', ')}</code>)</> : ''}, and listens on this Mac only.</li>
          </ol>
          {!s.locked && <p className="notice">There is no lock file, so package versions are not fixed.</p>}
          {s.lifecycle.length > 0 && <><h3 className="risk-h">Install scripts</h3><ul className="risk-list">{s.lifecycle.map((l) => <li key={`${l.file}${l.script}`}><code>{l.file}</code> <code>{l.script}</code>: <code>{l.command}</code></li>)}</ul><p className="hint">Scripts of third-party packages stay off. The repository’s own top-level ones ({s.setup.map((x) => x.script).join(', ') || 'none'}) run once, because many projects use them to build the packages Storybook needs.</p>
</>}
          <p className="hint">The preview stops when you press Stop or close the app. Folder: <code>{system.repo.dir}</code></p>
        </>}
        {error && <p className="notice" role="alert">{error}</p>}
      </div>
      <div className="modal-foot"><button type="button" className="button" onClick={onClose}>Cancel</button>{s?.found && <button type="button" className="button primary" disabled={busy} onClick={go}>{busy ? 'Starting…' : s.install ? 'Install and run' : 'Run'}</button>}</div>
    </Shell>
  )
}

const BOOL = /^(disabled|loading|checked|active|selected|readonly|required|open|expanded|dismissible|closable|multiline|fullwidth|block|outlined|rounded|inline|compact|error|invalid|hidden|autofocus|indeterminate)$/i
const SAFE = /^[\w .\-]{0,60}$/
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '')

/** The stories that belong to a component: the story title ends in its name, or its stories file sits beside the component file. */
export const storiesFor = (component, all) => {
  const name = norm(component.name), dirs = component.files.map((f) => f.split('/').slice(0, -1).join('/'))
  return all.filter((e) => norm(e.title.split('/').pop()) === name || (e.importPath && dirs.some((d) => d && e.importPath.replace(/^(\.{1,2}\/)+/, '').startsWith(d + '/') && norm(e.importPath.split('/').pop().split('.')[0]) === name)))
}

/** A part (Tab, TabList) often has no stories of its own: the repository writes one stories file for the family (Tabs.stories). Those are used, in place of nothing, when the stories file sits in the part's folder. */
export const familyStoriesFor = (component, all) => {
  const dirs = component.files.map((f) => f.split('/').slice(0, -1).join('/')).filter(Boolean)
  return all.filter((e) => e.importPath && dirs.some((d) => e.importPath.replace(/^(\.{1,2}\/)+/, '').startsWith(d + '/')))
}

const TABS = [['controls', 'Controls'], ['a11y', 'Accessibility'], ['guidelines', 'Guidelines'], ['code', 'Code'], ['info', 'Info']]
const IMPACT = { critical: 'danger', serious: 'danger', moderate: 'warn', minor: 'warn' }

/** What a tab shows while the preview is still loading: never a result, a warning or a button that the loaded page would replace. */
function Loading({ what }) {
  return <p className="working" role="status"><LoaderCircle size={15} className="spin" /> {what}…</p>
}

/** Accessibility results from Storybook's a11y add-on (axe), as it sends them. */
function A11y({ results, running, canRun, onRun, onFix, fixing }) {
  if (!results) return <p className="hint">{running ? 'Checking…' : 'No results. This project’s Storybook sends accessibility results only if it has the a11y add-on.'} {canRun && !running && <button type="button" className="button" onClick={onRun}>Run check</button>}</p>
  const v = results.violations ?? [], inc = results.incomplete ?? []
  return (
    <div className="a11y">
      <p><strong>{v.length}</strong> {v.length === 1 ? 'violation' : 'violations'}{results.passes ? <>, <strong>{inc.length}</strong> to check by hand, <strong>{results.passes.length}</strong> passed.</> : ' in the design being built.'} {onRun && <button type="button" className="button" onClick={onRun}>Run again</button>}</p>
      {v.length > 0 && onFix && <p><button type="button" className="button primary" disabled={fixing} onClick={onFix}>Fix all</button> <span className="hint">Asks chat to fix all of these in the design (and its code); undo reverts it.</span></p>}
      {v.length === 0 && <p className="hint">No violations found by the automatic checks. They don’t cover everything.</p>}
      <ul className="plain">{v.map((x) => <li key={x.id}><span className={`badge ${IMPACT[x.impact] ?? 'warn'}`}>{x.impact ?? 'issue'}</span> {String(x.help ?? x.id).slice(0, 200)} <span className="muted">({(x.nodes ?? []).length} {(x.nodes ?? []).length === 1 ? 'element' : 'elements'})</span>
        {x.nodes?.[0]?.html && <pre className="run-log">{String(x.nodes[0].html).slice(0, 300)}</pre>}</li>)}</ul>
      {inc.length > 0 && <><h4>To check by hand</h4><ul className="plain">{inc.map((x) => <li key={x.id}>{String(x.help ?? x.id).slice(0, 200)}</li>)}</ul></>}
    </div>
  )
}

/** The story's code from Storybook, and the component's own files, read from the working copy. */
function Code({ system, component, snippet, story }) {
  const [made, setMade] = useState(null) // the story's own code from its file, and the repository link
  useEffect(() => {
    setMade(null)
    if (!story?.importPath) return setMade({ code: '', notes: [], remote: '' })
    let stop = false
    call({ action: 'story-code', id: system.id, path: story.importPath, name: story.name, storyId: story.id }).then((d) => { if (!stop) setMade(d) }).catch(() => { if (!stop) setMade({ code: '', notes: [], remote: '' }) })
    return () => { stop = true }
  }, [system.id, story?.id])
  const code = made?.code || (/\n|<\w/.test(snippet.trim()) ? snippet : '') // Storybook's own snippet only when it is more than a bare import line
  const [file, setFile] = useState(component.files[0] ?? null)
  const [text, setText] = useState(null)
  useEffect(() => { setFile(component.files[0] ?? null) }, [component.id])
  useEffect(() => {
    if (!file) return setText(null)
    let stop = false
    setText(null)
    call({ action: 'file', id: system.id, path: file }).then((d) => { if (!stop) setText(d.text) }).catch((e) => { if (!stop) setText(`Couldn’t read this file: ${e.message}`) })
    return () => { stop = true }
  }, [system.id, file])
  return (
    <div className="code">
      <section className="group-card"><div className="card-head"><h4>Story</h4>{code && <CopyButton text={code} />}</div>
      {code ? <CodeView code={code} /> : <p className="hint">{made ? 'No code could be made for this story.' : 'Reading the story…'}</p>}
      {made?.notes?.map((n) => <p key={n} className="hint">{n}</p>)}</section>
      <section className="group-card"><h4>Component files</h4>
      {file ? <>
        <Select className="select" aria-label="File" value={file} onChange={(e) => setFile(e.target.value)}>{component.files.map((f) => <option key={f} value={f}>{f}</option>)}</Select>
        {text === null ? <p className="working" role="status"><LoaderCircle size={15} className="spin" /> Opening…</p> : <pre className="code-block">{text}</pre>}
      </> : <p className="hint">No files are listed for this component.</p>}</section>
    </div>
  )
}

const lastTwo = (f) => String(f).split('/').slice(-2).join('/')
const rel = (f, dir) => String(f).startsWith(dir + '/') ? String(f).slice(dir.length + 1) : lastTwo(f)

/** What is under the pointer in the preview: each style, its token, and the component. Every part is clickable (Change 17). */
const STATE_NAMES = [['hover', 'Hover'], ['focus', 'Focus'], ['active', 'Pressed']]

function InspectCard({ theme, hover, frame, byId, dir, component, forced, onForce, onPick, onEnter, onLeave, onRect }) {
  const { info } = hover
  const anchor = useRef(null)
  // Tell the page where the card is, so that crossing other parts on the way to it doesn't swap the card.
  useLayoutEffect(() => {
    const a = anchor.current?.getBoundingClientRect(), f = frame.getBoundingClientRect()
    if (a) onRect({ left: a.left - f.left, top: a.top - f.top, right: a.right - f.left, bottom: a.bottom - f.top })
    return () => onRect(null)
  }, [info.key, info.part, info.rows.length, forced.length])
  const box = frame.getBoundingClientRect(), a = info.anchor ?? info.rect
  const W = 340, vw = window.innerWidth, vh = window.innerHeight
  const left = Math.min(Math.max(8, box.left + a.left), vw - W - 8)
  const below = vh - (box.top + a.top + a.height), above = box.top + a.top
  // Right under the element when there is room (so the pointer can step straight onto the card), else above it, else beside it.
  const style = below >= 300 ? { left, top: box.top + a.top + a.height }
    : above >= 300 ? { left, bottom: vh - (box.top + a.top) }
      : { left: Math.min(box.left + a.left + a.width, vw - W - 8), top: 8 }
  // The card is never taller than the room it sits in, so long content scrolls inside it instead of running off the page.
  const room = below >= 300 ? below - 8 : above >= 300 ? above - 8 : vh - 16
  const names = info.components
  const pickRow = (r) => onPick({ kind: 'style', theme: theme?.current ?? '', row: r, part: info.part, tag: info.tag, component: names[0] ?? null, locator: info.locator })
  // In the page body, not the pane: the pane is a size container, which would make this fixed card sit inside it and be clipped.
  return createPortal(
    <div className="inspect-anchor" ref={anchor} style={{ ...style, width: W, maxHeight: room }} onMouseEnter={onEnter} onMouseLeave={onLeave}>
      <div className="inspect-card" role="group" aria-label="Styles under the pointer">
        <p className="inspect-head">
          {names.length ? <button type="button" className="inspect-link strong" onClick={() => onPick({ kind: 'component', name: names[0] })}>{names[0]}</button> : <strong>{info.tag}</strong>}
          {' '}<span className="muted">{info.part === 'text' ? `text “${info.text}”` : 'box'}</span>
        </p>
        <div className="inspect-states" role="group" aria-label="Hold this part in a state">
          <span className="muted">Hold in state</span>
          {STATE_NAMES.map(([k, label]) => { const on = forced.some((x) => x.key === info.key && x.state === k && !x.main); return <button key={k} type="button" className="state-chip" aria-pressed={on} onClick={() => onForce(info.locator, k, !on)}>{label}</button> })}
        </div>
        <div className="inspect-rows">
          {info.rows.map((r) => (
            <div key={r.label} className="inspect-row">
              <button type="button" className="inspect-link inspect-main" onClick={() => pickRow(r)} aria-label={`${r.label}: ${r.value || 'None'}. Show details`}>
                <span className="inspect-label">{r.label}</span>
                <span className="inspect-value">{r.color && r.value && <Swatch value={r.value} />}<span>{r.value || 'None'}</span></span>
              </button>
              {r.tokens.length > 0 ? r.tokens.map((t) => { const k = byId?.get(t.name.slice(2)); return (
                <div key={t.name} className="inspect-token">
                  {k?.swatch && <Swatch value={k.swatch} />}
                  {k ? <button type="button" className="token-link" onClick={() => onPick({ kind: 'token', id: k.id })}>{k.id}</button> : <span className="token-link none">{t.name}</span>}
                  <span className="muted">{k ? (t.value && t.value !== r.value ? `= ${t.value}` : '') : 'not a token here'}</span>
                </div>) })
                : <div className="inspect-token muted">{r.inheritedFrom ? `Inherited from <${r.inheritedFrom}>. ` : ''}{r.empty ? 'Nothing set' : r.declared ? 'Hard-coded, not a token' : 'Browser default'}</div>}
            </div>
          ))}
        </div>
        <p className="inspect-foot muted">{info.source ? `${rel(info.source.file, dir)}:${info.source.line}` : names[0] === component.name && component.files[0] ? `${component.files[0]} (no line recorded)` : ''}{names.length > 1 ? ` · ${names.slice(0, 4).join(' › ')}` : ''}</p>
      </div>
    </div>
  , document.body)
}

/** The overflow menu in the pane header: stops the repository's Storybook server. */
function StorybookMenu({ onStop }) {
  const pop = useRef(null)
  return (
    <>
      <button type="button" className="icon-btn" popoverTarget="storybook-menu" aria-label="Preview options" title="Preview options"
        onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); Object.assign(pop.current.style, { inset: `${r.bottom + 4}px auto auto ${Math.max(8, Math.min(r.right - 300, window.innerWidth - 308))}px` }) }}><Ellipsis size={16} /></button>
      <div id="storybook-menu" className="menu" popover="auto" ref={pop}>
        <button type="button" className="row" onClick={() => { pop.current.hidePopover(); onStop() }}><Square size={15} /><span className="label">Stop preview</span></button>
      </div>
    </>
  )
}

export function Preview({ onApplied, onPoll, system, component, run, onSetup, onStop, details, byId, onPick, onGuideline, actionsSlot, build, onAsk, asking, picked }) {
  const [story, setStory] = useState(null)
  const [values, setValues] = useState({})
  const [panel, setPanel] = useState(false)
  const [tab, setTab] = useState(component.draft ? 'build' : 'controls')
  const [a11y, setA11y] = useState(null)
  const [snippet, setSnippet] = useState('')
  const [hover, setHover] = useState(null)
  const [inspecting, setInspecting] = useState(true) // the Inspect switch: on by default; turn it off to use the story's own hover states
  const [spec, setSpec] = useState(null) // the story's own description of its controls, from Storybook: { id, controls }
  const specRef = useRef(null)
  const [forced, setForced] = useState([]) // states held on parts of the story: [{ id, state, tag, label, main, key }]
  const [plain, setPlain] = useState(false) // the helper page didn't answer: this Storybook can't serve it
  const frame = useRef(null)
  const ready = useRef(false)
  const drag = useRef(null)
  const [fit, setFit] = useState(null) // the story's own height, sent by the helper page
  const [frameH, setFrameH] = useState(null) // a height the user dragged the preview to (null: the default, at most half the pane)
  const loadedRef = useRef(false)
  const [sized, setSized] = useState(false) // the first height has been applied: until then the spinner covers the frame, so the height never visibly jumps while the story settles
  const sizeTimer = useRef(0)
  // The preview background: the colour the story page has of its own (when it has one, and until another is picked), grey, or white. A pick is remembered in this browser.
  const [bgPick, setBgPick] = useState(null) // 'grey' | 'white' | 'black' | null (no pick yet: grey). Three choices only: the story's own colour is not a fourth, it is often the same as one of these.
  useEffect(() => { try { const v = localStorage.getItem('alchemy-preview-bg'); if (v === 'white' || v === 'grey' || v === 'black') setBgPick(v) } catch {} }, [])
  const pickBg = (v) => { setBgPick(v); try { localStorage.setItem('alchemy-preview-bg', v) } catch {} }
  const [loaded, setLoaded] = useState(false) // the story has drawn: until then a spinner covers the frame, never a blank
  const inspectingRef = useRef(true)
  const hideTimer = useRef(0)
  const overCard = useRef(false)
  // The card stays a moment after the pointer leaves the preview, so it can be reached; it stays while the pointer is on it.
  const hideSoon = () => { clearTimeout(hideTimer.current); hideTimer.current = setTimeout(() => { if (!overCard.current) setHover(null) }, 450) }
  useEffect(() => () => clearTimeout(hideTimer.current), [])
  const sent = useRef({}) // what the frame was last told, so a cleared control can be reset
  const rendered = useRef(false)
  const isNew = !!component.draft // a component being made: only the tabs that can be edited, with Build first shown
  useEffect(() => { setStory(null); setValues({}); setPanel(false); setMissing(0); setTab(component.draft ? 'build' : 'controls') }, [component.id])
  const draftish = isNew || !!build?.drafted // a component made here, or one this app writes from its design: the preview shows the design drawn with the real components, not the story
  const drawn = !!build?.available && draftish // the preview area shows the draft only for a component not made yet; a saved one is always the real story (Change 33)
  const bg = bgPick ?? 'grey'
  const bgColor = 'transparent' // what the story page is painted with: nothing lets the preview's own grey, white or black show
  const bgRef = useRef(bgColor); bgRef.current = bgColor
  // A token edit was saved: show that it is on its way until the story's styles change (or 8 s, when the token is not used on this page).
  const [applying, setApplying] = useState(false)
  const [missing, setMissing] = useState(0) // edited layers the story draws no part for: their changes show after Save
  const [liveNote, setLiveNote] = useState('') // a layer edit the files could not take: the preview drops it and says why
  useEffect(() => {
    let t
    const saved = () => { if (!ready.current || !run.port) return; setApplying(true); onPoll?.(); clearTimeout(t); t = setTimeout(() => setApplying(false), 8000) }
    window.addEventListener('alchemy-edit-saved', saved)
    return () => { window.removeEventListener('alchemy-edit-saved', saved); clearTimeout(t) }
  }, [run.port, onPoll])
  // Layer edits in the Build tab of a saved component (Change 34). They are drawn in the preview only while the Build tab is open, and written to the files when Save is pressed:
  // the builder says which edits there are (`alchemy-live-edits`, worked out from the design against the saved copy), the preview page draws them as a temporary style, and Save asks for them to be written (`alchemy-live-flush`).
  const liveWritten = useRef({}), liveWatch = useRef({}), liveSeen = useRef(null) // what was written to the files and is waiting for the page to show it
  const liveWrite = useRef(null), liveLast = useRef({}), liveWait = useRef({}), liveShown = useRef({}), liveInfo = useRef({}), liveEdits = useRef({ edits: {}, keys: {}, hidden: [], attrs: [] }), liveFlush = useRef(null), resendLive = useRef(null), writing = useRef(0)
  const editsOnRef = useRef(false); editsOnRef.current = !draftish && tab === 'build'
  // Shown only when an edit takes a while to reach the preview (a write waiting for the page, or a package being rebuilt), not on quick ones.
  const [editBusy, setEditBusy] = useState(false), [updating, setUpdating] = useState(false), busyBy = useRef(new Set())
  useEffect(() => { const on = (e) => { const src = e.detail?.source ?? 'engine'; if (e.detail?.busy) busyBy.current.add(src); else busyBy.current.delete(src); setEditBusy(busyBy.current.size > 0) }; window.addEventListener('alchemy-preview-busy', on); return () => window.removeEventListener('alchemy-preview-busy', on) }, [])
  const wanted = editBusy || !!run.rebuilding
  useEffect(() => { if (!wanted) { setUpdating(false); return } const t = setTimeout(() => setUpdating(true), 700); return () => clearTimeout(t) }, [wanted])
  const rebuildingRef = useRef(null); rebuildingRef.current = run.rebuilding // a package is being built from the files: the page cannot show the value until it ends
  useEffect(() => {
    if (draftish) return
    liveInfo.current = {}; liveShown.current = {}; liveWait.current = {}; liveWritten.current = {}; liveEdits.current = { edits: {}, keys: {}, hidden: [], attrs: [] } // a different component: nothing carried over
    const post = (m) => frame.current?.contentWindow?.postMessage(m, '*')
    const show = () => { // the edits not in the files yet, and what was written that the page has not caught up with, drawn at once as a style on the story's element
      const all = {}
      for (const [id, props] of Object.entries(liveEdits.current.edits)) all[id] = { ...props }
      for (const [id, w] of Object.entries(liveWritten.current)) for (const [p, x] of Object.entries(w)) (all[id] ??= {})[p] ??= x.value
      for (const id of liveEdits.current.hidden) (all[id] ??= {}).display = 'none'
      liveShown.current = all
      const css = Object.entries(all).map(([id, props]) => `[data-id="${id.replace(/::placeholder$/, '').replace(/~t$/, '').replace(/["\\<>]/g, '')}"]${id.endsWith('::placeholder') ? '::placeholder' : ''} { ${Object.entries(props).map(([p, v]) => `${p}: ${String(v).replace(/[;{}<>]/g, '')} !important`).join('; ')} }`).join('\n')
      post({ alchemy: 'live', css })
    }
    // After a write the temporary style is kept until the page, with it taken away for an instant, already shows the same value from the files (Storybook's reload takes a few seconds). Never dropped on a timer.
    const watchLive = (id) => {
      if (liveWatch.current[id]) return
      liveWatch.current[id] = setInterval(() => {
        const w = liveWritten.current[id] ?? {}
        if (rebuildingRef.current) for (const p of Object.keys(w)) w[p].since = Date.now() // the 20 s count starts when the build ends
        const late = Object.keys(w).filter((p) => Date.now() - w[p].since > 20000)
        if (late.length) { late.forEach((p) => delete w[p]); setLiveNote(`${late.join(', ')}: written to the files, but the preview still shows the old value. Another rule may override it.`); show() }
        const left = Object.keys(w); if (!left.length) { clearInterval(liveWatch.current[id]); delete liveWatch.current[id]; delete liveWritten.current[id]; show(); return }
        post({ alchemy: 'liveCheck', dataId: id, props: Object.fromEntries(left.map((p) => [p, w[p].value])) })
      }, 500)
    }
    liveSeen.current = (id, done) => { const w = liveWritten.current[id]; if (w) for (const p of done) delete w[p]; show() }
    const fail = (id, prop0) => { const w = liveWritten.current[id]; if (w) delete w[prop0.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)] }
    // A written edit is part of the saved design now: the builder moves its saved copy along. A direction is two lines of CSS; it counts once both are in.
    const saved = (id, prop0, value0) => {
      const keys = liveEdits.current.keys[id] ?? {}, key = keys[prop0] ?? prop0.replace(/-([a-z])/g, (_, c) => c.toUpperCase())
      const props = Object.keys(keys).filter((p) => keys[p] === key); if (props.length > 1 && prop0 !== props[props.length - 1]) return
      const design = liveEdits.current.values?.[id]?.[key] ?? String(value0)
      window.dispatchEvent(new CustomEvent('alchemy-live-saved', { detail: { id, key, value: design } }))
    }
    const queue = { p: Promise.resolve() } // one write at a time: each plans against the file the one before it left
    const write = (id, info) => { writing.current++; return (queue.p = queue.p.then(() => writeNow(id, info)).catch(() => {}).finally(() => { writing.current-- })) }
    const writeNow = async (id, info) => {
      const edits = liveWait.current[id]; delete liveWait.current[id]
      if (!edits || !info?.rows?.length) return
      const row = info.rows[0]
      const split = (t) => { const o = []; let d = 0, c = ''; for (const ch of t) { if (ch === '(') d++; if (ch === ')') d--; if (/\s/.test(ch) && !d) { if (c) o.push(c); c = '' } else c += ch } if (c) o.push(c); return o }
      const SIDE = { 'border-width': 0, 'border-style': 1, 'border-color': 2 }, STYLES = ['none', 'hidden', 'dotted', 'dashed', 'solid', 'double', 'groove', 'ridge', 'inset', 'outset']
      const ALIAS = { background: ['background-color', 'background'] }
      for (const [prop0, value0] of Object.entries(edits)) {
        let prop = prop0, value = value0, declared = liveLast.current[`${id}|${prop0}`] ?? '', r = info.rows.find((x) => (ALIAS[prop0] ?? [prop0]).includes(x.prop))
        if (r && prop0 === 'background') prop = r.prop // the line that holds the colour, not a new one
        if (!r && prop0 in SIDE) { // a border part the code writes inside a `border` line (or as its own line): the line is changed as a whole
          const part = info.rows.find((x) => x.parts)?.parts?.[SIDE[prop0]]
          if (part?.prop === 'border' && part.file) {
            const base = liveLast.current[`${id}|border`] ?? part.declared, t = split(base), at = t.findIndex((x) => STYLES.includes(x))
            const w = at < 0 ? t.slice(0, 1) : t.slice(0, at), s = at < 0 ? t.slice(1, 2) : t.slice(at, at + 1), c = at < 0 ? t.slice(2) : t.slice(at + 1)
            const next = { 'border-width': [[String(value)], s, c], 'border-style': [w, [String(value)], c], 'border-color': [w, s, [String(value)]] }[prop0]
            prop = 'border'; declared = base; value = next.flat().join(' '); r = { file: part.file, selector: part.selector }
          } else if (part?.prop) { prop = part.prop; declared = liveLast.current[`${id}|${part.prop}`] ?? part.declared; r = { file: part.file, selector: part.selector } }
        }
        try {
          const ask = () => call({ action: 'style-plan', id: system.id, prop, declared, value: String(value), classes: row.classes, files: row.files, trail: row.trail, file: r?.file ?? '', selector: r?.selector ?? '' })
          let plan = await ask()
          for (let n = 0; n < 3 && plan.error && /can.t be matched/.test(plan.error); n++) { await new Promise((ok) => setTimeout(ok, 2500)); plan = await ask() } // the file was just written and the page has not reloaded it yet: once more when it has
          if (plan.edit && !plan.error) {
            const done = await call({ action: 'code-apply', id: system.id, edits: plan.edits ?? [plan.edit] })
            liveLast.current[`${id}|${prop}`] = String(value); liveLast.current[`${id}|${prop0}`] = String(value0); setLiveNote(''); saved(id, prop0, value0) // the files hold it now; onApplied?.(system.id, done.system)
            // Storybook takes the file in a moment; the temporary style is dropped then (or after 4 s) so the file's own value shows.
            { const shown = prop0.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`); ;(liveWritten.current[id] ??= {})[shown] = { value: value0, since: Date.now() }; show(); watchLive(id) } // the temporary style stays until the files' own value is what the page shows
          } else { const why = plan.error || 'The code can’t take this change.'; fail(id, prop0); setLiveNote(`${prop0.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}: ${why}`) }
        } catch (e) { fail(id, prop0); setLiveNote(`Change not saved: ${e.message}`) }
      }
    }
    liveWrite.current = (d) => { liveInfo.current[d.dataId] = d.info; write(d.dataId, d.info) }
    resendLive.current = () => { post({ alchemy: 'edits', on: editsOnRef.current }); show(); post({ alchemy: 'attrs', list: liveEdits.current.attrs }) }
    const onEdits = (e) => {
      const d = e.detail ?? {}; liveEdits.current = { edits: d.edits ?? {}, keys: d.keys ?? {}, values: d.values ?? {}, hidden: d.hidden ?? [], attrs: d.attrs ?? [], hold: new Set(d.hold ?? []) }
      show(); post({ alchemy: 'attrs', list: liveEdits.current.attrs })
      for (const [id, props] of Object.entries(liveEdits.current.edits)) { const names = [...new Set(Object.values(props).flatMap((v) => [...String(v).matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1])))]; if (names.length && !id.includes('::')) post({ alchemy: 'vars', dataId: id, names }) } // the token's value in the theme the story is in
    }
    // Save: every edit not in the files yet is written (one at a time), then wait until the page shows it from the files.
    liveFlush.current = async () => {
      const edits = liveEdits.current.edits
      for (const [id, props] of Object.entries(edits)) {
        if (id.includes('::') || liveEdits.current.hold?.has(id)) continue // a copy of repeated code: written at Save as an override, not into the rule every copy shares
        liveWait.current[id] = { ...props }
        const known = liveInfo.current[id]; if (known) write(id, known); else post({ alchemy: 'locate', dataId: id })
      }
      const t0 = Date.now()
      while ((Object.keys(liveWait.current).length || writing.current) && Date.now() - t0 < 60000 && (writing.current || Date.now() - t0 < 8000)) { await new Promise((ok) => setTimeout(ok, 150)); await queue.p }
      const t1 = Date.now()
      while (Object.keys(liveWritten.current).length && Date.now() - t1 < 25000) await new Promise((ok) => setTimeout(ok, 200))
    }
    const flush = async (e) => { try { await liveFlush.current?.() } catch {} finally { e.detail?.done?.() } }
    window.addEventListener('alchemy-live-edits', onEdits)
    window.addEventListener('alchemy-live-flush', flush)
    return () => { window.removeEventListener('alchemy-live-edits', onEdits); window.removeEventListener('alchemy-live-flush', flush); liveWrite.current = null; Object.values(liveWatch.current).forEach(clearInterval); liveWatch.current = {}; liveWritten.current = {} }
  }, [draftish, system.id, component.id])
  useEffect(() => { if (!draftish) { frame.current?.contentWindow?.postMessage({ alchemy: 'edits', on: tab === 'build' }, '*'); resendLive.current?.() } }, [tab, draftish, run.port, component.id])
  // Build tab of a saved component: layers and the story's parts point at each other (Change 33). The builder says which layer is hovered or selected.
  const layerMark = useRef({ hover: null, select: null })
  const structLast = useRef(null) // the added and removed layers last sent; the story page gets them again when it loads
  const themePick = useRef('') // the theme chosen in the Build tab; the story page is told again whenever it loads
  const sendLayersRef = useRef(null), isNewRef = useRef(false), storiesRef = useRef([]), treeLast = useRef(null)
  // The page reports its layers once. The builder may mount after that (it waits for the saved design), so it asks again and gets the last report.
  useEffect(() => { const w = () => { if (treeLast.current && !isNewRef.current) window.dispatchEvent(new CustomEvent('alchemy-layer-tree', { detail: treeLast.current })) }; window.addEventListener('alchemy-want-tree', w); return () => window.removeEventListener('alchemy-want-tree', w) }, [])
  storiesRef.current = run.stories ?? []
  // A component layer is drawn as the component itself: the story that shows it (its Overview, or the first) goes with the layer, so the page can frame it.
  const withStories = (d) => ({ ...d, added: (d.added ?? []).map((a) => { if (a.type !== 'component') return a; const c = (system.components ?? []).find((x) => x.name === (a.component ?? a.name)); const st = c ? storiesFor(c, storiesRef.current) : []; return { ...a, story: (st.find((x) => /overview/i.test(x.name ?? x.id)) ?? st[0])?.id } }) })
  isNewRef.current = draftish
  const sendLayers = () => frame.current?.contentWindow?.postMessage({ alchemy: 'layers', mode: !draftish && tab === 'build', hover: layerMark.current.hover, select: layerMark.current.select }, '*')
  useEffect(() => {
    const m = (e) => { const was = layerMark.current.select; layerMark.current = { ...layerMark.current, ...e.detail }; sendLayers(); if (!draftish && e.detail.select && (e.detail.select !== was || e.detail.again)) frame.current?.contentWindow?.postMessage({ alchemy: 'locate', dataId: e.detail.select }, '*') } // a layer picked: its values are read from the real element
    const th = (e) => { themePick.current = e.detail?.theme ?? ''; frame.current?.contentWindow?.postMessage({ alchemy: 'setTheme', theme: themePick.current }, '*') }
    const stc = (e) => { if (!isNewRef.current) { structLast.current = withStories(e.detail); frame.current?.contentWindow?.postMessage({ alchemy: 'structure', ...structLast.current }, '*') } } // layers added or removed, drawn before Save
    window.addEventListener('alchemy-live-structure', stc)
    window.addEventListener('alchemy-set-theme', th)
    window.addEventListener('alchemy-layer-mark', m)
    return () => { window.removeEventListener('alchemy-layer-mark', m); window.removeEventListener('alchemy-set-theme', th); window.removeEventListener('alchemy-live-structure', stc) }
  })
  sendLayersRef.current = sendLayers // the helper page reloads when the story does: it is told again which layers to outline
  useEffect(() => { sendLayers() }, [tab, draftish, run.port, component.id])
  const themeRef = useRef('') // the theme the story is drawn in, reported by the helper page
  const setActive = build?.setActive
  const checking = !!build?.available && !drawn && tab === 'a11y' // the Accessibility tab keeps the draft running, out of sight, so its check and chat's fixes stay current
  useEffect(() => { setActive?.(drawn || checking) }, [setActive, drawn, checking])
  const setEditing = build?.setEditing
  useEffect(() => { setEditing?.(tab === 'build') }, [setEditing, tab])
  // Storybook answers before it has listed every story, so "no stories" is only said once the list has had time to arrive.
  const runningSince = useRef(0)
  if (run.state !== 'running') runningSince.current = 0; else if (!runningSince.current) runningSince.current = Date.now()
  const [, tick] = useState(0)
  const waitingForStories = run.state === 'running' && !run.stories?.length && !run.indexError && Date.now() - runningSince.current < 30000
  useEffect(() => { if (!waitingForStories) return; const t = setTimeout(() => tick((n) => n + 1), 31000 - (Date.now() - runningSince.current)); return () => clearTimeout(t) }, [waitingForStories])
  // Problems found in the design being built (axe, in the Build tab's preview) replace the story's own results when there are some to show.
  const built = build?.available && build.a11y ? { violations: build.a11y } : null
  const issues = (built ?? a11y)?.violations?.length ?? 0
  // What the check found is kept so the Problems view can list every component's accessibility problems.
  const found = (built ?? a11y)?.violations
  useEffect(() => { if (found && !component.draft) saveA11y(system.id, component.name, found.map((v) => ({ id: v.id, impact: v.impact, help: v.help, count: (v.nodes ?? []).length || 1 }))) }, [JSON.stringify(found?.map((v) => v.id)), system.id, component.name])
  // Until the preview has loaded, a tab says so: it never shows "no results" or a start button that the loaded page then replaces.
  const [settling, setSettling] = useState(true) // a moment after the story draws, for Storybook's accessibility results to arrive
  useEffect(() => { if (!loaded) { setSettling(true); return }; const t = setTimeout(() => setSettling(false), 10000); return () => clearTimeout(t) }, [loaded, component.id])
  useEffect(() => { if (a11y) setSettling(false) }, [a11y])
  const starting = ['installing', 'starting'].includes(run.state) || (run.state === 'running' && !loaded)
  const waiting = !!system.repo && (!!build?.loading || starting)
  if (!system.repo) return details ?? null
  const { state } = run
  const own = state === 'running' ? storiesFor(component, run.stories) : []
  const family = state === 'running' && !own.length ? familyStoriesFor(component, run.stories) : []
  const mine = own.length ? own : family
  const current = mine.find((e) => e.id === story) ?? mine[0]
  const base = `http://127.0.0.1:${run.port}`
  const inspect = !!current && !panel && !plain && !!run.shell
  const src = current ? (panel ? `${base}/?path=/story/${encodeURIComponent(current.id)}`
    : inspect ? `${base}${run.shell}?story=${encodeURIComponent(current.id)}&app=${encodeURIComponent(window.location.origin)}`
    : `${base}/iframe.html?id=${encodeURIComponent(current.id)}&viewMode=story`) : null
  // Controls reach the story the way Storybook's own panel does: by message to the frame. (A URL can't carry a value for
  // a property whose type Storybook couldn't read, such as most variants, and a message needs no reload.)
  const alt = mine.find((e) => e.id !== current?.id && /^(overview|default|primary|playground)$/i.test(e.name))
  const idRef = useRef(null); idRef.current = current?.id ?? null
  const send = (type, arg) => frame.current?.contentWindow?.postMessage(JSON.stringify({ key: 'storybook-channel', event: { id: `alchemy-${Math.random().toString(36).slice(2)}`, type, args: [arg], from: 'alchemy' } }), base)
  const apply = () => {
    if (!rendered.current || !current) return
    const names = new Set([...Object.keys(values), ...Object.keys(sent.current)])
    const reset = [], update = {}
    for (const k of names) {
      const c = specRef.current?.controls.find((x) => x.name === k)
      const v = c ? valueFor(c, values[k]) : values[k] // a choice from the story's own controls is turned into the real value (a number, true, an option)
      if (v === '' || v === undefined) { if (k in sent.current) reset.push(k) } else update[k] = v
    }
    if (reset.length) send('resetStoryArgs', { storyId: current.id, argNames: reset })
    if (Object.keys(update).length) send('updateStoryArgs', { storyId: current.id, updatedArgs: update })
    sent.current = update
  }
  const latest = useRef(apply); latest.current = apply
  useEffect(() => { rendered.current = false; sent.current = {}; setA11y(null); setSnippet(''); setHover(null); setForced([]); setSpec(null); specRef.current = null; ready.current = false; setLoaded(false) }, [src])
  useEffect(() => { setPlain(false) }, [run.port])
  // A Storybook that can't serve the helper page (not built on Vite) shows a 404 and never says ready: fall back to the plain story.
  useEffect(() => {
    if (!inspect) return
    const t = setTimeout(() => { if (!ready.current) setPlain(true) }, 60000) // a cold Storybook takes about 18 s to compile its first story
    return () => clearTimeout(t)
  }, [src, inspect])
  useEffect(() => { loadedRef.current = loaded }, [loaded])
  const sizeSeen = useRef(null) // the story's height; it is applied once the story has drawn, so the preview never changes size while loading
  useEffect(() => { sizeSeen.current = null }, [src])
  // A story reports its height several times while it settles (fonts, images, its own layout). The height is applied once the reports stop, in one step.
  const fitSoon = () => { clearTimeout(sizeTimer.current); sizeTimer.current = setTimeout(() => { if (sizeSeen.current) setFit(sizeSeen.current); setSized(true) }, 700) }
  useEffect(() => { setSized(false); return () => clearTimeout(sizeTimer.current) }, [src])
  useEffect(() => { if (!loaded) return; if (sizeSeen.current) fitSoon(); const t = setTimeout(() => setSized(true), 3000); return () => clearTimeout(t) }, [loaded]) // 3 s: a story that never reports a height is shown as it is
  useEffect(() => { const t = setTimeout(() => setLoaded(true), 25000); return () => clearTimeout(t) }, [src]) // never a spinner that stays
  useEffect(() => {
    const onMessage = (e) => {
      if (e.source !== frame.current?.contentWindow || e.origin !== base) return
      if (e.data && typeof e.data === 'object') {
        const d = e.data
        // on ready the story drew again: the selected layer's values are read again (its parts get their ids a moment later)
        if (d.alchemy === 'ready') { ready.current = true; setTimeout(() => { sendLayersRef.current?.(); if (themePick.current) e.source.postMessage({ alchemy: 'setTheme', theme: themePick.current }, base); if (structLast.current) e.source.postMessage({ alchemy: 'structure', ...structLast.current }, base); resendLive.current?.(); const s = layerMark.current.select; if (s && !isNewRef.current) e.source.postMessage({ alchemy: 'locate', dataId: s }, base) }, 300); e.source.postMessage({ alchemy: 'bg', color: bgRef.current }, base); e.source.postMessage({ alchemy: 'overrides', css: editsRef.current }, base); e.source.postMessage({ alchemy: 'inspect', on: inspectingRef.current }, base); e.source.postMessage({ alchemy: 'pin', ...(pinRef.current ?? { locator: null }) }, base) }
        else if (d.alchemy === 'liveMissing' && Array.isArray(d.ids)) setMissing(d.ids.length)
        else if (d.alchemy === 'pinned' && Number.isFinite(d.n)) setPinCount({ n: d.n, level: Number.isFinite(d.level) ? d.level : 0 })
        else if (d.alchemy === 'hover' && d.refresh) setHover((h) => h ? { ...h, info: d.info } : h) // a refresh after a state change never brings a hidden card back
        else if (d.alchemy === 'hover' && d.info && Array.isArray(d.info.rows) && Number.isFinite(d.x) && Number.isFinite(d.y)) { clearTimeout(hideTimer.current); setHover({ x: d.x, y: d.y, info: d.info }) }
        else if (d.alchemy === 'size' && Number.isFinite(d.h)) { sizeSeen.current = Math.max(48, Math.min(Math.round(d.h), 4000)); if (loadedRef.current) fitSoon() }
        else if (d.alchemy === 'styles') setApplying(false)
        else if (d.alchemy === 'editsApplied' && Number.isFinite(d.h)) setApplied(d.h)
        else if (d.alchemy === 'liveSeen' && d.dataId && Array.isArray(d.done)) liveSeen.current?.(String(d.dataId), d.done.map(String))
        else if (d.alchemy === 'located') { liveWrite.current?.(d); window.__alchemyVars = { ...(window.__alchemyVars ?? {}), ...(d.vars ?? {}) }; window.dispatchEvent(new CustomEvent('alchemy-located', { detail: { id: d.dataId, declared: d.declared ?? {}, computed: d.computed ?? {} } })) }
        else if (d.alchemy === 'varsAre' && d.vars && typeof d.vars === 'object') { window.__alchemyVars = { ...(window.__alchemyVars ?? {}), ...d.vars }; window.dispatchEvent(new CustomEvent('alchemy-vars')) }
        else if (d.alchemy === 'rootAttrs') window.dispatchEvent(new CustomEvent('alchemy-root-attrs', { detail: d }))
        else if (d.alchemy === 'layerTree' && d.tree && typeof d.tree === 'object' && !isNewRef.current) { treeLast.current = d.tree; window.dispatchEvent(new CustomEvent('alchemy-layer-tree', { detail: d.tree })) }
        else if (d.alchemy === 'layerClick' || d.alchemy === 'layerHover') window.dispatchEvent(new CustomEvent('alchemy-layer', { detail: { kind: d.alchemy === 'layerClick' ? 'click' : 'hover', id: typeof d.id === 'string' ? d.id.slice(0, 80) : null } }))
        else if (d.alchemy === 'theme') { themeRef.current = typeof d.theme === 'string' && d.theme.length < 40 ? d.theme : ''; window.__alchemyTheme = themeRef.current; window.dispatchEvent(new CustomEvent('alchemy-vars')) }
        else if (d.alchemy === 'leave') hideSoon()
        else if (d.alchemy === 'forced' && Array.isArray(d.list)) setForced(d.list.filter((x) => x && typeof x.id === 'number' && ['hover', 'focus', 'active'].includes(x.state)).slice(0, 40).map((x) => ({ id: x.id, state: x.state, tag: String(x.tag ?? '').slice(0, 20), label: String(x.label ?? '').slice(0, 40), main: !!x.main, key: String(x.key ?? '').slice(0, 300) })))
        return
      }
      if (typeof e.data !== 'string') return
      let m; try { m = JSON.parse(e.data) } catch { return }
      if (m?.key !== 'storybook-channel') return
      const { type, args } = m.event ?? {}
      if (type === 'storyPrepared') { const sp = controlsFromStory(m); if (sp && sp.id === idRef.current) { specRef.current = sp; setSpec(sp); latest.current() } }
      else if (type === 'storyRendered') { rendered.current = true; setLoaded(true); sent.current = {}; latest.current() }
      else if (type === 'storybook/a11y/result') { const r = args?.[0]; setA11y(r?.violations ? r : r?.results?.violations ? r.results : null) }
      else if (type === 'storybook/docs/snippet-rendered') setSnippet(typeof args?.[0]?.source === 'string' ? args[0].source.slice(0, 20000) : '')
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [base])
  useEffect(() => { apply() })
  const toggleInspect = (on) => { setInspecting(on); inspectingRef.current = on; if (!on) { overCard.current = false; setHover(null) }; frame.current?.contentWindow?.postMessage({ alchemy: 'inspect', on }, base) }
  useEffect(() => { treeLast.current = null }, [src])
  const editsRef = useRef(''); editsRef.current = run.overrides ?? ''
  useEffect(() => { if (ready.current && run.port) frame.current?.contentWindow?.postMessage({ alchemy: 'overrides', css: editsRef.current }, base) }, [run.overrides, src])
  // The page reports which edits it has drawn. Until that matches what was saved, it is behind: it is covered and the inspector card is hidden, so old values are never shown beside new ones. A page that never answers is shown after 10 s.
  const [applied, setApplied] = useState(null), [gaveUp, setGaveUp] = useState(false)
  const expected = editsHash(run.overrides ?? '')
  useEffect(() => { setApplied(null) }, [src])
  useEffect(() => { setGaveUp(false); const t = setTimeout(() => setGaveUp(true), 10000); return () => clearTimeout(t) }, [expected, src])
  // A saved change (an edit, undo or redo) leaves the status the app last read out of date: the preview is asked again at once and stays covered until it has answered.
  const sig = useMemo(() => tokenSig(system), [system?.tokens]) // eslint-disable-line react-hooks/exhaustive-deps
  const [settled, setSettled] = useState(true), sigSeen = useRef(sig)
  useEffect(() => { if (sigSeen.current === sig) return; sigSeen.current = sig; setSettled(false); Promise.resolve(onPoll?.()).catch(() => {}).finally(() => setSettled(true)) }, [sig]) // eslint-disable-line react-hooks/exhaustive-deps
  const lagging = run.state === 'running' && !!src && (!settled || (applied !== expected && !gaveUp))
  useEffect(() => { if (lagging) { setHover(null); window.__alchemyVars = {} } }, [lagging])
  useEffect(() => { if (ready.current && run.port) frame.current?.contentWindow?.postMessage({ alchemy: 'bg', color: bgColor }, base) }, [bgColor, src])
  const shell = (m) => { if (run.port) frame.current?.contentWindow?.postMessage(m, base) }
  // The part whose drawer is open stays outlined in the preview.
  // The part stays outlined: while the card shows, after a drawer opens from it, and for a proposed change's rule.
  const [held, setHeld] = useState(null), [pinCount, setPinCount] = useState(null)
  useEffect(() => { if (!picked) setHeld(null) }, [picked])
  const pin = pinFor({ picked, held, hover: inspecting ? hover : null })
  const pinKey = pin ? JSON.stringify(pin) : ''
  const pinRef = useRef(null); pinRef.current = pin
  useEffect(() => { setPinCount(null); shell({ alchemy: 'pin', ...(pin ?? { locator: null }) }) }, [pinKey, src])
  useEffect(() => () => shell({ alchemy: 'pin', locator: null }), []) // not between two parts: that would flicker
  const set = (k, v) => setValues((o) => ({ ...o, [k]: v }))
  // Change 36 (E10): the Build tab shows the same states and prop values as this tab. It is told which of this story's controls can be a state, and it can hold the main part in a state or set controls.
  const shellRef = useRef(null); shellRef.current = shell
  const heldByBuild = useRef([])
  useEffect(() => { const on = (e) => shellRef.current({ alchemy: 'rootAttrs', req: e.detail?.req }); window.addEventListener('alchemy-want-root-attrs', on); return () => window.removeEventListener('alchemy-want-root-attrs', on) }, [])
  useEffect(() => {
    const send = () => window.dispatchEvent(new CustomEvent('alchemy-preview-controls', { detail: { id: component.id, controls: (spec?.controls ?? []).filter((c) => c.kind === 'select' || c.kind === 'boolean').map((c) => ({ name: c.name, kind: c.kind, options: c.kind === 'select' ? c.options.map((o) => String(o.value)) : [] })) } }))
    send(); window.addEventListener('alchemy-want-controls', send)
    return () => window.removeEventListener('alchemy-want-controls', send)
  }, [spec, component.id])
  useEffect(() => {
    const on = (e) => {
      const { main = '', values = {} } = e.detail ?? {}
      shellRef.current({ alchemy: 'main', state: main })
      setValues((o) => { const n = { ...o }; for (const k of heldByBuild.current) delete n[k]; return { ...n, ...values } })
      heldByBuild.current = Object.keys(values)
    }
    window.addEventListener('alchemy-build-state', on)
    return () => window.removeEventListener('alchemy-build-state', on)
  }, [])
  const live = state === 'running' && !!current
  // The component's own states from its design (Loading, Disabled...): each one the story can switch on with a yes/no control of the same name.
  const norm = (x) => String(x).toLowerCase().replace(/[^a-z0-9]/g, '')
  const ownStates = (build?.states ?? []).filter((n) => !STATE_NAMES.some(([k, l]) => norm(l) === norm(n) || k === norm(n)))
    .map((n) => ({ name: n, control: spec?.controls?.find((c) => c.kind === 'boolean' && [norm(n), `is${norm(n)}`, `force${norm(n)}`].includes(norm(c.name)))?.name })).filter((x) => x.control)
  const ownOn = ownStates.find((x) => values[x.control] === 'on')
  // A design state that has no story of its own yet (it is written on Save) is offered in the Story menu, as the same story with that control on.
  const storyOwn = ownStates.filter((x) => !mine.some((e) => norm(e.name) === norm(x.name)))
  const pickOwn = (name) => setValues((o) => { const n = { ...o }; for (const x of ownStates) delete n[x.control]; const hit = ownStates.find((x) => x.name === name); if (hit) n[hit.control] = 'on'; return n })
  const controls = (
    <div className="controls">
      {!live ? <p className="hint">Start the preview to use controls.</p> : <>
        <table className="controls-table"><tbody>
          {inspect && <tr><th scope="row">State</th><td>
            <Select className="select" aria-label="State of the main part" value={forced.find((x) => x.main)?.state ?? ''} onChange={(e) => shell({ alchemy: 'main', state: e.target.value })}><option value="">Resting</option>{STATE_NAMES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</Select>
            <span className="muted"> main part</span>
            {forced.filter((x) => !x.main).length > 0 && <ul className="forced-list">{forced.filter((x) => !x.main).map((x) => <li key={x.id}><span>{STATE_NAMES.find(([k]) => k === x.state)?.[1]} on {x.tag}{x.label ? ` ${x.label}` : ''}</span><button type="button" className="icon-btn" aria-label={`Release ${x.state} on ${x.tag} ${x.label}`} onClick={() => shell({ alchemy: 'unforce', id: x.id })}><X size={13} /></button></li>)}</ul>}
            {forced.length > 0 && <button type="button" className="button" onClick={() => shell({ alchemy: 'clearForced' })}>Release all states</button>}
            <p className="hint">Turn on Inspect, point at any part and choose Hold in state, to hold that part in hover, focus or pressed.</p>
          </td></tr>}
          {(mine.length > 1 || storyOwn.length > 0) && <tr><th scope="row">Story</th><td><Select className="select" aria-label="Story" value={ownOn && storyOwn.some((x) => x.name === ownOn.name) ? `own:${ownOn.name}` : current.id} onChange={(e) => { const v = e.target.value; if (v.startsWith('own:')) pickOwn(v.slice(4)); else { pickOwn(''); setStory(v) } }}>{mine.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}{storyOwn.map((x) => <option key={x.name} value={`own:${x.name}`}>{x.name}</option>)}</Select></td></tr>}
          {spec && !spec.argsDriven ? <tr><td colSpan={2}>
            <p className="hint">This story draws its own fixed examples, so the controls can’t change it.{alt ? <> The “{alt.name}” story uses them.</> : ' Choose a different story to use the controls.'}</p>
            {alt && <button type="button" className="button" onClick={() => setStory(alt.id)}>Open the “{alt.name}” story</button>}
          </td></tr> : spec ? <>
            {/* The story's own controls (the same description Storybook's panel uses). Variants Claude found, that Storybook couldn't describe, are added first. */}
            {component.variants.filter((v) => v.values.length > 0 && !spec.controls.some((c) => c.name === v.name)).map((v) => (
              <tr key={v.name}><th scope="row">{v.name}</th><td><Select className="select" aria-label={v.name} value={values[v.name] ?? ''} onChange={(e) => set(v.name, e.target.value)}><option value="">Story default</option>{v.values.filter((x) => SAFE.test(x)).map((x) => <option key={x} value={x}>{x}</option>)}</Select></td></tr>
            ))}
            {spec.controls.map((c) => (
              <tr key={c.name}><th scope="row" title={c.description || undefined}>{c.name}</th><td>
                {c.kind === 'select' ? <Select className="select" aria-label={c.name} value={values[c.name] ?? ''} onChange={(e) => set(c.name, e.target.value)}><option value="">Story default</option>{c.options.map((o) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>)}</Select>
                  : c.kind === 'boolean' ? <Select className="select" aria-label={c.name} value={values[c.name] ?? ''} onChange={(e) => set(c.name, e.target.value)}><option value="">Story default</option><option value="on">On</option><option value="off">Off</option></Select>
                    : <span className="field"><input aria-label={c.name} type={c.kind === 'number' ? 'number' : 'text'} value={values[c.name] ?? ''} placeholder="Story default" onChange={(e) => set(c.name, e.target.value)} /></span>}
              </td></tr>
            ))}
          </> : <>
          {component.variants.map((v) => v.values.length > 0 && (
            <tr key={v.name}><th scope="row">{v.name}</th><td><Select className="select" aria-label={v.name} value={values[v.name] ?? ''} onChange={(e) => set(v.name, e.target.value)}><option value="">Story default</option>{v.values.filter((x) => SAFE.test(x)).map((x) => <option key={x} value={x}>{x}</option>)}</Select></td></tr>
          ))}
          {component.props.filter((p) => /^[\w]{1,40}$/.test(p) && !component.variants.some((v) => v.name === p)).map((p) => (
            <tr key={p}><th scope="row">{p}</th><td>{BOOL.test(p)
              ? <label className="check-row"><input type="checkbox" checked={values[p] === true} onChange={(e) => set(p, e.target.checked ? true : '')} /> on</label>
              : <span className="field"><input aria-label={p} value={values[p] ?? ''} placeholder="Story default" onChange={(e) => SAFE.test(e.target.value) && set(p, e.target.value)} /></span>}</td></tr>
          ))}
          </>}
        </tbody></table>
        {plain && <p className="hint">Hover inspect isn’t available: this preview doesn’t serve the helper page.</p>}
      </>}
    </div>
  )
const swatches = (
    <div className="bg-swatches" role="radiogroup" aria-label="Preview background">
      {[['grey', 'Grey background'], ['white', 'White background'], ['black', 'Black background']].map(([v, label]) => <button key={v} type="button" role="radio" aria-checked={bg === v} aria-label={label} title={label} className={`swatch ${v}`} onClick={() => pickBg(v)} />)}
    </div>
  )
  return (
    <section className="preview" data-saving={build?.busy ? '' : undefined} data-bg={bg} aria-label={`Preview of ${component.name}`}>
      <div className="preview-top">
      {drawn && <div className="canvas build-canvas">{build.top}{swatches}</div>}
      {checking && <div className="offscreen-draft" aria-hidden="true">{build.top}</div>}
      {/* The story stays mounted behind the Build tab, so coming back to another tab shows it at once. */}
      {liveNote && <p className="working applying" role="alert">{liveNote} <button type="button" className="link-btn-text" onClick={() => setLiveNote('')}>Dismiss</button></p>}
      {missing > 0 && tab === 'build' && <p className="working applying" role="status">{missing === 1 ? 'One edited layer is not drawn in the preview.' : `${missing} edited layers are not drawn in the preview.`} Its changes show after Save.</p>}
      {applying && <p className="working applying" role="status"><LoaderCircle size={14} className="spin" /> Applying change…</p>}
      {run.rebuilding && <p className="working" role="status"><LoaderCircle size={15} className="spin" /> Rebuilding packages ({run.rebuilding}). The preview updates when it finishes.</p>}
      {run.rebuildError && !run.rebuilding && <p className="notice" role="alert">Rebuild failed. {run.rebuildError} Change the files again to try once more.</p>}
      {family.length > 0 && current && <p className="hint">{component.name} has no stories of its own. These are the stories of the family it belongs to.</p>}
      <div style={{ display: drawn ? 'none' : 'contents' }}>{state === 'installing' || state === 'starting' ? <div className="preview-status centred">
        <p className="working" role="status"><LoaderCircle size={15} className="spin" /> {run.step ?? (state === 'installing' ? 'Installing packages' : 'Starting preview')}. This can take a few minutes.</p>
      </div> : state === 'running' ? (
        waitingForStories ? <div className="preview-status centred"><p className="working" role="status"><LoaderCircle size={15} className="spin" /> Loading stories…</p></div>
        : !current ? <div className="preview-status"><p className="hint">{run.stories.length ? `No stories found for ${component.name}.` : 'No stories found.'}</p>
          {run.indexError && <pre className="run-log">{run.indexError}</pre>}
          <span className="row-actions"><button type="button" className="button" onClick={async () => { await onStop(); onSetup() }}>Restart preview</button><button type="button" className="button" onClick={onStop}><Square size={13} /> Stop Storybook</button></span></div>
          : <div className="canvas">
            {swatches}
            <iframe ref={frame} key={src} title={`${component.name} preview`} className={`preview-frame${panel ? ' tall' : frameH ? '' : ' fitted'}`} style={{ ...(frameH || fit ? { height: frameH || fit } : null), ...(sized ? null : { visibility: 'hidden' }) }} src={src} sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer" />
            {(updating || lagging) && loaded && <div className="preview-loading preview-updating" role="status" style={frameH || fit ? { height: frameH || fit } : undefined}><LoaderCircle size={20} className="spin" /> <span>Updating preview</span></div>}
            {(!loaded || !sized) && <div className="preview-loading" role="status" style={frameH || fit ? { height: frameH || fit } : undefined}><LoaderCircle size={20} className="spin" /> <span>Loading preview</span></div>}
            {actionsSlot !== undefined ? (actionsSlot && !drawn ? createPortal(<span className="bar-actions">
              {inspect && <label className="import-switch inspect-switch" title="Hover the preview to see the styles and tokens under the pointer. Turn off to use the component’s own hover states."><input type="checkbox" role="switch" checked={inspecting} onChange={(e) => toggleInspect(e.target.checked)} /><span className="track" aria-hidden="true" /><span>Inspect</span></label>}
            </span>, actionsSlot) : null) : <div className="canvas-bar">
              {inspect && <label className="import-switch inspect-switch" title="Hover the preview to see the styles and tokens under the pointer. Turn off to use the component’s own hover states."><input type="checkbox" role="switch" checked={inspecting} onChange={(e) => toggleInspect(e.target.checked)} /><span className="track" aria-hidden="true" /><span>Inspect</span></label>}
              <StorybookMenu onStop={onStop} />
            </div>}
            <div className="preview-resize" role="separator" aria-orientation="horizontal" aria-label="Resize preview height" tabIndex={0}
              onPointerDown={(e) => { const f = frame.current; if (!f) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { y: e.clientY, h: f.getBoundingClientRect().height } }}
              onPointerMove={(e) => { if (drag.current) setFrameH(Math.max(120, Math.round(drag.current.h + e.clientY - drag.current.y))) }}
              onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}
              onKeyDown={(e) => { if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return; e.preventDefault(); const cur = frame.current?.getBoundingClientRect().height ?? 280; setFrameH(Math.max(120, Math.round(cur + (e.key === 'ArrowDown' ? 30 : -30)))) }}
              onDoubleClick={() => setFrameH(null)} title="Drag to resize. Double-click to reset." />
            {pin?.selectors && loaded && pinCount?.n === 0 && <p className="hint" role="status">That part isn’t in the story shown. Pick another story to see it.</p>}
            {pin?.selectors && loaded && pinCount?.n > 0 && pinCount.level > 0 && <p className="hint" role="status">This story doesn’t draw the whole rule, so the outline shows the closest part it does.</p>}
            {inspecting && hover && !lagging && frame.current && <InspectCard theme={themeRef} component={component} hover={hover} frame={frame.current} byId={byId} dir={system.repo.dir}
              onRect={(r) => shell({ alchemy: 'card', rect: r })} forced={forced} onForce={(locator, state, on) => shell({ alchemy: 'force', locator, state, on })}
              onEnter={() => { overCard.current = true; clearTimeout(hideTimer.current) }} onLeave={() => { overCard.current = false; hideSoon() }}
              onPick={(p) => { overCard.current = false; setHeld({ locator: hover.info.locator, part: hover.info.part }); setHover(null); onPick(p) }} />}
          </div>
      ) : run.loading ? <div className="preview-status centred"><p className="working" role="status"><LoaderCircle size={15} className="spin" /> Checking the preview…</p></div> : <div className="preview-status">
        {state === 'failed' && <p className="notice" role="alert">{run.error}</p>}
        {state === 'stopped' && <p className="hint">{run.note ?? 'The preview is stopped.'}</p>}
        {run.log && (state === 'failed' || run.note) && <pre className="run-log">{run.log}</pre>}
        <button type="button" className="button primary" onClick={onSetup}><Play size={13} /> {state === 'failed' ? 'Try again' : 'Set up preview'}</button>
      </div>}</div>
      <div className="tabs" role="tablist" aria-label="Component panels">
        {(isNew ? [['a11y', 'Accessibility'], ['guidelines', 'Guidelines'], ['code', 'Code'], ['build', 'Build']] : [...TABS, ['build', 'Build']]).map(([k, label]) => {
          const off = k === 'build' && !build?.available
          return <button key={k} type="button" role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls="tab-panel" className="tab" disabled={off || (!!build?.busy && k !== tab)} title={build?.busy && k !== tab ? 'Saving: wait for it to finish' : off ? (build?.loading ? 'Checking for a design…' : 'This component wasn’t made in the builder, so it has no layers to edit.') : undefined} onClick={() => setTab(k)}>{label}{k === 'a11y' && issues > 0 ? <span className="tab-count bad" aria-label={`${issues} accessibility ${issues === 1 ? 'problem' : 'problems'}`}>{issues}</span> : null}</button>
        })}
      </div>
      </div>
      <div className={`tab-panel${tab === 'build' ? ' build-panel' : ''}`} role="tabpanel" id="tab-panel" aria-labelledby={`tab-${tab}`}>
        {tab === 'controls' && (waiting ? <Loading what="Loading controls" /> : controls)}
        {tab === 'a11y' && (built ? <A11y results={built} fixing={asking} onFix={onAsk ? () => onAsk(`Fix all the accessibility problems in ${component.name}:\n${built.violations.map((v) => `- ${v.help} (${v.impact})`).join('\n')}`) : undefined} /> : waiting || (live && settling && (build?.available ? build.a11y == null && build.a11yAvailable !== false : !a11y)) ? <Loading what="Checking accessibility" /> : isNew ? <p className="hint">{build?.a11yAvailable === false ? 'Needs axe-core (Storybook’s accessibility add-on) in this repository.' : 'The check runs with the preview.'}</p> : live ? <A11y results={a11y} running={false} canRun onRun={() => { send('storybook/a11y/manual', current.id); send('storybook/a11y/request', current.id) }} /> : <p className="hint">Start the preview to see accessibility results.</p>)}
        {tab === 'guidelines' && <NotesFor system={system} kind="component" name={component.name} onOpen={onGuideline} />}
        {tab === 'code' && (waiting && !isNew ? <Loading what="Loading code" /> : isNew ? build?.code : <><Code system={system} component={component} snippet={snippet} story={current} />{build?.available && <section className="group-card"><h4>Write the design as code</h4>{build.code}</section>}</>)}
        {tab === 'build' && build?.available && build.body}
        {tab === 'info' && details}
      </div>
      {build?.available && (isNew || tab === 'build') && build.footer}
    </section>
  )
}
