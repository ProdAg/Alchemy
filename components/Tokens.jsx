'use client'
import { createContext, Fragment, memo, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ChevronDown, Ellipsis, GripVertical, Link2 } from 'lucide-react'
import { layout, subtreeIds } from '../lib/view.mjs'

// Reordering (Adam, 2026-12-31): the edit button turns on dragging and arrows for sections, groups and tokens. Only where tokens are listed changes.
const Edit = createContext(null)
const Sec = createContext(null)
const parentOf = (path) => (path ? path.split('.').slice(0, -1).join('.') : '')
const movable = (g) => !/^sets(\.|$)/.test(g.path ?? '')   // "Other" (tokens with no group part) has no path and moves by its tokens
const pathOf = (g) => g.path ?? ''

/** The arrow buttons that move something one place left or right. `where` says which: they are found again after the move, so the keyboard stays on them. */
function Arrows({ id, label, onStep, left, right }) {
  return (
    <span className="arrows" data-arrows={id}>
      <button type="button" data-dir="-1" className="arrow" aria-label={`Move ${label} left`} title="Move left" disabled={!left} onClick={(e) => { e.stopPropagation(); onStep(-1) }}><ArrowLeft size={13} /></button>
      <button type="button" data-dir="1" className="arrow" aria-label={`Move ${label} right`} title="Move right" disabled={!right} onClick={(e) => { e.stopPropagation(); onStep(1) }}><ArrowRight size={13} /></button>
    </span>
  )
}

export function Swatch({ value }) {
  return value ? <span className="swatch" style={{ '--c': value }} aria-hidden="true" /> : <span />
}

/** The link button in a token field. It shows on hover or keyboard focus. */
export function LinkButton({ id, onLink }) {
  return <button type="button" className="link-btn" aria-label={`Link ${id} to another token`} title="Link to a token" onClick={(e) => onLink(id, e.currentTarget.getBoundingClientRect())}><Link2 size={14} /></button>
}

function Row({ token, label, selected, onSelect, onLink, labels }) {
  const edit = useContext(Edit), sec = useContext(Sec)
  const drag = edit && !token.locked && !token.id.startsWith('sets.')
  const bad = token.status === 'broken' || token.status === 'circular'
  const linked = token.refs.length > 0
  // The name of the token it points to comes first, even when two values look the same.
  // A text style or a colour mix is more than the one token it may point to, so it is shown whole.
  const calculated = token.type === 'typography' || /^color-mix\([^]*\{/.test(token.written) || /^calc\(/i.test(token.written)
  const main = linked ? (token.refs.length === 1 && !token.formula && !calculated ? token.refs[0] : token.written) : token.value || token.written
  // Another token of the same group dropped here goes above (top half) or below (bottom half), with a line where it lands.
  const key = `token|${token.id}`
  const dragged = edit?.drag
  const near = drag && dragged?.kind === 'token' && dragged.id !== token.id && (dragged.group ?? '') === (token.group ?? '') && dragged.section === sec.name
  const here = edit?.over?.key === key ? edit.over.pos : null
  const over = (e) => {
    if (!near) return
    e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'move'
    const r = e.currentTarget.getBoundingClientRect()
    edit.setOver({ key, pos: e.clientY < r.top + r.height / 2 ? 'before' : 'after' })
  }
  const drop = (e) => {
    if (!near || edit.over?.key !== key) return
    e.preventDefault(); e.stopPropagation()
    const pos = edit.over.pos, d = dragged
    edit.end()
    edit.orderToken(d.id, token.group ?? '', sec.name, pos === 'before' ? { before: token.id } : { after: token.id })
  }
  return (
    <div className={`token${here ? ` drop-${here}` : ''}`} data-id={token.id} aria-current={selected} draggable={drag || undefined}
      onDragOver={over} onDrop={drop} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) edit?.clearOver(key) }}
      onDragStart={drag ? (e) => { e.stopPropagation(); edit.start(e, { kind: 'token', id: token.id, group: token.group, section: sec.name }) } : undefined} onDragEnd={drag ? edit.end : undefined}>
    {drag && <GripVertical size={12} className="grip" aria-hidden="true" />}
    <button type="button" className="token-open" onClick={() => onSelect(token.id)} title={token.id}>
      <span className="name">{label}</span>
      <Swatch value={token.swatch} />
      <span className={`value${linked ? ' ref' : ''}${bad ? ' bad' : ''}`}>
        <span className="text">{token.unset ? 'Not set in this theme' : token.status === 'theme-only' ? 'Only set in a theme' : main}</span>
        {!bad && linked && <span className="resolved">{token.value}</span>}
        <span className="end">
          {bad && <span className="badge danger">{token.status}</span>}
          {/* How it was found: shown only while looking at low confidence. */}
          {labels && token.origin && <span className="badge origin">{token.origin}</span>}
          {token.confidence === 'low' && <span className="badge warn">low</span>}
        </span>
      </span>
    </button>
    {!token.locked && <LinkButton id={token.id} onLink={onLink} />}
    {/* The token's own menu (move to a group, move to a section), opened from here so it can be reached without a mouse or a right click. */}
    {drag && <button type="button" className="move-btn" aria-label={`Move ${token.id} to another group or section`} title="Move to a group or section" onClick={(e) => e.currentTarget.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))}><Ellipsis size={14} /></button>}
    </div>
  )
}

