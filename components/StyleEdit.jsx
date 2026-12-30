'use client'
// Editing one row of the inspect drawer (Change 24): add a token where none is set, or change a value that isn't a token. The row becomes
// an exact find-and-replace in the style file (`style-plan`), shown as the lines out and in, and written only on Apply (`code-apply`).
import Select from './Select'
import { useEffect, useRef, useState } from 'react'
import { Columns2, Link2, PanelBottom, PanelLeft, PanelRight, PanelTop, Plus, Rows2, Scan, Square, SquareDashed, X } from 'lucide-react'
import LinkPicker from './LinkPicker'
import { Swatch } from './Look'
import { NewToken } from './TokenModals'
import { hintOfProp } from '../lib/token-hints.mjs'
import { ADDS, EDITABLE, fromSides, kindOf, parseBorder, parseTransitions, toSides, typeOf, writeBorder, writeTransitions } from '../lib/style-value.mjs'
import { firstTheme, groupWords, inTheme, referenceTo } from '../lib/view.mjs'

const post = (body) => fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.error); return d })
const STATE_LABEL = { hover: 'Hover', active: 'Pressed', focus: 'Focus', 'focus-visible': 'Focus', 'focus-within': 'Focus' }
const norm = (x) => String(x).replace(/\s+/g, ' ').trim()
const CORNERS = ['Top left', 'Top right', 'Bottom right', 'Bottom left']
const SIDES = ['Top', 'Right', 'Bottom', 'Left']
const CORNER_PATH = ['M3 13V7a4 4 0 0 1 4-4h6', 'M3 3h6a4 4 0 0 1 4 4v6', 'M3 13h6a4 4 0 0 0 4-4V3', 'M3 3v6a4 4 0 0 0 4 4h6'] // top left, top right, bottom right, bottom left
export const Corner = ({ i }) => <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"><path d={CORNER_PATH[i]} /></svg>
export const SIDE_ICON = [<PanelTop size={14} key="t" />, <PanelRight size={14} key="r" />, <PanelBottom size={14} key="b" />, <PanelLeft size={14} key="l" />]
// Figma's order in the four-field grid: padding and margin left, top / right, bottom; corners top left, top right / bottom left, bottom right
const GRID_ORDER = { sides: [3, 0, 1, 2], radius: [0, 1, 3, 2] }

/** The theme the preview is drawn in (reported by its page), when this system has it; else the first theme. Tokens are shown as they look there. */
const themeNow = (system) => { const t = typeof window !== 'undefined' ? window.__alchemyTheme : ''; return firstTheme(system) && t && (system.themes ?? []).includes(t) ? t : firstTheme(system) }

