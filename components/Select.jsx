'use client'
// The app's drop-down: a button that opens the same menu as the rest of the interface. A drop-in for <select>: give it <option> children
// and an onChange that reads e.target.value.
import { Children, isValidElement, useRef, useId } from 'react'
import { Check, ChevronDown } from 'lucide-react'

const textOf = (n) => Children.toArray(n).map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : isValidElement(c) ? textOf(c.props.children) : '')).join('')
function optionsOf(children) {
  const out = []
  const walk = (nodes) => Children.forEach(nodes, (c) => {
    if (!isValidElement(c)) return
    if (c.type === 'option') { const label = textOf(c.props.children); out.push({ value: String(c.props.value ?? label), label, disabled: !!c.props.disabled }) }
    else if (c.props?.children) walk(c.props.children)
  })
  walk(children)
  return out
}

export default function Select({ value, onChange, children, className = '', disabled, title, id, ...rest }) {
  const pop = useRef(null), btn = useRef(null)
  const pid = `sel-${useId()}`
  const options = optionsOf(children)
  const current = options.find((o) => o.value === String(value ?? '')) ?? options[0]
  const place = () => {
    const r = btn.current.getBoundingClientRect(), h = Math.min(320, options.length * 32 + 14)
    const up = window.innerHeight - r.bottom < h + 12 && r.top > h + 12
    Object.assign(pop.current.style, { minWidth: `${Math.round(r.width)}px`, width: 'max-content', maxWidth: `${Math.min(360, window.innerWidth - 16)}px`, maxHeight: '320px', overflowY: 'auto',
      inset: `${up ? Math.max(8, r.top - h - 4) : r.bottom + 4}px auto auto ${Math.max(8, Math.min(r.left, window.innerWidth - Math.max(r.width, 200) - 8))}px` })
  }
  const choose = (o) => { pop.current.hidePopover(); btn.current.focus(); if (o.value !== String(value ?? '')) onChange?.({ target: { value: o.value }, currentTarget: { value: o.value } }) }
  const move = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const rows = [...pop.current.querySelectorAll('[role=option]:not(:disabled)')], i = rows.indexOf(document.activeElement)
    rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus()
  }
  return (
    <>
      <button type="button" ref={btn} id={id} className={`select dropdown ${className}`.trim()} popoverTarget={pid} disabled={disabled} title={title} aria-haspopup="listbox" {...rest}
        onClick={place} onKeyDown={(e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); place(); pop.current.showPopover() } }}>
        <span className="dropdown-text">{current?.label ?? ''}</span><ChevronDown size={14} aria-hidden="true" />
      </button>
      <div id={pid} className="menu dropdown-menu" popover="auto" role="listbox" ref={pop} onKeyDown={move}
        onToggle={(e) => { if (e.newState === 'open') (pop.current.querySelector('[aria-selected=true]') ?? pop.current.querySelector('[role=option]'))?.focus() }}>
        {options.map((o) => (
          <button type="button" key={o.value} role="option" aria-selected={o.value === current?.value} disabled={o.disabled} className="row" onClick={() => choose(o)}>
            <span className="label">{o.label}</span>{o.value === current?.value && <Check size={14} aria-hidden="true" />}
          </button>
        ))}
      </div>
    </>
  )
}
