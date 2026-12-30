'use client'
import Select from './Select'
import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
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

const TYPES = [['color', 'Colour', '#ffffff'], ['dimension', 'Size', '16px'], ['number', 'Number', '1.5'], ['fontWeight', 'Font weight', '400'], ['fontFamily', 'Font family', 'Inter, sans-serif'], ['duration', 'Duration', '200ms']]

/** Add a token by hand: a name (its group is the part before the last separator), a type and a value. */
export function NewToken({ prefix, css, groups = [], words, onCreate, onClose }) {
  const [name, setName] = useState(prefix ?? '')
  // The group follows the name (the same rule the lists use) until it is chosen or typed.
  const [chosen, setChosen] = useState(null)
  const suggested = defaultGroup(name.trim(), words)
  const group = chosen ?? suggested
  const [type, setType] = useState('color')
  const [value, setValue] = useState('')
  const [state, setState] = useState({ working: false, error: '' })
  const first = useRef(null)
  useEffect(() => { first.current?.focus(); first.current?.setSelectionRange(name.length, name.length) }, [])
  async function go(e) {
    e.preventDefault()
    setState({ working: true, error: '' })
    const message = await onCreate({ name: name.trim(), type, value: value.trim(), group: group.trim() && group.trim() !== suggested ? group.trim() : undefined })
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
        <label>Group<input className="field-input" list="new-token-groups" value={group} onChange={(e) => setChosen(e.target.value)} placeholder={css ? 'spacing' : 'spacing.large'} spellCheck="false" /></label>
        <datalist id="new-token-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
        <small>Pick a group or type a new one. It starts from the name: {css ? 'letters, numbers, - and _, and the first word names the group.' : 'parts joined by dots, and all but the last part name the group.'} Marked low confidence.</small>
        {state.error && <p className="notice" role="alert">{state.error}</p>}
      </form>
    </Modal>
  )
}

/** Pick a group for one token: an existing one, or a new path. Its name doesn't change. */
export function MoveToGroup({ token, groups, css, onMove, onClose }) {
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
        <label>Group<input ref={first} className="field-input" list="group-choices" value={group} onChange={(e) => setGroup(e.target.value)} spellCheck="false" placeholder={css ? 'letter-spacing' : 'color.text'} /></label>
        <datalist id="group-choices">{groups.map((g) => <option key={g} value={g} />)}</datalist>
        <small>Pick one, or type a new group. {css ? '' : 'Dots make levels. '}Leave it empty for no group. The token’s name, value and links stay the same.</small>
        {state.error && <p className="notice" role="alert">{state.error}</p>}
      </form>
    </Modal>
  )
}
