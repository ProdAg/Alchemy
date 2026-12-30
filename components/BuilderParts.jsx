'use client'
// The parts of the component builder (Change 27): the layer tree, the Figma-style properties, the states, and a small search picker.
import { useEffect, useRef, useState, useId } from 'react'
import { Check, ChevronDown, ChevronRight, ChevronUp, Component as ComponentIcon, Copy, Eye, EyeOff, Frame, Image as ImageIcon, Pencil, Plus, Scan, Search, Trash2, Type, X } from 'lucide-react'
import { Field, Corner, SIDE_ICON } from './StyleEdit'
import Select from './Select'
import { HINT_OF } from '../lib/token-hints.mjs'
import { canAdd, find, parentOf, styleIn, tsTypeOk } from '../lib/component-spec.mjs'
import { fromSides, toSides } from '../lib/style-value.mjs'

const TYPE_ICON = { frame: Frame, text: Type, icon: ImageIcon, component: ComponentIcon }

/** A button that opens a searchable list. `items` are { key, label }; `onPick(key)`. */
export function Picker({ label, items, onPick, children, disabled, className = 'button' }) {
  const pop = useRef(null)
  const [q, setQ] = useState('')
  const shown = items.filter((i) => i.label.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 200)
  const id = `pick-${useId()}`
  return (
    <>
      <button type="button" className={className} popoverTarget={id} disabled={disabled} aria-label={label}
        onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setQ(''); Object.assign(pop.current.style, { inset: `${r.bottom + 4}px auto auto ${Math.max(8, Math.min(r.left, window.innerWidth - 268))}px` }) }}>{children}</button>
      <div id={id} className="menu cb-picker" popover="auto" ref={pop}>
        <label className="field"><Search size={14} aria-hidden="true" /><span className="sr">{`Search ${label.toLowerCase()}`}</span>
          <input type="search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <div className="cb-picker-list">
          {shown.length ? shown.map((i) => <button type="button" key={i.key} className="row" onClick={() => { pop.current.hidePopover(); onPick(i.key) }}>{i.thumb && <img className="cb-thumb" src={i.thumb} alt="" width="20" height="20" loading="lazy" />}<span className="label">{i.label}</span></button>) : <p className="hint">Nothing found.</p>}
        </div>
      </div>
    </>
  )
}

/** One choice out of a few, as a row of buttons. */
export function Seg({ label, value, options, onChange }) {
  return (
    <div className="cb-seg" role="group" aria-label={label}>
      {options.map(([v, text, title]) => <button type="button" key={v} className="cb-seg-btn" aria-pressed={value === v} title={title ?? text} onClick={() => onChange(value === v ? '' : v)}>{text}</button>)}
    </div>
  )
}

const Row = ({ label, children }) => <div className="cb-row"><span className="cb-label">{label}</span><div className="cb-controls">{children}</div></div>
/** A section of the properties. `fold` makes it collapsible, closed until opened. */
const Group = ({ title, children, fold = false }) => (fold ? <details className="cb-group cb-fold"><summary>{title}</summary>{children}</details> : <section className="cb-group"><h4>{title}</h4>{children}</section>)

/** Padding, margin or corner radius: one field, or four with the toggle. Empty parts count as 0. */
function Sides({ label, names, value, onChange, field, hint, inh = {} }) {
  const sides = toSides(value || '') ?? ['', '', '', '']
  const [four, setFour] = useState(() => !sides.every((s) => s === sides[0]))
  const set = (i, v) => { const next = sides.map((s) => s || '0'); next[i] = v || '0'; onChange(next.every((s) => s === '0') ? '' : fromSides(next)) }
  const corners = label === 'Corner radius'
  const order = corners ? [0, 1, 3, 2] : [3, 0, 1, 2]
  return (
    <div className="cb-sides">
      {four ? <div className="cb-four">{order.map((i) => field({ hint, ...inh, label: `${label} ${names[i].toLowerCase()}`, icon: corners ? <Corner i={i} /> : SIDE_ICON[i], value: sides[i], onChange: (v) => set(i, v) }))}</div>
        : field({ hint, ...inh, label, icon: <Scan size={14} />, value: sides[0], onChange: (v) => onChange(v.trim() === '' ? '' : v) })}
      <button type="button" className="icon-btn" aria-pressed={four} aria-label={four ? `One ${label.toLowerCase()} for all sides` : `${label} per side`} title={four ? 'One value' : 'Per side'} onClick={() => setFour(!four)}>{four ? '▣' : '⊞'}</button>
    </div>
  )
}

/** A text style: a typography token, or (in a working copy) a CSS variable holding a font shorthand, "weight size / line-height family". */
const SHORTHAND = /(^|\s)(var\([^)]*\)|[\d.]+[a-z%]*)\s*\/\s*(var\([^)]*\)|[\d.]+[a-z%]*)(\s|$)/
export const isTextStyle = (t) => t.type === 'typography' || (t.type === 'other' && /font|text|type|heading/.test(t.id) && SHORTHAND.test(t.raw ?? Object.values(t.themes ?? {})[0] ?? ''))

const DEFAULT_NAME = { frame: 'Frame', text: 'Text', icon: 'Icon', component: 'Component' }
/** What a layer is called in the list: its name, which starts as its type (Frame, Text, Icon, Component). Rename it with a right-click. */
const labelOf = (n) => n.name

