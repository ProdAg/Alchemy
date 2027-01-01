'use client'
import Select from './Select'
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, X } from 'lucide-react'
import { defaultGroup } from '../lib/view.mjs'

const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

function Modal({ title, id, onClose, children, foot }) {
  const ref = useRef(null)
  useEffect(() => { if (!ref.current.open) ref.current.showModal() }, [])
  return (
    <dialog ref={ref} className="modal delete-modal token-modal" aria-labelledby={id} onClose={onClose} onKeyDown={(e) => e.stopPropagation()} onClick={(e) => { if (e.target === ref.current) onClose() }}>
      <div className="modal-head"><h2 id={id}>{title}</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button></div>
      <div className="modal-main" aria-live="polite">{children}</div>
      <div className="modal-foot"><span className="spacer" />{foot}</div>
    </dialog>
  )
}

/** Says what a delete takes with it: the tokens removed, and in an accordion everything downstream that refers to them. Nothing happens until Delete; Cancel is focused first. */
export function ConfirmDelete({ kind, name, ids, direct, indirect, onConfirm, onClose }) {
  const cancel = useRef(null)
  const [state, setState] = useState({ working: false, error: '' })
  useEffect(() => { cancel.current?.focus() }, [])
  async function go() {
    setState({ working: true, error: '' })
    const message = await onConfirm()
    if (message) setState({ working: false, error: message }); else onClose()
  }
  const affected = direct.length + indirect.length
  const list = (items) => <ul className="id-list">{items.map((i) => <li key={i}><code>{i}</code></li>)}</ul>
  return (
    <Modal title={kind === 'group' ? 'Delete group' : 'Delete token'} id="del-token-title" onClose={onClose} foot={<>
      <button ref={cancel} type="button" className="button" onClick={onClose}>Cancel</button>
      <button type="button" className="button danger" disabled={state.working} onClick={go}>{state.working ? 'Deleting…' : 'Delete'}</button>
    </>}>
      <h3><code>{name}</code></h3>
      <p>{kind === 'group' ? `Deletes ${many(ids.length, 'token')}:` : 'Deletes this token.'}</p>
      {kind === 'group' && list(ids)}
      <details className="accordion" data-affected={affected}>
        <summary>{affected ? `${many(affected, 'token')} downstream will show as broken` : 'Nothing downstream is affected'}</summary>
        {affected > 0 && <div className="accordion-body">
          {direct.length > 0 && <><p className="muted">Refer to {kind === 'group' ? 'them' : 'it'} directly ({direct.length})</p>{list(direct)}</>}
          {indirect.length > 0 && <><p className="muted">Refer through those ({indirect.length})</p>{list(indirect)}</>}
        </div>}
      </details>
      <p className="hint">You can undo it from the ⋯ menu or the log.</p>
      {state.error && <p className="notice" role="alert">{state.error}</p>}
    </Modal>
  )
}

/**
 * A group field: type a name, or open the list. With `sections` the list is headed by the section each group is listed in; without, a plain list.
 * (A native <datalist> can't have headings.) Typing narrows the list; a name that isn't there makes a new group.
 */