/** Consecutive tokens share one grid so their names and values line up. */
function Items({ items, selected, selectedGroup, onSelect, onLink, onGroup, labels }) {
  const blocks = []
  for (const item of items) {
    if (item.items) blocks.push(item)
    else if (blocks.at(-1)?.rows) blocks.at(-1).rows.push(item)
    else blocks.push({ rows: [item] })
  }
  const siblings = blocks.filter((b) => b.items)
  return blocks.map((b) => b.rows
    ? <div className="rows" key={b.rows[0].token.id}>{b.rows.map((r) => <Row key={r.token.id} {...r} selected={r.token.id === selected} onSelect={onSelect} onLink={onLink} labels={labels} />)}</div>
    : <Group key={`group ${b.name}`} group={b} siblings={siblings} selected={selected} selectedGroup={selectedGroup} onSelect={onSelect} onLink={onLink} onGroup={onGroup} labels={labels} />)
}

/** The strip between two columns (and at the ends): a group dropped here starts a new column at that place. It shows a line while a group is over it. */
function Gap({ id, at, sec, end }) {
  const edit = useContext(Edit)
  const key = `gap|${id}`
  const on = edit?.over?.key === key
  const ok = (e) => edit?.drag?.kind === 'group' && edit.drag.top && (e.preventDefault(), e.stopPropagation(), e.dataTransfer && (e.dataTransfer.dropEffect = 'move'), true)
  return (
    <div className={`col-gap${on ? ' on' : ''}${end ? ' end' : ''}`} aria-hidden="true"
      onDragOver={(e) => { if (ok(e)) edit.setOver({ key, pos: 'into' }) }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) edit.clearOver(key) }}
      onDrop={(e) => { if (!on) return; e.preventDefault(); e.stopPropagation(); const d = edit.drag; edit.end(); if (d?.kind === 'group') edit.place({ sec: d.section, paths: [d.path] }, { sec, newAt: at }, `Moved group ${d.name} to a new column`) }} />
  )
}