/** The layer tree. Drag to move; right-click for Rename (the label turns into a field), Duplicate and Delete. */
export function Layers({ origins = {}, root, sel, stateId = null, onToggle, onSelect, onDeselect, onDrop, onRename, onDuplicate, onRemove }) {
  const [drag, setDrag] = useState(null), [over, setOver] = useState(null) // over: { id, where }
  const [renaming, setRenaming] = useState(null), [menuFor, setMenuFor] = useState(null)
  const menu = useRef(null)
  useEffect(() => { if (menuFor) menu.current?.showPopover() }, [menuFor])
  const rows = []
  const walk = (n, depth) => { rows.push([n, depth]); n.children.forEach((c) => walk(c, depth + 1)) }
  walk(root, 0)
  const commit = (n, value) => { setRenaming(null); const v = value.trim().slice(0, 60); if (v && v !== n.name) onRename(n.id, v) }
  const isRoot = menuFor?.id === root.id
  return (
    <>
    <ul className="cb-layers" aria-label="Layers">
      {rows.map(([n, d]) => {
        const Icon = TYPE_ICON[n.type]
        const label = labelOf(n), hidden = styleIn(n, stateId).hidden === 'true'
        const box = n.type === 'frame' || n.type === 'component'
        if (renaming === n.id) return (
          <li key={n.id}><div className="cb-layer renaming" style={{ paddingLeft: 8 + d * 14 }}><Icon size={13} aria-hidden="true" />
            <input className="cb-rename" aria-label="Layer name" autoFocus defaultValue={n.name} onFocus={(e) => e.target.select()} maxLength={60}
              onKeyDown={(e) => { if (e.key === 'Enter') commit(n, e.currentTarget.value); if (e.key === 'Escape') setRenaming(null) }} onBlur={(e) => commit(n, e.currentTarget.value)} /></div></li>)
        const whereAt = (e) => { const r = e.currentTarget.getBoundingClientRect(), y = (e.clientY - r.top) / r.height; return n.id === root.id ? 'inside' : !box ? (y < 0.5 ? 'before' : 'after') : y < 0.25 ? 'before' : y > 0.75 ? 'after' : 'inside' }
        return <li key={n.id} className="cb-lrow"><button type="button" data-layer={n.id} aria-current={sel === n.id ? 'true' : undefined} className={`cb-layer${hidden ? ' dim' : ''}`} data-drop={over?.id === n.id ? over.where : undefined} style={{ paddingLeft: 8 + d * 14 }} onClick={() => (sel === n.id && onDeselect ? onDeselect() : onSelect(n.id))}
          onContextMenu={(e) => { e.preventDefault(); onSelect(n.id); setMenuFor({ id: n.id, x: e.clientX, y: e.clientY }) }} onDoubleClick={() => setRenaming(n.id)} onKeyDown={(e) => { if (e.key === 'F2') setRenaming(n.id) }}
          draggable={n.id !== root.id} onDragStart={(e) => { setDrag(n.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', n.id) }} onDragEnd={() => { setDrag(null); setOver(null) }}
          onDragOver={(e) => { if (!drag) return; e.preventDefault(); const where = whereAt(e); if (over?.id !== n.id || over.where !== where) setOver({ id: n.id, where }) }}
          onDrop={(e) => { e.preventDefault(); if (drag) onDrop(drag, n.id, whereAt(e)); setDrag(null); setOver(null) }}><Icon size={13} aria-hidden="true" /><span>{label}</span>{origins[n.id] && <span className="cb-from" title={`Drawn by ${origins[n.id].name}. An edit changes the ${origins[n.id].name} component${origins[n.id].uses ? `, used in ${origins[n.id].uses} place${origins[n.id].uses > 1 ? 's' : ''}` : ''}.`}>from {origins[n.id].name}{origins[n.id].uses ? ` · ${origins[n.id].uses}` : ''}</span>}</button>
          {n.id !== root.id && <button type="button" className={`icon-btn cb-eye${hidden ? ' on' : ''}`} aria-label={`${hidden ? 'Show' : 'Hide'} ${label}${stateId ? ' in this state' : ''}`} title={`${hidden ? 'Show' : 'Hide'}${stateId ? ' in this state' : ''}`} onClick={() => onToggle?.(n.id)}>{hidden ? <EyeOff size={13} /> : <Eye size={13} />}</button>}</li>
      })}
    </ul>
    {menuFor && <div className="menu cb-context" popover="auto" ref={menu} role="menu" aria-label="Layer" style={{ inset: `${Math.min(menuFor.y, window.innerHeight - 140)}px auto auto ${Math.min(menuFor.x, window.innerWidth - 200)}px`, width: 180 }} onToggle={(e) => { if (e.newState === 'closed') setMenuFor(null) }}>
      <button type="button" role="menuitem" className="row" onClick={() => { const id = menuFor.id; menu.current.hidePopover(); setRenaming(id) }}><Pencil size={15} /><span className="label">Rename</span></button>
      <button type="button" role="menuitem" className="row" disabled={isRoot} onClick={() => { const id = menuFor.id; menu.current.hidePopover(); onDuplicate(id) }}><Copy size={15} /><span className="label">Duplicate</span></button>
      <button type="button" role="menuitem" className="row danger-row" disabled={isRoot} onClick={() => { const id = menuFor.id; menu.current.hidePopover(); onRemove(id) }}><Trash2 size={15} /><span className="label">Delete</span></button>
    </div>}
    </>
  )
}

/** The Add menu: one searchable list of Frame, Text, Icon (a flyout of every icon, with its own search) and every component of the system. */
function AddMenu({ disabled, components, icons, onPick }) {
  const pop = useRef(null), iconRow = useRef(null), id = `add-${useId()}`
  const [q, setQ] = useState(''), [iq, setIq] = useState(''), [fly, setFly] = useState(null) // fly: { left, top } of the icon flyout
  const timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  const match = (label) => label.toLowerCase().includes(q.trim().toLowerCase())
  const done = (type, extra) => { pop.current.hidePopover(); setFly(null); onPick(type, extra) }
  const openFly = () => {
    clearTimeout(timer.current)
    const r = iconRow.current?.getBoundingClientRect(), m = pop.current?.getBoundingClientRect()
    if (!r || !m) return
    const room = window.innerWidth - m.right - 8
    setFly({ left: room >= 240 ? m.right - 2 : Math.max(8, m.left - 262), top: Math.max(8, Math.min(r.top - 6, window.innerHeight - 340)) })
  }
  const later = () => { clearTimeout(timer.current); timer.current = setTimeout(() => setFly(null), 250) }
  const shownIcons = icons.filter((i) => i.name.toLowerCase().includes(iq.trim().toLowerCase())).slice(0, 300)
  return (
    <>
      <button type="button" className="icon-btn cb-add" popoverTarget={id} disabled={disabled} aria-label="Add layer" title="Add layer"
        onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setQ(''); setIq(''); setFly(null); Object.assign(pop.current.style, { inset: `${r.bottom + 4}px auto auto ${Math.max(8, Math.min(r.right - 250, window.innerWidth - 258))}px` }) }}><Plus size={15} /></button>
      <div id={id} className="menu cb-picker cb-addmenu" popover="auto" ref={pop} onToggle={(e) => { if (e.newState === 'closed') setFly(null) }}>
        <label className="field"><Search size={14} aria-hidden="true" /><span className="sr">Search layers</span>
          <input type="search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <div className="cb-picker-list cb-add-list" onMouseEnter={() => clearTimeout(timer.current)}>
          {match('Frame') && <button type="button" className="row" onClick={() => done('frame')}><span className="label">Frame</span></button>}
          {match('Text') && <button type="button" className="row" onClick={() => done('text')}><span className="label">Text</span></button>}
          {match('Icon') && <button type="button" className="row" ref={iconRow} aria-haspopup="menu" aria-expanded={!!fly} disabled={!icons.length} title={icons.length ? undefined : 'No icons are loaded. Add them in the Icons view.'}
            onMouseEnter={openFly} onMouseLeave={later} onFocus={openFly} onClick={openFly} onKeyDown={(e) => { if (e.key === 'ArrowRight') { e.preventDefault(); openFly() } }}><span className="label">Icon</span><ChevronRight size={14} aria-hidden="true" /></button>}
          {components.filter((c) => match(c.name)).slice(0, 200).map((c) => <button type="button" key={c.id ?? c.name} className="row" onMouseEnter={later} onClick={() => done('component', { component: c.name })}><span className="label">{c.name}</span></button>)}
          {!match('Frame') && !match('Text') && !match('Icon') && !components.some((c) => match(c.name)) && <p className="hint">Nothing found.</p>}
        </div>
        {fly && <div className="menu cb-picker cb-icon-fly" role="menu" aria-label="Icons" style={{ left: fly.left, top: fly.top }} onMouseEnter={() => clearTimeout(timer.current)} onMouseLeave={later}>
          <label className="field"><Search size={14} aria-hidden="true" /><span className="sr">Search icons</span>
            <input type="search" placeholder="Search" value={iq} onChange={(e) => setIq(e.target.value)} autoFocus /></label>
          <div className="cb-picker-list">
            {shownIcons.length ? shownIcons.map((i) => <button type="button" key={i.name} className="row" onClick={() => done('icon', { icon: i.name })}><img className="cb-thumb" src={`data:image/svg+xml;utf8,${encodeURIComponent(i.svg)}`} alt="" width="20" height="20" loading="lazy" /><span className="label">{i.name}</span></button>) : <p className="hint">Nothing found.</p>}
          </div>
        </div>}
      </div>
    </>
  )
}

export function LayerTools({ spec, sel, components = [], icons = [], onAdd, onMove, onDuplicate, onRemove }) {
  const parent = (() => { const n = find(spec.root, sel); if (!n) return spec.root.id; return n.type === 'frame' || n.type === 'component' ? n.id : parentOf(spec.root, n.id)?.id ?? spec.root.id })()
  const can = canAdd(spec.root, parent)
  const none = !find(spec.root, sel) // no layer selected
  const isRoot = none || sel === spec.root.id
  return (
    <div className="cb-layers-head">
      <span className="cb-label">Layers</span>
      <div className="cb-tools" role="toolbar" aria-label="Layer actions">
        <button type="button" className="icon-btn" aria-label="Move up" title="Move up" disabled={isRoot} onClick={() => onMove(-1)}><ChevronUp size={15} /></button>
        <button type="button" className="icon-btn" aria-label="Move down" title="Move down" disabled={isRoot} onClick={() => onMove(1)}><ChevronDown size={15} /></button>
        <button type="button" className="icon-btn" aria-label="Duplicate layer" title="Duplicate" disabled={isRoot || !can} onClick={onDuplicate}><Copy size={15} /></button>
        <button type="button" className="icon-btn" aria-label="Delete layer" title="Delete" disabled={isRoot} onClick={onRemove}><Trash2 size={15} /></button>
        <AddMenu disabled={!can} components={components} icons={icons} onPick={(type, extra) => onAdd(type, parent, extra)} />
      </div>
    </div>
  )
}

// Start and End mean different sides in a row and a column, so the buttons say which side. Align is across the direction, Distribute along it.
const VERT = [['flex-start', 'Top', 'Top'], ['center', 'Middle', 'Middle'], ['flex-end', 'Bottom', 'Bottom']], HORIZ = [['flex-start', 'Left', 'Left'], ['center', 'Center', 'Center'], ['flex-end', 'Right', 'Right']]
export const alignOptions = (layout) => [...(/^column/.test(layout) ? HORIZ : VERT), ['stretch', 'Stretch', 'Fill the width or height'], ['baseline', 'Baseline', 'Line up the text']]
export const distributeOptions = (layout) => [...(/^column/.test(layout) ? VERT : HORIZ), ['space-between', 'Between', 'Equal space between'], ['space-around', 'Around', 'Equal space around each'], ['space-evenly', 'Evenly', 'Equal space everywhere']]
const DIRECTIONS = [['row', 'Row', 'Left to right'], ['column', 'Column', 'Top to bottom'], ['grid', 'Grid', 'Rows and columns'], ['none', 'None', 'No auto layout']]

/** The properties of the selected layer, as in Figma. Edits go to the state chosen at the top ("Default" is the layer itself). */
const PropsSection = ({ spec, onSpec }) => <Row label="Props"><PropsEditor spec={spec} onSpec={onSpec} /></Row>
const PROP_TYPE = [['text', 'Text'], ['boolean', 'Yes / no'], ['number', 'Number'], ['enum', 'One of a list'], ['node', 'Content'], ['custom', 'Other type']]
/** The component's own props: what it takes, with a default. Layers can take their text from one, or show only while one is set; a prop value can be a state to design. */
export function PropsEditor({ spec, onSpec }) {
  const list = spec.props ?? []
  const put = (i, fn) => onSpec((s) => ({ ...s, props: (s.props ?? []).map((p, j) => (j === i ? fn(p) : p)) }))
  const taken = new Set(list.map((p) => p.name))
  const add = () => { let n = 'prop', k = 1; while (taken.has(n)) n = `prop${++k}`; onSpec((s) => ({ ...s, props: [...(s.props ?? []), { name: n, type: 'text' }].slice(0, 30) })) }
  return (
    <div className="cb-propset" aria-label="Component props">
      {list.map((p, i) => (
        <div key={i} className="cb-prop cb-prop-edit">
          <input className="cb-input" aria-label={`Prop ${i + 1} name`} value={p.name} onChange={(e) => { const v = e.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 40); if (v && !list.some((q, j) => j !== i && q.name === v)) put(i, (q) => ({ ...q, name: v })) }} />
          <Select className="cb-input" aria-label={`${p.name} type`} value={p.type} onChange={(e) => put(i, (q) => { const t = e.target.value; const r = { name: q.name, type: t }; if (t === 'enum') r.values = q.values?.length ? q.values : ['one', 'two']; if (t === 'custom') r.ts = q.ts || 'string'; return r })}>{PROP_TYPE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
          {p.type === 'custom' && <input className="cb-input" aria-label={`${p.name} TypeScript type`} placeholder="number | 'a' | 'b'" value={p.ts ?? ''} onChange={(e) => { const v = e.target.value; if (tsTypeOk(v) || v === '') put(i, (q) => ({ ...q, ts: v })) }} />}
          {p.type === 'enum' && <input className="cb-input" aria-label={`${p.name} values`} placeholder="a, b, c" value={(p.values ?? []).join(', ')} onChange={(e) => put(i, (q) => { const values = e.target.value.split(',').map((x) => x.trim()).filter((x) => /^[\w .-]{1,40}$/.test(x)); return { ...q, values: values.length ? [...new Set(values)] : q.values, ...(q.default && !values.includes(q.default) ? { default: undefined } : {}) } })} />}
          {p.type === 'enum' && <Select className="cb-input" aria-label={`${p.name} default`} value={p.default ?? ''} onChange={(e) => put(i, (q) => ({ ...q, default: e.target.value || undefined }))}><option value="">No default</option>{(p.values ?? []).map((v) => <option key={v} value={v}>{v}</option>)}</Select>}
          {p.type === 'boolean' && <Select className="cb-input" aria-label={`${p.name} default`} value={p.default === true ? 'true' : p.default === false ? 'false' : ''} onChange={(e) => put(i, (q) => ({ ...q, default: e.target.value === '' ? undefined : e.target.value === 'true' }))}><option value="">No default</option><option value="true">On</option><option value="false">Off</option></Select>}
          {(p.type === 'text' || p.type === 'number') && <input className="cb-input" aria-label={`${p.name} default`} placeholder="No default" value={p.default ?? ''} onChange={(e) => put(i, (q) => { const v = e.target.value; return { ...q, default: v === '' ? undefined : q.type === 'number' ? (Number.isFinite(Number(v)) ? Number(v) : q.default) : v.slice(0, 200) } })} />}
          <button type="button" className="icon-btn" aria-label={`Delete prop ${p.name}`} onClick={() => onSpec((s) => ({ ...s, props: (s.props ?? []).filter((_, j) => j !== i), root: dropRefs(s.root, p.name), states: (s.states ?? []).filter((st) => !String(st.variant ?? '').startsWith(`${p.name}=`)) }))}><Trash2 size={14} /></button>
        </div>
      ))}
      <button type="button" className="button" onClick={add} disabled={list.length >= 30}><Plus size={14} aria-hidden="true" /> Prop</button>
    </div>
  )
}
// A layer that took its text from a prop, or showed only while it was set, no longer does once the prop is gone.
const dropRefs = (n, name) => ({ ...n, ...(n.bind === name ? { bind: undefined } : {}), ...(n.showWhen === name ? { showWhen: undefined } : {}), children: n.children.map((c) => dropRefs(c, name)) })

export function Properties({ spec, node, stateId, system, byId, onNew, components, icons, onStyle, onNode, onStateId, onSpec, nameOk = true, nameLocked = false }) {
  const about = <Group title="Component" fold>
    <Row label="Name"><input className="cb-input" aria-label="Component name" disabled={nameLocked} title={nameLocked ? 'The name stays while editing.' : undefined} placeholder="e.g. Card" value={spec.name} aria-invalid={!!spec.name && !nameOk} onChange={(e) => onSpec((s) => ({ ...s, name: e.target.value.replace(/\s/g, '').slice(0, 40) }), 'name')} /></Row>
    <Row label="What it is for"><textarea className="cb-input" rows={2} aria-label="What it is for" placeholder="Optional" value={spec.description} onChange={(e) => onSpec((s) => ({ ...s, description: e.target.value.slice(0, 600) }), 'desc')} /></Row>
    {spec.states.length > 0 && <Row label="How states relate"><textarea className="cb-input" rows={2} aria-label="How the states relate" placeholder="For example: Disabled can’t be hovered. Loading replaces the label with a spinner." value={spec.relations} onChange={(e) => onSpec((s) => ({ ...s, relations: e.target.value.slice(0, 1500) }), 'relations')} /></Row>}
    <PropsSection spec={spec} onSpec={onSpec} />
  </Group>
  if (!node) return <div className="cb-props">{about}<p className="hint">No layer selected. Select one to edit it.</p></div>
  const state = stateId ? spec.states.find((x) => x.id === stateId) : null
  const st = styleIn(node, stateId)
  const own = stateId ? node.states?.[stateId] ?? {} : node.style
  const set = (k) => (v) => onStyle(k, v)
  // In a state, a value it doesn't set shows the default's, light; a value it does set can be put back with Same as default.
  const inh = (k) => (stateId ? { inherited: !own[k], onReset: own[k] ? () => onStyle(k, '') : undefined } : {})
  const F = (label, key, type, extra = {}) => <Field key={key + label} label={label} value={st[key] ?? ''} onChange={set(key)} type={type} hint={HINT_OF[key]} system={system} byId={byId} onNew={onNew} {...inh(key)} {...extra} />
  const container = node.type === 'frame' || node.type === 'component'
  const comp = node.type === 'component' ? components.find((c) => c.name === node.component) : null
  const propNames = (comp?.props ?? []).filter((p) => !(p in (node.props ?? {})))
  // Only what applies to this kind of layer: text has type and colour, icons and instances have size and spacing, frames have layout and looks.
  const isFrame = node.type === 'frame', isText = node.type === 'text', isRoot = node.id === spec.root.id
  const hasBox = node.type !== 'component' // any layer can have a box: padding, fill, border, radius, shadow
  const textStyles = system.tokens.filter(isTextStyle)
  return (
    <div className="cb-props">
      {about}
      {state && <Group title="State" fold>
        <Row label="Name"><input className="cb-input" aria-label={`Name of ${state.name}`} value={state.name} onChange={(e) => onSpec((x) => ({ ...x, states: x.states.map((y) => (y.id === state.id ? { ...y, name: e.target.value.slice(0, 40) } : y)) }), `${state.id}:n`)} /></Row>
        <Row label="What it does"><textarea className="cb-input" rows={2} aria-label={`What ${state.name} does`} placeholder="What does this state do? When does it show?" value={state.description} onChange={(e) => onSpec((x) => ({ ...x, states: x.states.map((y) => (y.id === state.id ? { ...y, description: e.target.value.slice(0, 600) } : y)) }), `${state.id}:d`)} /></Row>
        <span className="hint">Only changes from Default are kept.</span>
      </Group>}
      <Group title="Layer">
        {typeof node.text === 'string' && (node.type === 'text' || node.text) && <Row label="Text"><textarea className="cb-input" rows={2} aria-label="Text" value={node.text ?? ''} onChange={(e) => { const v = e.target.value.slice(0, 400); onNode((n) => ({ ...n, text: v }), `${node.id}:text`); window.dispatchEvent(new CustomEvent('alchemy-live-attr', { detail: { id: node.id, name: 'text', value: v } })) }} /></Row>}
        {(node.type === 'text' || node.type === 'frame') && (spec.props ?? []).some((q) => q.type !== 'boolean') && <Row label="Text from prop"><Select className="cb-input" aria-label="Text from prop" value={node.bind ?? ''} onChange={(e) => onNode((n) => ({ ...n, bind: e.target.value || undefined }), `${node.id}:bind`)}><option value="">The text above</option>{(spec.props ?? []).filter((q) => q.type !== 'boolean').map((q) => <option key={q.name} value={q.name}>{q.name}</option>)}</Select></Row>}
        {!isRoot && (spec.props ?? []).length > 0 && <Row label="Show when"><Select className="cb-input" aria-label="Show when" value={node.showWhen ?? ''} onChange={(e) => onNode((n) => ({ ...n, showWhen: e.target.value || undefined }), `${node.id}:showWhen`)}><option value="">Always</option>{(spec.props ?? []).map((q) => <option key={q.name} value={q.name}>{q.name} is set</option>)}</Select></Row>}
        {typeof node.placeholder === 'string' && <Row label="Placeholder"><input className="cb-input" aria-label="Placeholder text" value={node.placeholder} onChange={(e) => { const v = e.target.value.slice(0, 200); onNode((n) => ({ ...n, placeholder: v }), `${node.id}:placeholder`); window.dispatchEvent(new CustomEvent('alchemy-live-attr', { detail: { id: node.id, name: 'placeholder', value: v } })) }} /></Row>}
        {node.type === 'icon' && <Row label="Icon"><Picker label="Choose icon" items={icons.map((i) => ({ key: i.name, label: i.name, thumb: `data:image/svg+xml;utf8,${encodeURIComponent(i.svg)}` }))} onPick={(k) => onNode((n) => ({ ...n, icon: k }))}>{node.icon || 'Choose icon'}</Picker></Row>}
        {node.type === 'component' && <Row label="Component"><Picker label="Choose component" items={components.map((c) => ({ key: c.name, label: c.name }))} onPick={(k) => onNode((n) => ({ ...n, component: k, props: {} }))}>{node.component || 'Choose component'}</Picker></Row>}
        {node.type === 'component' && <div className="cb-propset">
          {Object.entries(node.props ?? {}).map(([k, v]) => {
            const opts = comp?.variants?.find((x) => x.name === k)?.values, bool = !opts && (typeof v === 'boolean' || /^(disabled|checked|selected|active|open|loading|required|readOnly|hidden|fullWidth|autoFocus|(is|has)[A-Z]\w*)$/.test(k))
            const put = (val) => onNode((n) => ({ ...n, props: { ...n.props, [k]: val } }), `${node.id}:prop:${k}`)
            return (
              <div key={k} className="cb-prop"><span className="cb-prop-name">{k}</span>
                {opts ? <Select className="cb-input" aria-label={`${k} value`} value={String(v)} onChange={(e) => put(e.target.value)}>{!opts.map(String).includes(String(v)) && <option value={String(v)}>{String(v) || 'Choose…'}</option>}{opts.map((o) => <option key={o} value={String(o)}>{String(o)}</option>)}</Select>
                  : bool ? <Select className="cb-input" aria-label={`${k} value`} value={v === true || v === 'true' ? 'true' : 'false'} onChange={(e) => put(e.target.value === 'true')}><option value="true">On</option><option value="false">Off</option></Select>
                  : <input className="cb-input" aria-label={`${k} value`} value={String(v)} onChange={(e) => put(e.target.value)} />}
                <button type="button" className="icon-btn" aria-label={`Remove ${k}`} onClick={() => onNode((n) => { const p = { ...n.props }; delete p[k]; return { ...n, props: p } })}><X size={13} /></button></div>
            )
          })}
          {propNames.length > 0 && <Picker label="Add prop" items={propNames.map((p) => ({ key: p, label: p }))} onPick={(k) => onNode((n) => ({ ...n, props: { ...n.props, [k]: comp?.variants?.find((x) => x.name === k)?.values?.[0] ?? (/^(disabled|checked|selected|active|open|loading|required|readOnly|hidden|fullWidth|autoFocus|(is|has)[A-Z]\w*)$/.test(k) ? false : '') } }))}><Plus size={13} /> Prop</Picker>}
        </div>}
        {!isRoot && <Row label="Visibility"><Seg label="Visibility" value={st.hidden === 'true' ? 'true' : 'false'} options={[['false', 'Shown', stateId ? 'Shown in this state' : 'Shown'], ['true', 'Hidden', stateId ? 'Not shown in this state' : 'Not shown']]}
          onChange={(v) => { if (!v) return; onStyle('hidden', v === 'true' ? 'true' : stateId && node.style.hidden === 'true' ? 'false' : '') }} /></Row>}
      </Group>
      {(node.type === 'icon' || node.svg) && <Group title="Icon colour">
        <Row label="Color">{F('Icon color', 'color', 'color')}</Row>
        {node.svg && <><Row label="Fill">{F('Icon fill', 'fill', 'color')}</Row><Row label="Stroke">{F('Icon stroke', 'stroke', 'color')}</Row></>}
      </Group>}
      {isFrame && <Group title="Auto layout">
        <Row label="Direction"><Seg label="Direction" value={st.layout ?? ''} options={/-reverse$/.test(st.layout ?? '') ? [...DIRECTIONS, [st.layout, st.layout.replace('-', ' '), 'Reversed order']] : DIRECTIONS} onChange={set('layout')} /></Row>
        {/^(row|column)(-reverse)?$|^grid$/.test(st.layout ?? '') && <>
          <Row label="Align"><Seg label="Align" value={st.alignItems ?? ''} options={alignOptions(st.layout)} onChange={set('alignItems')} /></Row>
          <Row label="Distribute"><Seg label="Distribute" value={st.justifyContent ?? ''} options={distributeOptions(st.layout)} onChange={set('justifyContent')} /></Row>
          <Row label="Gap">{F('Gap', 'gap', 'dimension')}</Row>
          {st.layout === 'grid' && <Row label="Grid columns">{F('Grid columns', 'gridTemplateColumns', 'other')}</Row>}
          <Row label="Wrap"><Seg label="Wrap" value={st.flexWrap ?? ''} options={[['wrap', 'Wrap'], ['nowrap', 'No wrap']]} onChange={set('flexWrap')} /></Row>
        </>}
      </Group>}
      <Group title="Size">
        <Row label="Width">{F('Width', 'width', 'dimension', { icon: <b className="dim-letter">W</b> })}<Seg label="Width mode" value={st.width === 'auto' ? 'auto' : st.width === '100%' ? '100%' : ''} options={[['auto', 'Hug'], ['100%', 'Fill']]} onChange={set('width')} /></Row>
        {!isText && <Row label="Height">{F('Height', 'height', 'dimension', { icon: <b className="dim-letter">H</b> })}<Seg label="Height mode" value={st.height === 'auto' ? 'auto' : st.height === '100%' ? '100%' : ''} options={[['auto', 'Hug'], ['100%', 'Fill']]} onChange={set('height')} /></Row>}
        {isFrame && <Row label="Min height">{F('Min height', 'minHeight', 'dimension')}</Row>}
        {isFrame && <Row label="Max height">{F('Max height', 'maxHeight', 'dimension')}</Row>}
        {(isFrame || isText) && <Row label="Min width">{F('Min width', 'minWidth', 'dimension')}</Row>}
        {(isFrame || isText) && <Row label="Max width">{F('Max width', 'maxWidth', 'dimension')}</Row>}
      </Group>
      {(hasBox || !isRoot) && <Group title="Spacing">
        {hasBox && <Row label="Padding"><Sides label="Padding" names={['Top', 'Right', 'Bottom', 'Left']} value={st.padding ?? ''} onChange={set('padding')} inh={inh('padding')} hint="space" field={(p) => <Field key={p.label} {...p} type="dimension" system={system} byId={byId} onNew={onNew} />} /></Row>}
        {!isRoot && <Row label="Margin"><Sides label="Margin" names={['Top', 'Right', 'Bottom', 'Left']} value={st.margin ?? ''} onChange={set('margin')} inh={inh('margin')} hint="space" field={(p) => <Field key={p.label} {...p} type="dimension" system={system} byId={byId} onNew={onNew} />} /></Row>}
      </Group>}
      {!isRoot && <Group title="Position">
        <Row label="Align self"><Seg label="Align self" value={st.alignSelf ?? ''} options={[['flex-start', 'Start'], ['center', 'Center'], ['flex-end', 'End'], ['stretch', 'Stretch']]} onChange={set('alignSelf')} /></Row>
        <Row label="Flex">{F('Flex', 'flex', 'other')}</Row>
        <Row label="Grow">{F('Grow', 'flexGrow', 'number')}</Row>
        <Row label="Shrink">{F('Shrink', 'flexShrink', 'number')}</Row>
        <Row label="Position"><Seg label="Position" value={st.position ?? ''} options={[['relative', 'Relative'], ['absolute', 'Absolute'], ['sticky', 'Sticky']]} onChange={set('position')} /></Row>
        {(st.position === 'absolute' || st.position === 'relative' || st.position === 'sticky') && <>
          <Row label="Top">{F('Top', 'top', 'dimension')}</Row><Row label="Right">{F('Right', 'right', 'dimension')}</Row>
          <Row label="Bottom">{F('Bottom', 'bottom', 'dimension')}</Row><Row label="Left">{F('Left', 'left', 'dimension')}</Row>
        </>}
        <Row label="Z index">{F('Z index', 'zIndex', 'number')}</Row>
        <Row label="Order">{F('Order', 'order', 'number')}</Row>
      </Group>}
      <Group title="Appearance">
        <Row label="Background image">{F('Background image', 'backgroundImage', 'other')}</Row>
        <Row label="Outline">{F('Outline', 'outline', 'other')}</Row>
        <Row label="Outline offset">{F('Outline offset', 'outlineOffset', 'dimension')}</Row>
        <Row label="Transform">{F('Transform', 'transform', 'other')}</Row>
        <Row label="Filter">{F('Filter', 'filter', 'other')}</Row>
        <Row label="Backdrop filter">{F('Backdrop filter', 'backdropFilter', 'other')}</Row>
        <Row label="Transition">{F('Transition', 'transition', 'other')}</Row>
        <Row label="Pointer events"><Seg label="Pointer events" value={st.pointerEvents ?? ''} options={[['auto', 'Auto'], ['none', 'None']]} onChange={set('pointerEvents')} /></Row>
        <Row label="Text selection"><Seg label="User select" value={st.userSelect ?? ''} options={[['auto', 'Allowed'], ['none', 'None']]} onChange={set('userSelect')} /></Row>
        <Row label="Box sizing"><Seg label="Box sizing" value={st.boxSizing ?? ''} options={[['border-box', 'Border box'], ['content-box', 'Content box']]} onChange={set('boxSizing')} /></Row>
        <Row label="Cursor"><Seg label="Cursor" value={st.cursor ?? ''} options={[['pointer', 'Pointer'], ['default', 'Default'], ['text', 'Text'], ['not-allowed', 'Blocked']]} onChange={set('cursor')} /></Row>
        <Row label="Opacity">{F('Opacity', 'opacity', 'number')}</Row>
        {hasBox && <><Row label="Corner radius"><Sides label="Corner radius" names={['Top left', 'Top right', 'Bottom right', 'Bottom left']} value={st.borderRadius ?? ''} onChange={set('borderRadius')} inh={inh('borderRadius')} hint="radius" field={(p) => <Field key={p.label} {...p} type="dimension" system={system} byId={byId} onNew={onNew} />} /></Row>
        <Row label="Fill">{F('Fill', 'background', 'color')}</Row>
        <Row label="Stroke color">{F('Stroke color', 'borderColor', 'color')}</Row>
        <Row label="Stroke width">{F('Stroke width', 'borderWidth', 'dimension')}</Row>
        <Row label="Stroke style"><Seg label="Stroke style" value={st.borderStyle ?? ''} options={[['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']]} onChange={set('borderStyle')} /></Row>
        <Row label="Shadow">{F('Shadow', 'boxShadow', 'other')}</Row>
        <Row label="Clip"><Seg label="Clip" value={st.overflow ?? ''} options={[['hidden', 'Clip content'], ['visible', 'Show overflow']]} onChange={set('overflow')} /></Row></>}
      </Group>
      {typeof node.placeholder === 'string' && <Group title="Placeholder text">
        {[['Color', 'Placeholder color', 'color', 'color'], ['Font', 'Placeholder font family', 'fontFamily', 'fontFamily'], ['Size', 'Placeholder font size', 'fontSize', 'dimension'], ['Weight', 'Placeholder font weight', 'fontWeight', 'fontWeight']].map(([row, label, key, type]) => <Row key={key} label={row}><Field label={label} value={node.placeholderStyle?.[key] ?? ''} type={type} hint={HINT_OF[key]} system={system} byId={byId} onNew={onNew} onChange={(v) => { onNode((n) => ({ ...n, placeholderStyle: { ...(n.placeholderStyle ?? {}), [key]: v } }), `${node.id}:ph:${key}`); window.dispatchEvent(new CustomEvent('alchemy-live-style', { detail: { id: node.id, key: `placeholder:${key}`, value: v } })) }} /></Row>)}
      </Group>}
      {(isText || (isFrame && typeof node.text === 'string' && node.text)) && <Group title="Typography">
        {textStyles.length > 0 && <Row label="Text style"><Picker label="Choose text style" items={textStyles.map((t) => ({ key: t.id, label: t.id }))} onPick={(k) => onStyle('font', `var(--${k})`)}>{(/^var\(--([\w-]+)/.exec(st.font ?? '') ?? [])[1] ?? 'Choose text style'}</Picker>{st.font && <button type="button" className="icon-btn" aria-label="Clear text style" onClick={() => onStyle('font', '')}><X size={13} /></button>}</Row>}
        <Row label="Font">{F('Font family', 'fontFamily', 'fontFamily')}</Row>
        <Row label="Size">{F('Font size', 'fontSize', 'dimension')}</Row>
        <Row label="Weight">{F('Font weight', 'fontWeight', 'fontWeight')}</Row>
        <Row label="Line height">{F('Line height', 'lineHeight', 'dimension')}</Row>
        <Row label="Letter spacing">{F('Letter spacing', 'letterSpacing', 'dimension')}</Row>
        <Row label="Align"><Seg label="Text align" value={st.textAlign ?? ''} options={[['left', 'Left'], ['center', 'Center'], ['right', 'Right']]} onChange={set('textAlign')} /></Row>
        <Row label="Color">{F('Text color', 'color', 'color')}</Row>
        <Row label="Style"><Seg label="Font style" value={st.fontStyle ?? ''} options={[['normal', 'Normal'], ['italic', 'Italic']]} onChange={set('fontStyle')} /></Row>
        <Row label="Case"><Seg label="Text case" value={st.textTransform ?? ''} options={[['none', 'None'], ['uppercase', 'UPPER'], ['lowercase', 'lower'], ['capitalize', 'Title']]} onChange={set('textTransform')} /></Row>
        <Row label="Decoration"><Seg label="Text decoration" value={st.textDecoration ?? ''} options={[['none', 'None'], ['underline', 'Underline'], ['line-through', 'Strike']]} onChange={set('textDecoration')} /></Row>
        <Row label="Wrap"><Seg label="Text wrap" value={st.whiteSpace ?? ''} options={[['normal', 'Wrap'], ['nowrap', 'No wrap']]} onChange={set('whiteSpace')} /></Row>
        <Row label="Overflow"><Seg label="Text overflow" value={st.textOverflow ?? ''} options={[['clip', 'Clip'], ['ellipsis', 'Ellipsis']]} onChange={set('textOverflow')} /></Row>
      </Group>}
    </div>
  )
}

const PRESETS = ['Hover', 'Loading', 'Focused', 'Focus visible', 'Pressed', 'Disabled', 'Selected', 'Error']

/** The State drop-down: pick a state to edit, delete one, or add one (a usual one from the flyout, or your own). Default can't be deleted. */
export function StateMenu({ spec, stateId, onSelect, onChange, storyControls = [] }) {
  const pop = useRef(null), id = `states-${useId()}`
  const [fly, setFly] = useState(false), [custom, setCustom] = useState('')
  const timer = useRef(0) // the flyout closes a moment after the pointer leaves, so it can cross to it
  useEffect(() => () => clearTimeout(timer.current), [])
  const taken = new Set(spec.states.map((s) => s.name.toLowerCase()))
  const full = spec.states.length >= 12
  const current = stateId ? spec.states.find((s) => s.id === stateId)?.name : 'Default'
  const close = () => { pop.current?.hidePopover(); setFly(false) }
  const pick = (v) => { onSelect(v); close() }
  const add = (n) => { const t = n.trim().slice(0, 40); if (!t || taken.has(t.toLowerCase()) || full) return; const s = { id: `s${Date.now().toString(36)}${spec.states.length}`, name: t, description: '' }; onChange((x) => ({ ...x, states: [...x.states, s] })); onSelect(s.id); setCustom(''); close() }
  const del = (sid) => { onChange((x) => ({ ...x, states: x.states.filter((y) => y.id !== sid) })); if (stateId === sid) onSelect(null) }
  // A prop value to design: each value of a list prop (and On for a yes/no prop) that has no state yet.
  const usedV = new Set(spec.states.map((x) => x.variant).filter(Boolean))
  const variantChoices = [...(spec.props ?? []).flatMap((p) => (p.type === 'enum' ? (p.values ?? []).map((v) => `${p.name}=${v}`) : p.type === 'boolean' ? [`${p.name}=true`] : [])),
    ...storyControls.flatMap((c) => (c.kind === 'select' ? c.options.slice(0, 12).map((v) => `${c.name}=${v}`) : [`${c.name}=true`]))] // the story's own controls: the same options the Overview tab offers
    .filter((v, i, all) => all.indexOf(v) === i && !usedV.has(v))
  // The browser states every component has in the Overview tab (Hover, Focus, Pressed) are always listed, made when first picked.
  const browserStates = [['Hover', /hover/], ['Focus', /focus/], ['Pressed', /press|activ/]].filter(([, re]) => !spec.states.some((s) => re.test(s.name.toLowerCase())))
  const addVariant = (v) => { if (full) return; const st = { id: `s${Date.now().toString(36)}${spec.states.length}`, name: v.replace('=', ': '), description: '', variant: v }; onChange((x) => ({ ...x, states: [...x.states, st] })); onSelect(st.id); close() }
  return (
    <>
      <button type="button" className="select cb-state-select" popoverTarget={id} aria-haspopup="menu" aria-label="State being edited" title="Choose a state to edit"
        onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setFly(false); Object.assign(pop.current.style, { inset: `${r.bottom + 4}px auto auto ${Math.max(8, Math.min(r.left, window.innerWidth - 248))}px` }) }}><span>{current}</span><ChevronDown size={14} aria-hidden="true" /></button>
      <div id={id} className="menu cb-state-menu" popover="auto" role="menu" aria-label="States" ref={pop} onToggle={(e) => { if (e.newState === 'closed') setFly(false) }}>
        <p className="cb-menu-head">States</p>
        <button type="button" role="menuitemradio" aria-checked={stateId === null} className="row" onClick={() => pick(null)}><span className="label">Default</span>{stateId === null && <Check size={14} aria-hidden="true" />}</button>
        {spec.states.map((s) => (
          <div key={s.id} className="cb-state-row">
            <button type="button" role="menuitemradio" aria-checked={stateId === s.id} className="row" onClick={() => pick(s.id)}><span className="label">{s.name}</span>{stateId === s.id && <Check size={14} aria-hidden="true" />}</button>
            <button type="button" className="icon-btn cb-state-del" aria-label={`Delete state ${s.name}`} title="Delete state" onClick={() => del(s.id)}><Trash2 size={14} /></button>
          </div>
        ))}
        {browserStates.map(([n]) => <button type="button" key={n} role="menuitem" className="row" onClick={() => add(n)}><span className="label">{n}</span></button>)}
        {variantChoices.length > 0 && <><hr className="menu-divider" /><p className="cb-menu-head">Prop values</p>
          {variantChoices.map((v) => <button type="button" key={v} role="menuitem" className="row cb-preset" onClick={() => addVariant(v)}><span className="label">{v.replace('=', ' = ')}</span><Plus size={14} aria-hidden="true" /></button>)}</>}
        <hr className="menu-divider" />
        <div className="cb-add-wrap" onMouseEnter={() => { clearTimeout(timer.current); if (!full) setFly(true) }} onMouseLeave={() => { clearTimeout(timer.current); timer.current = setTimeout(() => setFly(false), 250) }}>
          <button type="button" role="menuitem" className="row" aria-haspopup="menu" aria-expanded={fly} disabled={full} title={full ? 'Up to 12 states' : undefined} onClick={() => setFly(!fly)} onKeyDown={(e) => { if (e.key === 'ArrowRight') setFly(true); if (e.key === 'ArrowLeft') setFly(false) }}><span className="label">Add state</span><ChevronRight size={14} aria-hidden="true" /></button>
          {fly && <div className="menu cb-flyout" role="menu" aria-label="Add state">
            {PRESETS.filter((p) => !taken.has(p.toLowerCase()) && !browserStates.some(([n]) => n === p)).map((p) => <button type="button" key={p} role="menuitem" className="row cb-preset" onClick={() => add(p)}><span className="label">{p}</span><Plus size={14} aria-hidden="true" /></button>)}
            <hr className="menu-divider" />
            <div className="cb-custom"><input className="cb-input" aria-label="Custom state name" placeholder="Custom" value={custom} onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(custom) }} />
              <button type="button" className="icon-btn" aria-label="Add custom state" disabled={!custom.trim() || taken.has(custom.trim().toLowerCase())} onClick={() => add(custom)}><Plus size={15} /></button></div>
          </div>}
        </div>
      </div>
    </>
  )
}