function GroupField({ value, onChange, sections, groups = [], placeholder, inputRef, id }) {
  const pop = useRef(null), box = useRef(null)
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState(false)
  const lists = (sections ?? [{ name: '', groups }]).map((x) => ({ ...x, groups: typed && value.trim() ? x.groups.filter((g) => g.toLowerCase().includes(value.trim().toLowerCase())) : x.groups })).filter((x) => x.groups.length)
  const show = () => {
    const r = box.current.getBoundingClientRect(), up = window.innerHeight - r.bottom < 220 && r.top > window.innerHeight - r.bottom
    Object.assign(pop.current.style, { width: `${Math.round(r.width)}px`, maxHeight: `${Math.max(120, Math.min(480, (up ? r.top : window.innerHeight - r.bottom) - 16))}px`, overflowY: 'auto',
      inset: up ? 'auto auto ' + (window.innerHeight - r.top + 4) + 'px ' + r.left + 'px' : r.bottom + 4 + 'px auto auto ' + r.left + 'px' })
    if (!pop.current.matches(':popover-open')) pop.current.showPopover()
    setOpen(true)
  }
  const hide = () => { if (pop.current?.matches(':popover-open')) pop.current.hidePopover(); setOpen(false) }
  const choose = (g, section) => { onChange(g, section); setTyped(false); hide(); inputRef?.current?.focus() }
  useEffect(() => {
    if (!open) return
    const away = (e) => { if (!box.current?.contains(e.target) && !pop.current?.contains(e.target)) hide() }
    document.addEventListener('pointerdown', away, true)
    return () => document.removeEventListener('pointerdown', away, true)
  }, [open])
  const move = (e) => {
    if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); hide(); return }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    if (!open) { show(); return }
    const rows = [...pop.current.querySelectorAll('[role=option]')], i = rows.indexOf(document.activeElement)
    rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus()
  }
  return (
    <div className="group-field" ref={box} onKeyDown={move}>
      <input ref={inputRef} id={id} className="field-input" role="combobox" aria-expanded={open} aria-haspopup="listbox" autoComplete="off" value={value} placeholder={placeholder} spellCheck="false"
        onChange={(e) => { onChange(e.target.value, null); setTyped(true); show() }} onFocus={() => { setTyped(false) }} onClick={() => { if (!open) { setTyped(false); show() } }} />
      <button type="button" className="group-chevron" tabIndex={-1} aria-label="Show groups" onClick={() => { if (open) hide(); else { setTyped(false); show(); inputRef?.current?.focus() } }}><ChevronDown size={14} aria-hidden="true" /></button>
      <div className="menu dropdown-menu group-menu" popover="manual" role="listbox" ref={pop}>
        {lists.length === 0 && <p className="menu-empty">{value.trim() ? `New group: ${value.trim()}` : 'No groups yet'}</p>}
        {lists.map((x) => (
          <div key={x.name} role="group" aria-label={x.name || undefined}>
            {x.name && <div className="menu-label">{x.name}</div>}
            {x.groups.map((g) => <button type="button" key={g} role="option" aria-selected={g === value} className="row" onClick={() => choose(g, x.name || null)}><span className="label">{g}</span></button>)}
          </div>
        ))}
      </div>
    </div>
  )
}

const TYPES = [['color', 'Colour', '#ffffff'], ['dimension', 'Size', '16px or {size-8} / 2'], ['number', 'Number', '1.5'], ['fontWeight', 'Font weight', '400'], ['fontFamily', 'Font family', 'Inter, sans-serif'], ['duration', 'Duration', '200ms']]