/** A value field as in the token drawer: the grey wrapping field, with the link button inside it at the right (shown on hover and focus). */
/** `inherited`: the value shown comes from the default (drawn light until the user changes it); `onReset` adds a Same as default choice to the token menu. */
export function Field({ label, value, onChange, type, system, byId, onNew, disabled, icon, placeholder, hint, inherited, onReset }) {
  const [at, setAt] = useState(null), [, tick] = useState(0)
  useEffect(() => { const on = () => tick((n) => n + 1); window.addEventListener('alchemy-vars', on); return () => window.removeEventListener('alchemy-vars', on) }, []) // the preview told us what a token is in its theme
  const btn = useRef(null)
  const ref = /^var\(\s*--([\w-]+)/.exec(value.trim())
  const tok = ref ? byId.get(ref[1]) : null
  const live = ref && typeof window !== 'undefined' ? window.__alchemyVars?.['--' + ref[1]] : '' // what the preview is drawing now (its theme), before any theme of ours
  const sw = ref ? (live || (tok ? inTheme(tok, themeNow(system), byId).swatch ?? tok.swatch : null)) : value.trim() // a token with values only in themes shows its first theme's colour
  // The value a reference ends in: every link followed (a token that points at a token), in the first theme; else what the preview page reported for that variable.
  const end = (() => {
    if (!ref) return ''
    if (live) return live
    let t = tok, seen = new Set()
    for (let i = 0; t && i < 20 && !seen.has(t.id); i++) {
      seen.add(t.id)
      const v = inTheme(t, themeNow(system), byId), nx = /^\{([^{}"]+)\}$|^var\(\s*--([\w-]+)\s*\)$/.exec(String(v.value ?? '').trim())
      if (!nx) return String(v.value ?? '').trim()
      t = byId.get(nx[1] ?? nx[2])
    }
    return (typeof window !== 'undefined' && window.__alchemyVars?.['--' + ref[1]]) || ''
  })()
  return (
    <span className={`value-field${sw ? ' has-swatch' : ''}${icon ? ' has-icon' : ''}${end && end !== value.trim() ? ' has-resolved' : ''}`}>
      {sw && <Swatch value={sw} />}
      {icon && <span className="field-icon" aria-hidden="true">{icon}</span>}
      <span className="edit">
        <textarea rows={1} className={inherited ? 'inherited' : undefined} aria-label={label} disabled={disabled} placeholder={placeholder} value={value} spellCheck={false} autoComplete="off"
          onChange={(e) => onChange(e.target.value.replace(/[\r\n]+/g, ' '))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
          onBlur={(e) => { const v = e.currentTarget.value.trim(); if (type === 'dimension' && /^-?\d*\.?\d+$/.test(v) && Number(v) !== 0) onChange(`${v}px`); else if (v !== e.currentTarget.value) onChange(v) }} />
      </span>
      {end && end !== value.trim() && <span className="field-resolved" title={`${ref[0]}) is ${end}`}>{ref[1]} = {end}</span>}
      {!disabled && <button type="button" className="link-btn" ref={btn} aria-label={`Use a token for ${label}`} title="Link to a token" onClick={() => setAt(btn.current.getBoundingClientRect())}><Link2 size={14} /></button>}
      {at && <LinkPicker token={{ id: '', type }} tokens={system.tokens} byId={byId} theme={themeNow(system)} anchor={at} hint={hint} title={`Use a token for ${label}`}
        onClose={() => setAt(null)} onReset={onReset ? () => { setAt(null); onReset() } : undefined} onPick={(id) => { setAt(null); onChange(referenceTo(id, true)) }} onCreate={() => { setAt(null); onNew(onChange) }} />}
    </span>
  )
}

// The border's parts can each come from a different line (a `border` shorthand and a `border-color`): the part's value, and the lines to
// change for the values now in the fields (one change per line, even when width and style share a `border` line).
/** Width and height as Figma shows them: each its own field. */
const LINES = (d) => Object.keys(d).filter((k) => k !== 'home')
const dimsOf = (d) => Object.fromEntries(LINES(d).map((k) => [k, d[k].base ?? d[k].declared]))
function sizeChanges(dims, now, applied = {}) {
  const out = []
  for (const k of LINES(dims)) {
    const d = dims[k], v = now[k].trim(), name = d.name ?? k
    if (!v || v === (applied[k] ?? d.base ?? d.declared)) continue
    if (d.declared && d.file) out.push({ file: d.file, selector: d.selector, prop: name, declared: applied[k] ?? d.declared, value: v, dim: k })
    else out.push({ file: dims.home?.file ?? '', selector: dims.home?.selector ?? '', prop: name, declared: applied[k] ?? '', value: v, dim: k })
  }
  return out
}
const partVal = (d, part) => (!d.prop ? '' : d.prop === 'border' ? parseBorder(d.declared)[part] : d.declared)
const borderOf = (parts) => Object.fromEntries(parts.map((p) => [p.part, partVal(p, p.part)]))
function borderChanges(parts, border, scope, rule, applied = {}) {
  const groups = new Map(), adds = []
  for (const p of parts) {
    if ((applied[p.part] ?? partVal(p, p.part)) === border[p.part]) continue
    let d = p.prop && p.file ? p : null
    if (scope === 'state' && rule) {
      // The held state's own rule: its own line when the part already comes from it, else a line of its own.
      if (!p.state) { adds.push({ file: rule.file, selector: rule.selector, prop: `border-${p.part}`, declared: '', value: border[p.part], parts: [p.part], add: true }); continue }
    } else if (p.state) d = p.alt ? { ...p.alt, part: p.part } : null // all states: the base rule's line
    if (!d) { adds.push({ file: '', selector: '', prop: `border-${p.part}`, declared: '', value: border[p.part], parts: [p.part], add: true }); continue } // nothing sets this part yet: a line of its own in the component's rule
    const k = `${d.file}|${d.selector}|${d.prop}`
    if (!groups.has(k)) groups.set(k, { d, set: {} })
    groups.get(k).set[p.part] = border[p.part]
  }
  return [...[...groups.values()].map(({ d, set }) => ({ file: d.file, selector: d.selector, prop: d.prop, declared: d.declared, parts: Object.keys(set), value: d.prop === 'border' ? writeBorder({ ...parseBorder(d.declared), ...set }) : Object.values(set)[0] })), ...adds]
}

export default function StyleEdit({ row, system, byId, onEdit, groups, onApplied, onRow }) {
  // A state is held and the value comes from a base rule: the edit can go to every state (the base rule) or to the held state's own rule.
  const stateful = !!row.stateHome && !row.parts
  const [only, setOnly] = useState(stateful && row.label !== 'Transition') // a transition is for the resting rule unless asked: there it animates both ways
  const [pscope, setPscope] = useState(row.stateRule ? 'state' : 'all') // for a border, whose parts are each a line of their own
  const [applied, setApplied] = useState({})
  const inState = only && stateful
  const parted = row.label === 'Border' && !!row.parts && !(row.empty && !row.declared) // each part of the border edited in the line that sets it
  const known = EDITABLE.test(row.prop || '') // a shorthand such as `font` isn't written as it is: its longhand goes last in the same rule
  const adding = !parted && (inState || (!row.declared && !row.prop && !!ADDS[row.label]) || (row.empty && !row.declared) || (!!row.prop && !known && !!ADDS[row.label])) // a value written as transparent is a value to change, not nothing
  const prop = parted ? 'border' : inState || adding ? ((known ? row.prop : '') || ADDS[row.label]) : row.prop
  const own = row.declared && row.file ? { file: row.file, selector: row.selector } : null
  const named = parted ? row.parts.find((x) => x.file) : inState ? row.stateHome : adding ? (!known && own ? own : row.home) : own
  const where = named || (row.classes?.length || row.trail?.length ? { file: '', selector: '' } : null) // nothing names a rule: the app finds the part's own rule from its classes and ancestors
  const longSide = /^(margin|padding)-(top|right|bottom|left)$/.exec(prop || '') // one side written on its own line: show all four, edit that one
  const sized = row.label === 'Size' && !!row.dims // width and height, each a line of its own
  // A margin or padding written on one side's own line: all four sides are fields; the others get a line of their own in the same rule.
  const lineDims = sized ? row.dims : longSide ? (() => {
    const base = longSide[1], now = toSides(row.value || '') ?? ['', '', '', '']
    return { ...Object.fromEntries(['top', 'right', 'bottom', 'left'].map((k, i) => [k, k === longSide[2] ? { name: `${base}-${k}`, declared: row.declared, file: row.file, selector: row.selector } : { name: `${base}-${k}`, declared: '', base: now[i], file: '', selector: '' }])), home: { file: row.file, selector: row.selector } }
  })() : null
  const lined = !!lineDims
  const kind = lined ? (sized ? 'size' : 'sidelines') : parted || (adding && prop === 'border') ? 'border' : kindOf(prop)
  const start = lined ? LINES(lineDims).map((k) => lineDims[k].base ?? lineDims[k].declared).join('|') : parted ? writeBorder(borderOf(row.parts)) : (known ? row.declared : '') || (adding && (kind === 'sides' || !known) && !row.empty ? row.value : '') // what the fields start as and what "unchanged" means
  const planned = adding ? '' : start // what is written in the rule now
  const [sides, setSides] = useState(() => (kind === 'sides' ? toSides(start) : null))
  const [border, setBorder] = useState(() => (kind === 'border' ? (parted ? borderOf(row.parts) : start ? parseBorder(start) : { width: '1px', style: 'solid', color: '' }) : null))
  const radius = prop === 'border-radius'
  // As in Figma: corner radius is one field or four; padding and margin are two (horizontal, vertical) or four. The first view fits the value.
  const [mode, setMode] = useState(() => !sides ? 'one' : radius ? (new Set(sides).size > 1 ? 'four' : 'one') : (sides[0] === sides[2] && sides[1] === sides[3] ? 'pair' : 'four'))
  const [entries, setEntries] = useState(() => (kind === 'transition' ? parseTransitions(start) : null))
  const [dims, setDims] = useState(() => (lined ? dimsOf(lineDims) : null))
  const [appliedDims, setAppliedDims] = useState({})
  const [one, setOne] = useState(start)
  const [plan, setPlan] = useState(null) // { edit, selector } | { error }
  const [state, setState] = useState({ busy: false, error: '', done: '' })
  const [creating, setCreating] = useState(null) // the setter to give the new token's reference to
  const shown = <code>{row.declared || row.value || 'None'}</code>
  const value = lined ? LINES(lineDims).map((k) => dims[k]).join('|') : kind === 'sides' ? (sides ? fromSides(mode === 'four' ? sides : mode === 'pair' ? [sides[0], sides[1], sides[0], sides[1]] : Array(4).fill(sides[0])) : '') : kind === 'border' ? (border ? writeBorder(border) : '') : kind === 'transition' ? writeTransitions(entries) : one.trim()
  const live = true // Adam, 2026-12-29: a changed value is written at once, with no diff to confirm (Undo is in the header)
  const latest = useRef(value)
  latest.current = value
  // The change is checked as soon as the value changes (a token picked, or typing paused): no separate review step.
  useEffect(() => {
    setPlan(null) // a plan made for an earlier value is never left to be applied
    if ((!lined && (!where || !prop)) || !value || norm(value) === norm(start)) return
    const t = setTimeout(preview, 350)
    return () => clearTimeout(t)
  }, [value, inState, pscope])
  // Live edits (Build tab): a checked change is written at once.
  useEffect(() => { if (live && plan?.edit && !plan.error && !state.busy) apply() }, [plan, live])
  // Undo, redo or another edit can change the file under this drawer: read what it says now and show that.
  const rev = `${system.history?.head ?? ''}|${system.history?.undo ?? ''}|${system.history?.redo ?? ''}`
  const seen = useRef(rev)
  useEffect(() => {
    if (seen.current === rev || !where || !prop || parted || lined) return
    seen.current = rev
    post({ action: 'style-now', id: system.id, file: where.file, prop, selector: where.selector }).then((d) => {
      if (d.declared === undefined || d.declared === (adding ? '' : row.declared)) return
      onRow?.({ ...row, declared: d.declared, value: d.declared, empty: !d.declared, tokens: [], home: row.home ?? { file: row.file, selector: row.selector }, rev: (row.rev ?? 0) + 1 })
    }).catch(() => {})
  }, [rev])
  if (!lined && (!where || !prop)) return <>{shown}<p className="hint">This can’t be tied to one place in the code. Ask chat to change it.</p></>
  if (kind === 'sides' && !sides) return <>{shown}<p className="hint">This value is written in a way that can’t be edited here. Ask chat to change it.</p></>
  if (kind === 'border' && !border.width && !border.style && !border.color && !adding) return <>{shown}<p className="hint">This border is written in a way that can’t be edited here. Ask chat to change it.</p></>

  const setSide = (i) => (v) => setSides((s) => s.map((x, j) => (j === i ? v : x)))
  const common = { system, byId, hint: hintOfProp(prop), onNew: (f) => setCreating(() => f) }
  const names = radius ? CORNERS : SIDES
  const dirty = () => setState((x) => ({ ...x, done: '' }))

  async function preview() {
    const asked = value
    const changesNow = lined ? sizeChanges(lineDims, dims, appliedDims) : parted ? borderChanges(row.parts, border, pscope, row.stateRule, applied) : null
    if ((parted || lined) && !changesNow.length) { setPlan(null); setState({ busy: false, error: '', done: '' }); return }
    setState({ busy: true, error: '', done: '' })
    let next
    try {
      const d = await post(parted || lined
        ? { action: 'style-plan', id: system.id, changes: changesNow.map((c) => ({ ...c, classes: row.classes, files: row.files, trail: row.trail })) }
        : { action: 'style-plan', id: system.id, file: where.file, prop, declared: planned, value: asked, selector: where.selector, classes: row.classes, files: row.files, trail: row.trail })
      const bad = d.rows?.find((r) => !r.ok)
      next = bad ? { error: bad.error } : d
    } catch (e) { next = { error: e.message } }
    if (latest.current !== asked) return // the value moved on while this was checked
    setPlan(next); setState({ busy: false, error: '', done: '' })
  }
  async function apply() {
    setState({ busy: true, error: '', done: '' })
    try {
      const tell = (busy) => window.dispatchEvent(new CustomEvent('alchemy-preview-busy', { detail: { source: 'style', busy } }))
      tell(true) // the preview shows a loading animation until it has redrawn from the file (or 8 s)
      const off = () => { clearTimeout(tm); window.removeEventListener('alchemy-layer-tree', off); tell(false) }
      const tm = setTimeout(off, 8000); window.addEventListener('alchemy-layer-tree', off, { once: true })
      let d
      try { d = await post({ action: 'code-apply', id: system.id, edits: plan.edits ?? [plan.edit] }) } catch (e) { off(); throw e }
      onApplied?.(system.id, d.system)
      if (lined) {
        const done = sizeChanges(lineDims, dims, appliedDims)
        setAppliedDims((a) => ({ ...a, ...Object.fromEntries(done.map((c) => [c.dim, c.value])) }))
        if (sized) onRow?.({ ...row, dims: { ...row.dims, ...Object.fromEntries(done.map((c) => [c.dim, { ...row.dims[c.dim], prop: c.prop, declared: c.value, file: c.file, selector: c.selector }])) } })
      } else if (parted) {
        const done = borderChanges(row.parts, border, pscope, row.stateRule, applied)
        setApplied((a) => ({ ...a, ...Object.fromEntries(done.flatMap((c) => c.parts.map((n) => [n, border[n]]))) }))
        onRow?.({ ...row, parts: row.parts.map((x) => {
          const add = done.find((y) => y.add && y.parts.includes(x.part))
          if (add) return { ...x, prop: add.prop, declared: add.value, file: add.file, selector: add.selector, state: true }
          const c = done.find((y) => !y.add && y.file === x.file && y.selector === x.selector && y.prop === x.prop)
          return c ? { ...x, declared: c.value } : x
        }) })
      } else onRow?.({ ...row, prop, empty: false, declared: value, value, tokens: [], file: `${system.repo.dir}/${plan.edit.file}`, ...(inState ? { selector: row.stateHome.selector, stateHome: null } : {}) })
      setPlan(null); setState({ busy: false, error: '', done: '' })
    } catch (e) { setState({ busy: false, error: e.message, done: '' }) }
  }

  return (
    <div className="style-edit">
      {row.alt && !row.parts && <div className="style-row style-scope" role="group" aria-label="Where to write it">
        {[['all', 'All states'], ['state', `${STATE_LABEL[row.state] ?? row.state} only`]].map(([k, label]) => (
          <button key={k} type="button" className="button" aria-pressed={row.scope === k}
            onClick={() => { if (row.scope !== k) onRow?.({ ...row, ...row.alt, alt: { declared: row.declared, file: row.file, selector: row.selector, prop: row.prop, scope: row.scope, state: row.state }, scope: k, rev: (row.rev ?? 0) + 1 }) }}>{label}</button>))}
      </div>}
      {stateful && <div className="style-row style-scope" role="group" aria-label="Where to write it">
        <button type="button" className="button" aria-pressed={!only} onClick={() => { setOnly(false); setPlan(null) }}>All states</button>
        <button type="button" className="button" aria-pressed={only} onClick={() => { setOnly(true); setPlan(null) }}>{STATE_LABEL[row.stateHome.state] ?? row.stateHome.state} only</button>
      </div>}
      {kind === 'size' && <>
        <div className="fig-sides">
          {['width', 'height'].map((k) => {
            const d = row.dims[k], missing = !d.declared && !appliedDims[k]
            return <Field key={k} label={k === 'width' ? 'Width' : 'Height'} icon={<b className="dim-letter">{k === 'width' ? 'W' : 'H'}</b>} value={dims[k]} placeholder={missing ? `Auto · ${d.computed}px from ${k === 'width' ? 'the layout or content' : 'the content'}` : ''}
              onChange={(x) => { setDims((a) => ({ ...a, [k]: x })); dirty() }} type="dimension" {...common} />
          })}
        </div>
      </>}
      {kind === 'sides' && (() => {
        const sideField = (i, label, icon, v, set) => <Field key={label} label={`${row.label} ${label}`} icon={icon} value={v} onChange={(x) => { set(x); dirty() }} type={typeOf(prop)} {...common} />
        const toggle = () => {
          if (mode === 'four') setSides(radius ? Array(4).fill(sides[0]) : [sides[0], sides[1], sides[0], sides[1]])
          setMode(mode === 'four' ? (radius ? 'one' : 'pair') : 'four'); dirty()
        }
        const label = radius ? 'Each corner' : 'Each side'
        return <>
          <div className="fig-sides">
            {mode === 'one' && sideField(0, 'all corners', <Scan size={14} />, sides[0], (x) => setSides(Array(4).fill(x)))}
            {mode === 'pair' && <>
              {sideField(1, 'horizontal', <Columns2 size={14} />, sides[1], (x) => setSides((a) => [a[0], x, a[2], x]))}
              {sideField(0, 'vertical', <Rows2 size={14} />, sides[0], (x) => setSides((a) => [x, a[1], x, a[3]]))}
            </>}
            {mode === 'four' && GRID_ORDER[radius ? 'radius' : 'sides'].map((i) => sideField(i, names[i].toLowerCase(), radius ? <Corner i={i} /> : SIDE_ICON[i], sides[i], setSide(i)))}
            <button type="button" className="icon-btn fig-toggle" aria-pressed={mode === 'four'} aria-label={mode === 'four' ? (radius ? 'Use one value for all corners' : 'Use horizontal and vertical values') : label.replace('Each', 'Edit each')} title={mode === 'four' ? (radius ? 'One value' : 'Horizontal and vertical') : label}
              onClick={toggle}>{radius ? <Scan size={16} /> : <Square size={16} />}</button>
          </div>
          {mode === 'four' && <p className="muted style-note">Written as <code>{fromSides(sides)}</code></p>}
        </>
      })()}
      {parted && row.stateRule && <div className="style-row style-scope" role="group" aria-label="Where to write it">
        <button type="button" className="button" aria-pressed={pscope === 'all'} onClick={() => { setPscope('all'); setPlan(null) }}>All states</button>
        <button type="button" className="button" aria-pressed={pscope === 'state'} onClick={() => { setPscope('state'); setPlan(null) }}>{STATE_LABEL[row.stateRule.state] ?? row.stateRule.state} only</button>
      </div>}
      {kind === 'border' && <>
        <div className="style-row"><span className="style-name">Width</span><Field label="Border width" value={border.width} onChange={(v) => { setBorder({ ...border, width: v }); dirty() }} type="dimension" {...common} /></div>
        <div className="style-row"><span className="style-name">Style</span><Select className="select" aria-label="Border style" value={border.style} onChange={(e) => { setBorder({ ...border, style: e.target.value }); dirty() }}>{['solid', 'dashed', 'dotted', 'double'].map((s) => <option key={s}>{s}</option>)}{border.style && !['solid', 'dashed', 'dotted', 'double'].includes(border.style) && <option>{border.style}</option>}</Select></div>
        <div className="style-row"><span className="style-name">Colour</span><Field label="Border colour" value={border.color} onChange={(v) => { setBorder({ ...border, color: v }); dirty() }} type="color" {...common} /></div>
      </>}
      {kind === 'transition' && stateful && <p className="muted style-note">{only ? `${STATE_LABEL[row.stateHome.state] ?? row.stateHome.state} only: animates going into that state.` : 'All states: animates both ways.'}</p>}
      {kind === 'transition' && <>
        {entries.length === 0 && <p className="muted style-note">No transitions. Add one to animate a change.</p>}
        {entries.map((t, i) => {
          const set = (k) => (v) => { setEntries((all) => all.map((x, j) => (j === i ? { ...x, [k]: v, edited: true } : x))); dirty() }
          return (
            <div className="style-transition" key={i} role="group" aria-label={`Transition ${i + 1}`}>
              <div className="style-row style-t-head"><span className="style-name">Transition {i + 1}</span>
                <button type="button" className="icon-btn" aria-label={`Remove transition ${i + 1}`} onClick={() => { setEntries((all) => all.filter((_, j) => j !== i)); dirty() }}><X size={14} /></button></div>
              <div className="style-row"><span className="style-name">Property</span>
                <span className="edit"><input type="text" aria-label="Property" list="transition-props" value={t.property} placeholder="all" onChange={(e) => set('property')(e.target.value)} spellCheck={false} autoComplete="off" /></span></div>
              <div className="style-row"><span className="style-name">Duration</span><Field label={`Duration ${i + 1}`} value={t.duration} onChange={set('duration')} type="other" {...common} /></div>
              <div className="style-row"><span className="style-name">Easing</span><Field label={`Easing ${i + 1}`} value={t.easing} onChange={set('easing')} type="other" {...common} /></div>
              <div className="style-row"><span className="style-name">Delay</span><Field label={`Delay ${i + 1}`} value={t.delay} onChange={set('delay')} type="other" {...common} /></div>
            </div>
          )
        })}
        <datalist id="transition-props">{['all', 'opacity', 'transform', 'background-color', 'color', 'border-color', 'border-radius', 'box-shadow', 'width', 'height', 'min-width', 'padding', 'margin'].map((x) => <option key={x} value={x} />)}</datalist>
        <button type="button" className="button" onClick={() => { setEntries((all) => [...all, { property: '', duration: '150ms', easing: 'ease', delay: '', edited: true }]); dirty() }}><Plus size={13} /> Add transition</button>
      </>}
      {kind === 'sidelines' && <div className="fig-sides">{[3, 0, 1, 2].map((i) => { const k = ['top', 'right', 'bottom', 'left'][i]
        return <Field key={k} label={`${row.label} ${k}`} icon={SIDE_ICON[i]} value={dims[k]} onChange={(v) => { setDims((a) => ({ ...a, [k]: v })); dirty() }} type={typeOf(prop)} {...common} /> })}</div>}
      {kind === 'one' && <div className="style-row"><Field label={row.label} value={one} onChange={(v) => { setOne(v); dirty() }} type={typeOf(prop)} {...common} /></div>}

      {plan?.error && <p className="change-error" role="alert">{plan.error}</p>}
      {!live && (plan?.edits ?? (plan?.edit ? [plan.edit] : [])).map((e, i) => <div key={i}>
        <code className="code-file">{e.file}</code>
        <pre className="diff"><code>{e.find.split('\n').map((l, n) => <span className="del" key={`d${n}`}>{`- ${l}\n`}</span>)}{e.replace.split('\n').map((l, n) => <span className="add" key={`a${n}`}>{`+ ${l}\n`}</span>)}</code></pre>
      </div>)}
      {!live && plan?.edit && <p className="change-note">Not checked by a build. Check it in the preview.</p>}
      {state.busy && !plan && <p className="muted" role="status">Checking…</p>}
      {state.error && <p className="change-error" role="alert">{state.error}</p>}
      {state.done && <p className="change-status" role="status">{state.done}</p>}
      <div className="change-actions">
        {!live && plan?.edit && <><button type="button" className="button" disabled={state.busy} onClick={() => onRow?.({ ...row, rev: (row.rev ?? 0) + 1 })}>Cancel</button><button type="button" className="button primary" disabled={state.busy} onClick={apply}>{state.busy ? 'Applying…' : 'Apply'}</button></>}
      </div>
      {creating && <NewToken prefix="" css={true} groups={groups} words={groupWords(system.tokens)} onClose={() => setCreating(null)}
        onCreate={async ({ name, type, value: v, group }) => { const message = await onEdit({ tokenId: name, field: 'add', type, text: v, hand: true, group, quiet: true }); if (message) return message; creating(referenceTo(name, true)) }} />}
    </div>
  )
}