function Group({ group, top, siblings, column, ci, selected, selectedGroup, onSelect, onLink, onGroup, labels }) {
  const [open, setOpen] = useState(true)
  const edit = useContext(Edit), sec = useContext(Sec)
  const can = edit && movable(group)
  const key = `${sec.name}|${group.path ?? group.name}`
  const here = edit?.over?.key === key ? edit.over.pos : null
  const ids = () => subtreeIds(group)

  // Arrows sit on the top group of a column and move the whole column: one column left or right among the columns of its section;
  // at the end of a section, into the next one (the start of the previous one for left). Sub-groups and other groups have none.
  const mine = column ? column.filter(movable) : []
  const head = !!top && !!column && column[0] === group && mine.length > 0
  const cols = sec.columns
  const step = (dir) => {
    let to
    if (dir < 0) to = ci > 0 ? { sec: sec.name, newAt: ci - 1 } : sec.prev ? { sec: sec.prev.name, newAt: sec.prev.columns.length } : null
    else to = ci < cols.length - 1 ? { sec: sec.name, newAt: ci + 1 } : sec.next ? { sec: sec.next.name, newAt: 0 } : null
    if (!to) return
    edit.focusAfter(key, dir)
    const what = mine.length > 1 ? 'column' : `group ${group.name}`
    edit.place({ sec: sec.name, paths: mine.map(pathOf) }, to, `Moved ${what} ${dir < 0 ? 'left' : 'right'}${to.sec === sec.name ? '' : `, into ${to.sec}`}`)
  }
  const left = ci > 0 || !!sec.prev, right = ci < (cols?.length ?? 1) - 1 || !!sec.next

  // What a drag may do here. A token goes into this group. A group goes beside this one: only beside its own kind in its own section,
  // anywhere at the top of another section, and never into itself.
  const dragged = edit?.drag
  const tokenOk = () => dragged?.kind === 'token' && !!group.path && movable(group) && !(dragged.group === group.path && dragged.section === sec.name)
  const groupOk = () => {
    if (dragged?.kind !== 'group') return false
    // A top-level group goes beside any top-level group, in any column or section. A sub-group only among its own parent's groups, or at the top of another section.
    if (dragged.top) return !!top && !(dragged.section === sec.name && dragged.path === pathOf(group))
    if (dragged.section === sec.name) {
      if (pathOf(group) === dragged.path || pathOf(group).startsWith(`${dragged.path}.`)) return false
      return parentOf(pathOf(group)) === parentOf(dragged.path)
    }
    return !!top
  }
  const overSummary = (e) => !!e.target.closest?.('summary') && e.target.closest('details') === e.currentTarget
  const over = (e) => {
    if (!edit) return
    if (tokenOk()) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'move'; edit.setOver({ key, pos: 'into' }) }
    else if (groupOk() && (dragged.top || overSummary(e))) {
      e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'move'
      // A top-level group can be dropped over any part of another: the top half puts it above, the bottom half below.
      const r = (dragged.top ? e.currentTarget : e.currentTarget.querySelector('summary')).getBoundingClientRect()
      edit.setOver({ key, pos: e.clientY < r.top + r.height / 2 ? 'before' : 'after' })
    }
  }
  const drop = (e) => {
    if (!edit || !edit.over || edit.over.key !== key) return
    e.preventDefault(); e.stopPropagation()
    const pos = edit.over.pos, d = dragged
    edit.end()
    if (!d) return
    if (d.kind === 'token') return edit.moveToken(d.id, group.path, sec.name)
    if (d.top) return edit.place({ sec: d.section, paths: [d.path] }, { sec: sec.name, beside: pathOf(group), pos }, `Moved group ${d.name}`)
    // Beside the group it was dropped on, skipping the group being moved.
    const others = siblings.filter((g) => pathOf(g) !== d.path)
    const at = others.indexOf(group)
    const before = pos === 'before' ? group.first : others[at + 1]?.first ?? null
    edit.moveGroup(d.path, d.ids, sec.name, before)
  }
  return (
    <details data-flip={key} className={`${top ? 'set' : 'set nested'}${here ? ` drop-${here}` : ''}`} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}
      onDragOver={over} onDrop={drop} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) edit?.clearOver(key) }}>
      {/* Only the arrow opens and closes the group; its name opens the details. */}
      <summary tabIndex={-1} onClick={(e) => e.preventDefault()} draggable={can || undefined}
        onDragStart={can ? (e) => { e.stopPropagation(); edit.start(e, { kind: 'group', path: pathOf(group), name: group.name, top: !!top, ids: ids(), section: sec.name }) } : undefined} onDragEnd={can ? edit.end : undefined}>
        {can && <GripVertical size={12} className="grip" aria-hidden="true" />}
        <button type="button" className="twist" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${group.name}`} onClick={() => setOpen((o) => !o)}><ChevronDown size={top ? 14 : 12} /></button>
        {group.path
          ? <button type="button" className="group-name" data-group={group.path} aria-current={group.path === selectedGroup} onClick={() => onGroup(group.path)}>{group.name}</button>
          : <span className="group-name plain" title="These names have no group part">{group.name}</span>}
        {edit && head && <Arrows id={key} label={mine.length > 1 ? `column starting ${group.name}` : `group ${group.name}`} onStep={step} left={left} right={right} />}
      </summary>
      <div className="set-body"><Items items={group.items} selected={selected} selectedGroup={selectedGroup} onSelect={onSelect} onLink={onLink} onGroup={onGroup} labels={labels} /></div>
    </details>
  )
}

function Tokens({ tokens, all, order, empty, reorder, selected, selectedGroup, selectedSection, onSelect, onLink, onGroup, onSection, labels }) {
  const [drag, setDrag] = useState(null)
  const [over, setOver] = useState(null)
  const [said, setSaid] = useState('')
  const focus = useRef(null)
  const board = layout(reorder ? all : tokens, all, order, empty)
  const sig = reorder ? JSON.stringify(board.map((s) => [s.from, s.columns.flat().map((g) => g.path ?? g.name)])) : ''
  // After a move the arrows that were pressed are found again, so the keyboard stays where it was. Only once the listing has changed: a render before the save comes back leaves it waiting.
  useEffect(() => {
    if (!focus.current) return
    const { key, dir } = focus.current
    focus.current = null
    const box = [...document.querySelectorAll('[data-arrows]')].find((n) => n.dataset.arrows === key)
    const to = box?.querySelector(`[data-dir="${dir}"]:not(:disabled)`) ?? box?.querySelector('button:not(:disabled)')
    to?.focus()
  }, [sig])
  // Sections and groups slide to their new places (FLIP): note where each was, then play from there to where it is now.
  // A part inside something that moves only plays what it moved on top of its parent, so nothing moves twice.
  const spots = useRef(new Map())
  const lastSig = useRef('')
  useLayoutEffect(() => {
    const els = [...document.querySelectorAll('[data-flip]')]
    const quiet = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const changed = lastSig.current !== '' && sig !== lastSig.current
    lastSig.current = sig
    const delta = new Map()
    for (const el of els) {
      const r = el.getBoundingClientRect()
      const was = changed ? spots.current.get(el.dataset.flip) : undefined
      const d = was ? { x: was.x - r.left, y: was.y - r.top } : { x: 0, y: 0 }
      delta.set(el, d)
      spots.current.set(el.dataset.flip, { x: r.left, y: r.top })
      if (!was || quiet || !el.animate) continue
      const up = el.parentElement?.closest('[data-flip]')
      const base = (up && delta.get(up)) || { x: 0, y: 0 }
      const dx = d.x - base.x, dy = d.y - base.y
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 250, easing: 'ease' })
    }
  })
  // What a person using a screen reader hears after a move (the save's own refusal is shown by the panel).
  const say = (done, text) => Promise.resolve(done).then((refused) => { if (refused) focus.current = null; setSaid(refused ? '' : text) })
  if (!tokens.length && !reorder) return <p className="empty">No tokens match. Clear the search or change the filter.</p>
  const edit = reorder && {
    drag, over,
    start: (e, what) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', what.id ?? what.path ?? what.from ?? ''); setDrag(what) },
    end: () => { setDrag(null); setOver(null) },
    setOver: (o) => setOver((p) => (p?.key === o.key && p.pos === o.pos && p.col === o.col ? p : o)),
    clearOver: (key) => setOver((p) => (key === undefined || p?.key === key ? null : p)),
    focusAfter: (key, dir) => { focus.current = { key, dir } },
    moveGroup: (path, ids, section, before, said, paths, heads) => say(reorder.moveGroup(path, ids, section, before, paths, heads), said ?? `Moved group ${path.split('.').at(-1) || 'Other'} to ${section}`),
    // Put top-level groups (a column, or one group) somewhere among the columns, and record where every column of the board begins so none packs together again.
    place: (from, to, said) => {
      const sectionOf = (n) => board.find((b) => b.name === n)
      const nodes = from.paths.map((p) => sectionOf(from.sec)?.columns.flat().find((g) => pathOf(g) === p)).filter(Boolean)
      if (!nodes.length || nodes.some((g) => !movable(g))) return
      const gone = new Set(nodes)
      const next = new Map(board.map((b) => [b.name, b.columns.map((c) => c.filter((g) => !gone.has(g))).filter((c) => c.length)]))
      const cols = next.get(to.sec)
      if (!cols) return
      if (to.newAt !== undefined) cols.splice(Math.min(to.newAt, cols.length), 0, nodes)
      else {
        const ci = cols.findIndex((c) => c.some((g) => pathOf(g) === to.beside))
        if (ci < 0) return
        const at = cols[ci].findIndex((g) => pathOf(g) === to.beside)
        cols[ci].splice(to.pos === 'before' ? at : at + 1, 0, ...nodes)
      }
      const flat = cols.flat()
      const last = flat.indexOf(nodes.at(-1))
      const before = flat[last + 1]?.first ?? null
      const heads = [...next.values()].flatMap((list) => list.map((c) => c[0].first))
      return edit.moveGroup(pathOf(nodes[0]), nodes.flatMap(subtreeIds), to.sec, before, said, nodes.map(pathOf), heads)
    },
    orderToken: (id, group, section, at) => say(reorder.orderToken(id, group, section, at), `Moved ${id} ${at.before ? 'up' : 'down'} in its group`),
    moveToken: (id, group, section) => say(reorder.moveToken(id, group, section), `Moved ${id} to group ${group} in ${section}`),
  }
  const names = board.map((s) => s.from)
  const putSections = (list, text) => say(reorder.orderSections(list), text)
  return (
    <Edit.Provider value={edit || null}>
      {reorder && <p className="sr" role="status" aria-live="polite">{said}</p>}
      <div className={`board${reorder ? ' editing' : ''}`}>
        {board.map((s, si) => {
          const sec = { name: s.name, columns: s.columns, prev: board[si - 1], next: board[si + 1] }
          const key = `section|${s.from}`
          const here = over?.key === key ? over.pos : null
          const stepSection = (dir) => {
            const next = [...names], j = si + dir
            ;[next[si], next[j]] = [next[j], next[si]]
            focus.current = { key, dir }
            putSections(next, `Moved section ${s.name} to position ${j + 1} of ${board.length}`)
          }
          // A section dragged over another goes before it (left half) or after it (right half); a group dragged over a section's open space goes last in it.
          const sectionOver = (e) => {
            if (!reorder) return
            if (drag?.kind === 'section' && drag.from !== s.from) {
              e.preventDefault(); e.dataTransfer.dropEffect = 'move'
              const r = e.currentTarget.getBoundingClientRect()
              edit.setOver({ key, pos: e.clientX < r.left + r.width / 2 ? 'before' : 'after' })
            } else if (drag?.kind === 'group' && !e.target.closest('.set')) {
              e.preventDefault(); e.dataTransfer.dropEffect = 'move'; edit.setOver({ key, pos: 'into' })
            }
          }
          const sectionDrop = (e) => {
            if (!reorder || over?.key !== key) return
            e.preventDefault()
            const pos = over.pos, d = drag
            edit.end()
            if (d?.kind === 'section') {
              const rest = names.filter((n) => n !== d.from), at = rest.indexOf(s.from)
              const place = pos === 'before' ? at : at + 1
              putSections([...rest.slice(0, place), d.from, ...rest.slice(place)], `Moved a section to position ${place + 1} of ${board.length}`)
            } else if (d?.kind === 'group') { if (d.top) edit.place({ sec: d.section, paths: [d.path] }, { sec: s.name, newAt: s.columns.length }, `Moved group ${d.name} to ${s.name}`); else edit.moveGroup(d.path, d.ids, s.name, null) }
          }
          return (
            <section className={`tier${here ? ` drop-${here}` : ''}`} key={s.from} data-from={s.from} data-flip={`section|${s.from}`} aria-label={s.name} onDragOver={sectionOver} onDrop={sectionDrop}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) edit?.clearOver(key) }}>
              <div className="tier-head">
                <h2 draggable={!!reorder || undefined} onDragStart={reorder ? (e) => edit.start(e, { kind: 'section', from: s.from }) : undefined} onDragEnd={reorder ? edit.end : undefined}>
                  {reorder && <GripVertical size={14} className="grip" aria-hidden="true" />}
                  <span className="tier-title-box"><button type="button" className="tier-title" data-section={s.name} aria-current={s.name === selectedSection} onClick={() => onSection(s.name)}>{s.name}<span className="badge">{s.count}</span></button></span>
                  {reorder && <Arrows id={key} label={`section ${s.name}`} onStep={stepSection} left={si > 0} right={si < board.length - 1} />}
                </h2>
              </div>
              <Sec.Provider value={sec}>
                {s.count === 0 && <p className="empty-section">No tokens yet. Use Reorder to drag a group here, or move a token here from its ⋯ menu.</p>}
                <div className="columns">
                  {s.columns.map((sets, ci) => {
                    const ckey = `column|${s.from}|${ci}`
                    const last = sets.at(-1)
                    // Open space under a column's groups: a top-level group dropped here goes last in that column.
                    const colOver = (e) => {
                      if (!reorder || drag?.kind !== 'group' || !drag.top || e.target.closest('.set')) return
                      e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'move'
                      // In the gap between two groups, or under the last: the line shows where it would land.
                      const rows = [...e.currentTarget.querySelectorAll(':scope > details.set')]
                      const at = rows.findIndex((r) => e.clientY < r.getBoundingClientRect().top + r.getBoundingClientRect().height / 2)
                      const row = at < 0 ? rows.at(-1) : rows[at]
                      if (row) edit.setOver({ key: row.dataset.flip, pos: at < 0 ? 'after' : 'before', col: ckey })
                    }
                    const colDrop = (e) => {
                      if (!reorder || over?.col !== ckey) return
                      e.preventDefault(); e.stopPropagation()
                      const d = drag, o = over
                      edit.end()
                      const target = sets.find((g) => `${s.name}|${g.path ?? g.name}` === o.key)
                      if (d?.kind === 'group' && target) edit.place({ sec: d.section, paths: [d.path] }, { sec: s.name, beside: pathOf(target), pos: o.pos }, `Moved group ${d.name}`)
                    }
                    return (
                      <Fragment key={sets[0].name}>
                        {reorder && <Gap id={`${s.from}|${ci}`} at={ci} sec={s.name} />}
                        <div className="column" onDragOver={colOver} onDrop={colDrop} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) edit?.clearOver() }}>
                          {sets.map((g) => <Group key={g.name} group={g} top siblings={s.columns.flat()} column={sets} ci={ci} selected={selected} selectedGroup={selectedGroup} onSelect={onSelect} onLink={onLink} onGroup={onGroup} labels={labels} />)}
                        </div>
                      </Fragment>
                    )
                  })}
                  {reorder && <Gap id={`${s.from}|end`} at={s.columns.length} sec={s.name} end />}
                </div>
              </Sec.Provider>
            </section>
          )
        })}
      </div>
    </Edit.Provider>
  )
}

export default memo(Tokens)