/** Add a token by hand: a name (its group is the part before the last separator), a type and a value. */
export function NewToken({ prefix, css, groups = [], sections, words, onCreate, onClose }) {
  const [name, setName] = useState(prefix ?? '')
  // The group follows the name (the same rule the lists use) until it is chosen or typed.
  const [chosen, setChosen] = useState(null)
  const [pickedIn, setPickedIn] = useState(null)
  const suggested = defaultGroup(name.trim(), words)
  const group = chosen ?? suggested
  const [type, setType] = useState('color')
  const [value, setValue] = useState('')
  const [state, setState] = useState({ working: false, error: '' })
  const first = useRef(null)
  useEffect(() => { first.current?.focus(); first.current?.setSelectionRange(name.length, name.length) }, [])
  // The token goes into the section the group was chosen under; a group named by typing goes where that group is listed, if only in one section.
  const sectionFor = () => {
    const g = group.trim()
    if (!g || !sections) return undefined
    if (pickedIn && sections.some((x) => x.name === pickedIn && x.groups.includes(g))) return pickedIn
    const where = sections.filter((x) => x.groups.includes(g))
    return where.length === 1 ? where[0].name : undefined
  }
  async function go(e) {
    e.preventDefault()
    setState({ working: true, error: '' })
    const message = await onCreate({ name: name.trim(), type, value: value.trim(), group: group.trim() && group.trim() !== suggested ? group.trim() : undefined, section: sectionFor() })
    if (message) setState({ working: false, error: message }); else onClose()
  }
  return (
    <Modal title="New token" id="new-token-title" onClose={onClose} foot={<>
      <button type="button" className="button" onClick={onClose}>Cancel</button>
      <button type="submit" form="new-token-form" className="button primary" disabled={state.working || !name.trim() || !value.trim()}>{state.working ? 'Creating…' : 'Create'}</button>
    </>}>
      <form id="new-token-form" className="new-token" onSubmit={go}>
        <label>Name<input ref={first} className="field-input" value={name} onChange={(e) => setName(e.target.value)} placeholder={css ? 'spacing-large' : 'spacing.large'} spellCheck="false" /></label>
        <label>Type<Select className="select" value={type} onChange={(e) => setType(e.target.value)}>{TYPES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</Select></label>
        <label>Value<input className="field-input" value={value} onChange={(e) => setValue(e.target.value)} placeholder={TYPES.find(([k]) => k === type)[2]} spellCheck="false" /></label>
        <label>Group<GroupField value={group} onChange={(g, sec) => { setChosen(g); setPickedIn(sec) }} sections={sections} groups={groups} placeholder={css ? 'spacing' : 'spacing.large'} /></label>
        <small>Pick a group or type a new one. It starts from the name: {css ? 'letters, numbers, - and _, and the first word names the group.' : 'parts joined by dots, and all but the last part name the group.'} Marked low confidence.</small>
        {state.error && <p className="notice" role="alert">{state.error}</p>}
      </form>
    </Modal>
  )
}

/** Pick a group for one token: an existing one, or a new path. Its name doesn't change. */
export function MoveToGroup({ token, groups, sections, css, onMove, onClose }) {
  const [group, setGroup] = useState(token.group ?? '')
  const [state, setState] = useState({ working: false, error: '' })
  const first = useRef(null)
  useEffect(() => { first.current?.select() }, [])
  async function go(e) {
    e.preventDefault()
    setState({ working: true, error: '' })
    const message = await onMove(group.trim())
    if (message) setState({ working: false, error: message }); else onClose()
  }
  return (
    <Modal title="Move to group" id="move-group-title" onClose={onClose} foot={<>
      <button type="button" className="button" onClick={onClose}>Cancel</button>
      <button type="submit" form="move-group-form" className="button primary" disabled={state.working || group.trim() === (token.group ?? '')}>{state.working ? 'Moving…' : 'Move'}</button>
    </>}>
      <form id="move-group-form" className="new-token" onSubmit={go}>
        <p><code>{token.id}</code></p>
        <label>Group<GroupField inputRef={first} value={group} onChange={setGroup} sections={sections} groups={groups} placeholder={css ? 'letter-spacing' : 'color.text'} /></label>
        <small>Pick one, or type a new group. {css ? '' : 'Dots make levels. '}Leave it empty for no group. The token’s name, value and links stay the same.</small>
        {state.error && <p className="notice" role="alert">{state.error}</p>}
      </form>
    </Modal>
  )
}

/** The "+ Add" button of the token list: a menu with Token and Section. */
export function AddMenu({ disabled, onToken, onSection }) {
  const pop = useRef(null)
  return (
    <>
      <button type="button" className="button panel-add" popoverTarget="add-menu" disabled={disabled} aria-haspopup="menu"
        onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); Object.assign(pop.current.style, { inset: `${r.bottom + 4}px auto auto ${Math.max(8, Math.min(r.right - 160, window.innerWidth - 168))}px`, width: '160px' }) }}>Add<ChevronDown size={14} /></button>
      <div id="add-menu" className="menu" popover="auto" ref={pop} role="menu">
        <button type="button" role="menuitem" className="row" onClick={() => { pop.current.hidePopover(); onToken() }}><span className="label">Token</span></button>
        <button type="button" role="menuitem" className="row" onClick={() => { pop.current.hidePopover(); onSection() }}><span className="label">Section</span></button>
      </div>
    </>
  )
}

/** A new, empty section, such as Primitives, Semantic or Linked. Tokens and groups are put in it afterwards. */
export function NewSection({ onCreate, onClose }) {
  const [name, setName] = useState('')
  const [state, setState] = useState({ working: false, error: '' })
  const first = useRef(null)
  useEffect(() => { first.current?.focus() }, [])
  async function go(e) {
    e.preventDefault()
    setState({ working: true, error: '' })
    const message = await onCreate(name.trim())
    if (message) setState({ working: false, error: message }); else onClose()
  }
  return (
    <Modal title="New section" id="new-section-title" onClose={onClose} foot={<>
      <button type="button" className="button" onClick={onClose}>Cancel</button>
      <button type="submit" form="new-section-form" className="button primary" disabled={state.working || !name.trim()}>{state.working ? 'Creating…' : 'Create'}</button>
    </>}>
      <form id="new-section-form" className="new-token" onSubmit={go}>
        <label>Name<input ref={first} className="field-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Semantic" maxLength={60} spellCheck="false" /></label>
        <small>The section starts empty. Move groups or tokens into it afterwards. It changes no token.</small>
        {state.error && <p className="notice" role="alert">{state.error}</p>}
      </form>
    </Modal>
  )
}
