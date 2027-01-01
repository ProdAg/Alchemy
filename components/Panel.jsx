'use client'
import A11yProblems from './A11yProblems'
import { useMissing } from '../lib/missing'
import Select from './Select'
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useLayoutEffect } from 'react'
import { ArrowLeft, ArrowRight, Check, MessageSquarePlus, Pencil, Plus, Search } from 'lucide-react'
import PanelToggle from './PanelToggle'
import Drawer from './Drawer'
import NotesFor from './Guidelines'
import IconsView, { IconsMenu, removeLibrary } from './Icons'
import Tokens from './Tokens'
import TypeList from './TypeList'
import Detail from './Detail'
import GroupDetail from './GroupDetail'
import SectionDetail from './SectionDetail'
import LinkPicker from './LinkPicker'
import Markdown from './Markdown'
import { VIEWS } from './Sidebar'
import { Look, WithColours } from './Look'
import Fixes from './Fixes'
import Log from './Log'
import TokenMenu from './TokenMenu'
import { ComponentsView, ComponentDetail } from './Components'
import InspectDrawer from './InspectDrawer'
import ComponentBuilder from './ComponentBuilder'
import { Preview, RiskModal, useRun } from './Preview'
import { ComponentsMenu, DeleteComponent } from './ComponentsMenu'
import { blank } from '../lib/component-spec.mjs'
import NewComponentModal from './NewComponentModal'
import { useResize } from './useResize'
import { ThemesView, MotionView, FilesView, ChangesView, DocsView } from './Views'
import { AddMenu, ConfirmDelete, MoveToGroup, NewSection, NewToken } from './TokenModals'
import { FILTERS, firstTheme, downstreamOf, groupInfo, groupsBySection, groupWords, mentionedIn, inGroup, inTheme, isBroken, matches, referenceTo, waitingFor } from '../lib/view.mjs'

/** The list with rows that leave: a row that is no longer in `items` stays a moment, folding away, then goes. */
function useLeaving(items, scope) {
  const [leaving, setLeaving] = useState([]) // [{ n, at }] rows on their way out
  const last = useRef(items), lastScope = useRef(scope)
  useEffect(() => {
    if (lastScope.current !== scope) { lastScope.current = scope; last.current = items; setLeaving([]); return } // another system: nothing is leaving
    const now = new Set(items.map((n) => n.text))
    const gone = last.current.map((n, at) => ({ n, at })).filter((x) => !now.has(x.n.text))
    last.current = items
    if (!gone.length) return
    setLeaving((l) => [...l, ...gone.filter((g) => !l.some((x) => x.n.text === g.n.text))])
    const t = setTimeout(() => setLeaving((l) => l.filter((x) => !gone.some((g) => g.n.text === x.n.text))), 400)
    return () => clearTimeout(t)
  }, [items, scope])
  // Rows leaving keep the place they had.
  const rows = items.map((n) => ({ n }))
  for (const { n, at } of leaving) if (!rows.some((r) => r.n.text === n.text)) rows.splice(Math.min(at, rows.length), 0, { n, leaving: true })
  return rows
}

function Notes({ items, scope, empty, onToken, onSection, byId, hasSection, onAsk, asking, what = 'gap' }) {
  const rows = useLeaving(items, scope)
  const seen = new Map()
  if (!rows.length) return empty ? <p className="empty">{empty}</p> : null
  return (
    <ul className="list">
      {rows.map(({ n, leaving }, i) => {
        // A note links to what it is about: its tokens (listed, or named in its own words) and its section.
        const ids = [...new Set([...(n.tokens ?? []), ...mentionedIn(n.text, byId ?? new Map())])]
        const section = n.section && hasSection(n.section) ? n.section : null
        return (
          <li key={(() => { const k = (seen.get(n.text) ?? 0) + 1; seen.set(n.text, k); return `${n.text}#${k}` })()} className={[onAsk ? 'has-ask' : '', leaving ? 'leaving' : ''].filter(Boolean).join(' ') || undefined} aria-hidden={leaving || undefined} onClick={onAsk && !asking && !leaving ? (e) => { if (!e.target.closest('button, a')) onAsk(`Problem to solve (a ${what} in the system): ${n.text}`) } : undefined}>{n.fixed && <span className="badge info">fixed</span>} <WithColours text={n.text} />
            {onAsk && <button type="button" className="icon-btn note-ask" disabled={asking} aria-label={`Ask chat to solve this ${what}`} title={asking ? 'Chat is busy' : `Ask chat to solve this ${what}`} onClick={() => onAsk(`Problem to solve (a ${what} in the system): ${n.text}`)}><MessageSquarePlus size={15} /></button>}
            {(ids.length > 0 || section) && <div className="chips">
              {ids.slice(0, 8).map((t) => { const k = byId?.get(t); return <button key={t} className="token-link" onClick={() => onToken(t)}>{k && <Look type={k.type} value={k.value} swatch={k.swatch} parts={k.parts} />}{t}</button> })}
              {section && <button type="button" className="token-link" onClick={() => onSection(section)}>Open section {section}</button>}
            </div>}
          </li>
        )
      })}
    </ul>
  )
}

/** Shown whenever only broken tokens are listed, so it is always clear how to get the rest back. */
function BrokenBar({ count, shown, onClear }) {
  return (
    <div className="filter-bar" role="status">
      <span>{count === 0 ? 'No broken tokens left.' : `Showing ${shown} of ${count} broken token${count > 1 ? 's' : ''}.`}</span>
      <button type="button" className="button" onClick={onClear}>Clear filter</button>
    </div>
  )
}

export default function Panel({ system, byId, view, onView, onToken, open, onToggle, failed, onEdit, onDismiss, onRelink, onHistory, onFindComponents, onCommit, onCodeApplied, onAsk, asking }) {
  const { tab, query, filter, theme, selected } = view
  const deferred = useDeferredValue(query)
  // A system whose values live in its themes opens on the first theme, not on a Default that shows "Only set in a theme". Only when it is first shown: the user can pick Default afterwards.
  const shownFor = useRef(null)
  useEffect(() => {
    if (!system || shownFor.current === system.id) return
    shownFor.current = system.id
    const first = firstTheme(system)
    if (first && !theme) onView({ theme: first })
  }, [system, theme, onView])
  const shown = useMemo(
    () => (system?.tokens ?? []).filter((t) => FILTERS[filter][1](t) && matches(t, deferred)).map((t) => inTheme(t, theme, byId)),
    [system, filter, deferred, theme, byId],
  )
  // Reordering (Adam, 2026-12-31): while it is on, every token is shown (search and filters would hide the places things can go).
  const [reordering, setReordering] = useState(false)
  const everything = useMemo(() => (system?.tokens ?? []).map((t) => inTheme(t, theme, byId)), [system, theme, byId])
  useEffect(() => { setReordering(false) }, [system?.id, tab])
  const reorder = useMemo(() => (reordering && system && !system.error ? {
    // These change only how tokens are listed. They leave a drawer open as it is (`stay`).
    moveGroup: (path, ids, section, before, paths, heads) => onEdit({ tokenId: path, field: 'groupmove', text: JSON.stringify({ ids, section, before, ...(paths ? { paths } : {}), ...(heads ? { heads } : {}) }), stay: true }),
    // A token placed before or after another in its own group: a group move of that one token, which only changes the order it is listed in.
    orderToken: (id, group, section, at) => onEdit({ tokenId: group ?? '', field: 'groupmove', text: JSON.stringify({ ids: [id], section, within: true, ...at }), stay: true }),
    moveToken: (id, group, section) => onEdit({ tokenId: id, field: 'regroup', text: group, section, stay: true }),
    orderSections: (list) => onEdit({ tokenId: '', field: 'sectionorder', text: JSON.stringify(list), stay: true }),
  } : null), [reordering, system, onEdit])
  const select = useMemo(() => (id) => onView({ selected: id, group: null, section: null }), [onView])
  const isComponents = tab === 'components'
  // On the Components and Themes pages, what is picked opens a drawer there, so the page stays in view and nothing navigates away.
  const usesPick = isComponents || tab === 'themes'
  const [pick, setPick] = useState(null) // { kind: 'token', id, theme } | { kind: 'style', row, part, tag, component } | { kind: 'component', name }
  // Each section keeps its own open drawer: leaving one and coming back finds it as it was.
  const picks = useRef(new Map())
  // Chat's "Show in component": open that proposal's drawer on the Components page, then forget the request.
  useEffect(() => { if (view.inspect && isComponents) { setPick({ kind: 'proposal', ...view.inspect }); onView({ inspect: null }) } }, [view.inspect, isComponents, onView])
  const pickNow = useRef(pick)
  pickNow.current = pick
  const pickKey = `${system?.id} ${tab}`
  const pickFor = useRef(pickKey)
  useLayoutEffect(() => {
    if (pickFor.current === pickKey) return
    picks.current.set(pickFor.current, pickNow.current)
    pickFor.current = pickKey
    setPick(picks.current.get(pickKey) ?? null)
  }, [pickKey])
  const token = tab === 'icons' ? null : usesPick ? (pick?.kind === 'token' ? byId.get(pick.id) ?? null : null) : selected ? byId.get(selected) : null
  // Back and forward through what was opened one after another in the drawer (tokens, themes, parts, components). A closed drawer starts a new trail.
  const curTheme = usesPick ? (pick?.theme ?? '') : theme
  const cur = usesPick ? (pick ? { key: `${system?.id}\n${tab}\n${JSON.stringify(pick)}`, pick } : null) : token ? { key: `${system?.id}\n${tab}\n${token.id}\n${curTheme}`, id: token.id, theme: curTheme } : null
  const curKey = cur?.key ?? null
  const [trail, setTrail] = useState({ items: [], i: -1 })
  const stepping = useRef(false)
  const curNow = useRef(cur)
  curNow.current = cur
  useEffect(() => {
    const c = curNow.current
    if (!c) { setTrail((t) => (t.items.length ? { items: [], i: -1 } : t)); return }
    if (stepping.current) { stepping.current = false; return }
    setTrail((t) => {
      if (t.items[t.i]?.key === c.key) return t
      const scope = (k) => k.split('\n').slice(0, 2).join()
      const items = [...t.items.slice(0, t.i + 1).filter((x) => scope(x.key) === scope(c.key)), c]
      return { items, i: items.length - 1 }
    })
  }, [curKey])
  const stepTo = (i) => {
    const e = trail.items[i]
    stepping.current = true
    setTrail((t) => ({ ...t, i }))
    if (usesPick) setPick(e.pick)
    else onView({ selected: e.id, theme: e.theme, group: null, section: null })
  }
  const nav = trail.items.length > 1 ? { canBack: trail.i > 0, canForward: trail.i < trail.items.length - 1, onBack: () => stepTo(trail.i - 1), onForward: () => stepTo(trail.i + 1) } : null
  const brokenCount = useMemo(() => (system?.tokens ?? []).filter(isBroken).length, [system])
  // (the trail above)() => (system?.tokens ?? []).filter(isBroken).length, [system])
  const [linking, setLinking] = useState(null) // { id, anchor }
  const [deleting, setDeleting] = useState(null) // { kind, id, count, users }
  const [adding, setAdding] = useState(null) // { prefix }
  const [addingSection, setAddingSection] = useState(false)
  const [grouping, setGrouping] = useState(null) // a token being moved to a group
  const groupSections = useMemo(() => groupsBySection(system?.tokens ?? [], system?.sectionOrder), [system])
  const groupNames = useMemo(() => [...new Set((system?.tokens ?? []).map((t) => t.group).filter((g) => g && !g.startsWith('sets.')))].sort(), [system])
  const askDelete = (token) => setDeleting({ kind: 'token', id: token.id, ids: [token.id], ...downstreamOf([token.id], byId) })
  const askDeleteGroup = (path, info) => setDeleting({ kind: 'group', id: path, ids: info.members.map((t) => t.id), ...downstreamOf(info.members.map((t) => t.id), byId) })
  const askAdd = (path) => setAdding({ prefix: path ? path + (system.css ? '-' : '.') : '' })
  const openLink = useCallback((id, anchor, part) => setLinking({ id, anchor, part }), [])
  const closeLink = useCallback(() => setLinking(null), [])
  useEffect(() => setLinking(null), [system?.id, tab, theme])
  const linkFrom = linking ? byId.get(linking.id) : null
  const isTokens = tab === 'tokens'
  // The Type view is the same tokens, filtered the same way, shown as type; its details open in the same drawer.
  const isType = tab === 'type'
  const isList = isTokens || isType
  const group = tab !== 'icons' && !usesPick && !token && view.group && system?.tokens.some((t) => inGroup(t, view.group)) ? view.group : null
  const section = tab !== 'icons' && !usesPick && !token && !group && view.section && (system?.tokens.some((t) => t.heading === view.section) || system?.emptySections?.some((s) => s.name === view.section)) ? view.section : null
  const run = useRun(system?.id, !!system?.repo && isComponents)
  const [setup, setSetup] = useState(false)
  const [delComp, setDelComp] = useState(null) // the component being deleted
  // A component being made: it is in the list from the click on New component, with a name filled in, until it is saved or discarded.
  const [pending, setPending] = useState(null) // { id: '__new', name, spec }
  // Unsaved designs are kept in this browser, so a reload (or a build error) doesn't lose them. Saved or discarded ones are removed.
  const drafts = useMemo(() => {
    const key = `alchemy-drafts:${system?.id}`, m = new Map()
    try { for (const [k, v] of Object.entries(JSON.parse(localStorage.getItem(key) ?? '{}'))) m.set(k, v) } catch {}
    const save = () => { try { m.size ? localStorage.setItem(key, JSON.stringify(Object.fromEntries(m))) : localStorage.removeItem(key) } catch {} }
    const { set, delete: del } = m
    m.set = (k, v) => { set.call(m, k, v); save(); return m }
    m.delete = (k) => { const r = del.call(m, k); save(); return r }
    return m
  }, [system?.id])
  useEffect(() => { const d = drafts.get('__new'); setPending(d ? { id: '__new', name: d.name, spec: d } : null) }, [drafts])
  const [creating, setCreating] = useState(false) // the New component window (name, what it is for) is open
  const newName = () => { for (let n = 1; ; n++) { const name = `NewComponent${n}`; if (!(system?.components ?? []).some((c) => c.name === name)) return name } }
  const startNew = (spec = null) => {
    if (pending) return onView({ tab: 'components', component: '__new', selected: null })
    const name = spec?.name && !(system?.components ?? []).some((c) => c.name === spec.name) ? spec.name : newName()
    setPending({ id: '__new', name, spec: { ...(spec ?? blank(name)), name } })
    onView({ tab: 'components', component: '__new', selected: null })
  }
  useEffect(() => { const on = (e) => startNew(e.detail ?? null); window.addEventListener('alchemy-open-builder', on); return () => window.removeEventListener('alchemy-open-builder', on) })
  const comps = useMemo(() => [...(system?.components ?? []), ...(pending ? [{ id: '__new', name: pending.name || 'Untitled', draft: true, spec: pending.spec, purpose: '', files: [], uses: [], variants: [], props: [] }] : [])], [system?.components, pending])
  const chosen = comps.find((c) => c.id === view.component) ?? comps[0]
  const { width: drawerW, handle: drawerHandle } = useResize('alchemy.drawer-width', { min: 280, max: () => Math.max(400, window.innerWidth - 900) })
  const panelEl = useRef(null)
  const [edge, setEdge] = useState(true) // the pane reaches the screen's right edge, so a drawer covers it and its content makes room
  const [slot, setSlot] = useState(null) // where the preview's Inspect and Stop go: the pane's header
  const [iconSel, setIconSel] = useState(null) // the icon whose drawer is open
  const drawer = (isTokens && (!!token || !!group || !!section)) || (isType && !!token) || (usesPick && !!pick) || (tab === 'icons' && !!iconSel)
  useLayoutEffect(() => { const r = panelEl.current?.getBoundingClientRect(); setEdge(!r || r.right >= window.innerWidth - 2) }, [drawer, open])
  const openGroup = useCallback((path) => onView({ tab: 'tokens', selected: null, section: null, group: path }), [onView])
  const openSection = useCallback((name) => onView({ tab: 'tokens', selected: null, group: null, section: name }), [onView])
  const body = useRef(null)
  const [menu, setMenu] = useState(null) // { id, at }
  useEffect(() => setMenu(null), [system?.id, tab])
  const menuToken = menu?.id ? byId.get(menu.id) : null
  const menuGroup = menu?.group && system?.tokens.some((t) => inGroup(t, menu.group)) ? menu.group : null
  const sectionNames = useMemo(() => [...new Set([...(system?.tokens ?? []).map((t) => t.heading), ...(system?.emptySections ?? []).map((s) => s.name)])], [system])
  const openMenu = (e) => {
    // A group's header: its name button says which group.
    const head = e.target.closest?.('summary')
    const path = head?.querySelector('[data-group]')?.dataset.group
    if (path && isTokens) {
      e.preventDefault()
      const box = head.getBoundingClientRect()
      return setMenu({ group: path, at: e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : { x: box.left + 24, y: box.bottom } })
    }
    const row = e.target.closest?.('.token[data-id], .type-row[data-id]')
    if (!row) return
    e.preventDefault()
    const box = row.getBoundingClientRect()
    // From the keyboard there is no pointer, so open it at the row.
    setMenu({ id: row.dataset.id, at: e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : { x: box.left + 24, y: box.bottom } })
  }
  // Each tab keeps its own scroll position, so coming back to it finds it where it was left.
  const scrolls = useRef(new Map())
  const where = `${system?.id} ${tab}`
  useLayoutEffect(() => { if (body.current) body.current.scrollTop = scrolls.current.get(where) ?? 0 }, [where])
  // Keep the selected row clear of the drawer. scroll-padding in the CSS reserves the drawer's width.
  const lastTab = useRef(tab)
  useEffect(() => {
    // Changing tab restores that tab's own position instead.
    if (lastTab.current !== tab) { lastTab.current = tab; return }
    const find = token ? (isType ? `.type-row[data-id="${CSS.escape(token.id)}"]` : `.token[data-id="${CSS.escape(token.id)}"] .value`) : group ? `.group-name[data-group="${CSS.escape(group)}"]` : section ? `.tier-title[data-section="${CSS.escape(section)}"]` : null
    if (drawer && find) [...(body.current?.querySelectorAll(find) ?? [])].find((el) => !el.closest('[hidden]'))?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [drawer, token, group, section, isType, tab])
  // Views with state of their own (open groups, the selected story, a document) stay mounted once visited, so coming back finds them as they were.
  const [iconsOpen, setIconsOpen] = useState(false), [iconsVer, setIconsVer] = useState(0), [iconsHas, setIconsHas] = useState(false)
  // A note refers to several things: following one goes to that thing.
  const openRef = (r) => {
    if (r.kind === 'component') { const c = (system.components ?? []).find((x) => x.name === r.name); if (c) onView({ tab: 'components', component: c.id, selected: null }) }
    else if (r.kind === 'token') onToken(r.name)
    else { setIconSel(r.name); onView({ tab: 'icons' }) }
  }
  const KEEP = ['tokens', 'type', 'themes', 'motion', 'components', 'docs']
  const visited = useRef(new Set())
  if (system && KEEP.includes(tab)) visited.current.add(`${system.id} ${tab}`)
  const viewFor = (t) => (
    !system ? <p className="empty">No imported systems. Run npm run data, then reload.</p>
          : system.error ? <p className="notice" role="alert">This import could not be read: {system.error}. Run npm run data to rebuild it.</p>
            : t === 'themes' ? <ThemesView system={system} byId={byId} onPick={(id, theme) => setPick({ kind: 'token', id, theme })} />
            : t === 'motion' ? <MotionView system={system} onToken={onToken} />
            : t === 'icons' ? <IconsView system={system} selected={iconSel} onSelect={setIconSel} onOpenRef={openRef} version={iconsVer} loading={iconsOpen} onHas={setIconsHas} onAdd={() => setIconsOpen(true)} onLoadClose={() => setIconsOpen(false)} onChanged={() => setIconsVer((n) => n + 1)} />
            : t === 'files' ? <FilesView system={system} />
            : t === 'changes' ? <ChangesView system={system} onCommit={onCommit} />
            : t === 'docs' ? <DocsView system={system} byId={byId} onToken={onToken} />
            : t === 'components' ? <ComponentsView components={comps} selected={view.component} onOpen={(id) => onView({ component: id })} state={system.componentsState} onFind={system.repo ? onFindComponents : undefined}
              renderDetail={(c) => <ComponentBuilder key={c.id} system={system} byId={byId} run={run.run} onSetup={() => setSetup(true)} component={c} stash={drafts} onEdit={onEdit} onName={(name) => setPending((p) => (p && p.name !== name ? { ...p, name } : p))}
                onSaved={(name) => { setPending(null); onView({ component: name.toLowerCase(), selected: null }) }} onGone={() => { setPending(null); onView({ component: null, selected: null }) }}>
                {(build) => <ComponentDetail component={c} byId={byId} onToken={onToken} preview={system.repo ? (details) => <Preview onApplied={onCodeApplied} onPoll={run.poll} system={system} component={c} onAsk={onAsk} asking={asking} onGuideline={openRef} actionsSlot={tab === 'components' ? slot : null} byId={byId} onPick={setPick} picked={pick} run={run.run} onSetup={() => setSetup(true)} onStop={run.stop} details={details} build={build} /> : null} />}
              </ComponentBuilder>} />
            : t === 'type' ? <TypeList labels={filter === 'low'} tokens={shown.filter((t) => t.type === 'typography')} selected={selected} onSelect={select} />
            : t === 'tokens' ? <>{!(filter === 'broken' && brokenCount === 0) && <Tokens labels={filter === 'low'} tokens={reorder ? everything : shown} all={system.tokens} order={system.sectionOrder} empty={reorder || (!query && filter === 'all') ? system.emptySections : undefined} reorder={reorder} selected={selected} selectedGroup={view.group} selectedSection={view.section} onSelect={select} onLink={openLink} onGroup={openGroup} onSection={openSection} />}</>
              : t === 'problems' ? <><A11yProblems system={system} onOpen={(id) => onView({ tab: 'components', component: id, selected: null })} /><Fixes system={system} byId={byId} onEdit={onEdit} onToken={onToken} /><Notes scope={system.id} items={system.problems.filter((n) => !n.fixed)} empty="No problems recorded for this import." what="problem" onAsk={onAsk} asking={asking} onToken={onToken} onSection={openSection} hasSection={(n) => sectionNames.includes(n)} byId={byId} /></>
                : t === 'log' ? <Log system={system} byId={byId} onToken={onToken} onHistory={onHistory} />
                : t === 'gaps' ? <GapsView system={system} onAsk={onAsk} asking={asking} onToken={onToken} onSection={openSection} hasSection={(n) => sectionNames.includes(n)} byId={byId} />
                  : system.report ? <Markdown text={system.report} tokenIds={byId} onToken={onToken} /> : <p className="empty">This import has no report.</p>
  )
  const title = { icons: 'Icons', themes: 'Themes', motion: 'Motion', files: 'Files', changes: 'Changes', docs: 'Documentation' }[tab] ?? (isType ? 'Type' : isComponents ? 'Components' : tab === 'log' ? 'Log' : null) ?? VIEWS.find(([k]) => k === tab)?.[1] ?? 'Tokens'
  const expand = <PanelToggle side="right" open={open} onClick={onToggle} />
  return (
    <aside ref={panelEl} className={`panel${open ? '' : ' collapsed'}`} aria-label="Imported data"
      onKeyDown={(e) => { if (e.key === 'Escape' && drawer) onView({ selected: null, group: null, section: null }) }}>
      {!isList && (
        <div className="bar">
          <h2 className={`view-title${isComponents && comps.length ? ' has-picker' : ''}`}>{title}</h2>
          {isComponents && comps.length > 0 && <Select className="select component-picker" aria-label="Component" value={chosen.id} onChange={(e) => onView({ component: e.target.value })}>
            {comps.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>}
          {tab === 'icons' && system && !system.error && <IconsMenu hasLibrary={iconsHas} onLoad={() => setIconsOpen(true)} onRemove={async () => { await removeLibrary(system.id); setIconsVer((n) => n + 1) }} />}
          <span className="bar-slot" ref={setSlot} />
          {isComponents && system?.repo && !system.error && <button type="button" className="button panel-add" disabled={system.componentsState?.state === 'running'} onClick={() => (pending ? startNew() : setCreating(true))}><Plus size={14} />New component</button>}
          {isComponents && system?.repo && !system.error && comps.length > 0 && <ComponentsMenu building={!!chosen?.draft} running={['running', 'starting', 'installing'].includes(run.run?.state)} component={chosen} onStop={run.stop} onDelete={() => (chosen.draft ? window.dispatchEvent(new Event('alchemy-builder-discard')) : setDelComp(chosen))} />}
          {expand}
        </div>
      )}
      {isList && (
        <div className="bar toolbar">
          <label className="field"><Search size={14} /><span className="sr">Search tokens</span><input type="search" placeholder="Search names or values" value={query} onChange={(e) => onView({ query: e.target.value })} /></label>
          <Select className="select" aria-label="Show" value={filter} onChange={(e) => onView({ filter: e.target.value })}>
            {Object.entries(FILTERS).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
          </Select>
          {system?.themes.length > 0 && (
            <Select className="select" aria-label="Theme" value={theme} onChange={(e) => onView({ theme: e.target.value })}>
              <option value="">Default theme</option>
              {system.themes.map((t) => <option key={t} value={t}>{t}</option>)}
            </Select>
          )}
          <AddMenu disabled={!system || !!system.error} onToken={() => askAdd(null)} onSection={() => setAddingSection(true)} />
          {tab === 'tokens' && <button type="button" className={`button icon-button${reordering ? ' on' : ''}`} aria-pressed={reordering} aria-label="Reorder" title={reordering ? 'Done reordering' : 'Reorder sections, groups and tokens'} disabled={!system || !!system.error || !system.tokens.length} onClick={() => setReordering((r) => !r)}>{reordering ? <Check size={14} /> : <Pencil size={14} />}</button>}
          {expand}
        </div>
      )}
      {failed && failed.systemId === system?.id && !(drawer && failed.tokenId === (token?.id ?? group ?? section)) && (
        <p className="notice save-failed" role="alert">
          <span>{failed.field === 'sectionorder' ? 'The order of the sections was not saved.' : <><button type="button" className="token-link" onClick={() => (failed.field === 'group' || failed.field === 'groupmove' ? openGroup(failed.tokenId) : failed.field === 'section' ? openSection(failed.tokenId) : onToken(failed.tokenId))}>{failed.tokenId}</button> was not saved.</>} {failed.message}</span>
          <button type="button" className="button" onClick={onDismiss}>Dismiss</button>
        </p>
      )}
      {reorder && <p className="reorder-hint" role="status">Drag to reorder, or use the arrows and ⋯ buttons. Search and filters are off.</p>}
      {isTokens && filter === 'broken' && system && !system.error && <BrokenBar count={brokenCount} shown={shown.length} onClear={() => onView({ filter: 'all', query: '' })} />}
      <div className="panel-main" style={drawerW ? { '--drawer': `${drawerW}px` } : undefined}>
      <div ref={body} onContextMenu={openMenu} onScroll={(e) => scrolls.current.set(where, e.currentTarget.scrollTop)} className={`panel-body${isTokens ? ' tokens-view' : ''}${drawer && edge ? ' has-drawer' : ''}`} id="panel-body" role="region" aria-label={title}>
        {!system || system.error || !KEEP.includes(tab) && !KEEP.some((t) => visited.current.has(`${system.id} ${t}`)) ? viewFor(tab) : <>
          {KEEP.filter((t) => t === tab || visited.current.has(`${system.id} ${t}`)).map((t) => <div key={`${system.id} ${t}`} data-view={t} hidden={t !== tab}>{viewFor(t)}</div>)}
          {!KEEP.includes(tab) && viewFor(tab)}
        </>}
      </div>
      {creating && system?.repo && <NewComponentModal system={system} defaultName={newName()} onCancel={() => setCreating(false)} onDone={(spec) => { setCreating(false); startNew(spec) }} />}
      {delComp && <DeleteComponent systemId={system.id} component={delComp} onClose={() => setDelComp(null)} onDeleted={() => { setDelComp(null); onView({ component: null, selected: null }) }} />}
      {setup && <RiskModal system={system} onClose={() => setSetup(false)} onStarted={() => { setSetup(false); run.poll() }} />}
      {drawer && tab !== 'icons' && <Drawer width={drawerW} nav={!!nav}>
      {nav && <div className="detail-nav"><button type="button" className="icon-btn" onClick={nav.onBack} disabled={!nav.canBack} aria-label="Back" title="Back"><ArrowLeft size={15} /></button><button type="button" className="icon-btn" onClick={nav.onForward} disabled={!nav.canForward} aria-label="Forward" title="Forward"><ArrowRight size={15} /></button></div>}
        <div className="resize-handle detail-resize" {...drawerHandle((h) => h.parentElement.querySelector('.detail')?.offsetWidth, 380)} />
      {group && <GroupDetail path={group} system={system} failed={failed?.systemId === system.id ? failed : null} onEdit={onEdit} onSelect={onToken} onGroup={openGroup} onRelink={onRelink} onClose={() => onView({ group: null })} onAdd={askAdd} onDelete={askDeleteGroup} />}
      {section && <SectionDetail name={section} system={system} failed={failed?.systemId === system.id ? failed : null} onEdit={onEdit} onSelect={onToken} onGroup={openGroup} onClose={() => onView({ section: null })} />}
      {token && <Detail generated={system.generated ?? []} onOpenFile={(file, line) => fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'run-open', id: system.id, file, line }) }).catch(() => {})} components={(system.components ?? []).filter((c) => c.uses.some((u) => u.token === token.id))} onComponent={(id) => onView({ tab: 'components', component: id, selected: null })} labels={filter === 'low'} notes={system.repo ? <NotesFor system={system} kind="token" name={token.id} onOpen={openRef} /> : null} token={token} byId={byId} theme={usesPick ? (pick?.theme ?? '') : theme} css={system.css} failed={failed?.systemId === system.id ? failed : null} onEdit={onEdit} onLink={openLink} waiting={waitingFor(token.id, system.tokens).length} onRelink={() => onRelink([token.id])} onSelect={usesPick ? (id) => setPick({ kind: 'token', id, theme: pick?.theme ?? '' }) : onToken} onTheme={(t) => usesPick ? setPick((p) => p && { ...p, theme: t }) : onView({ theme: t })} onClose={() => usesPick ? setPick(null) : onView({ selected: null })} onDelete={askDelete} />}
      {isComponents && pick && pick.kind !== 'token' && <InspectDrawer pick={pick} system={system} byId={byId} onPick={setPick} onEdit={onEdit} groups={groupNames} onApplied={onCodeApplied} onOpenComponent={(id) => { setPick(null); onView({ component: id }) }} onClose={() => setPick(null)} />}
      </Drawer>}
      </div>
      {deleting && <ConfirmDelete kind={deleting.kind} name={deleting.id} ids={deleting.ids} direct={deleting.direct} indirect={deleting.indirect} onClose={() => setDeleting(null)}
        onConfirm={() => onEdit({ tokenId: deleting.id, field: deleting.kind === 'group' ? 'deletegroup' : 'delete', text: '', quiet: true })} />}
      {adding && <NewToken prefix={adding.prefix} css={system.css} groups={groupNames} sections={groupSections} words={groupWords(system.tokens)} onClose={() => setAdding(null)}
        onCreate={({ name, type, value, group, section }) => onEdit({ tokenId: name, field: 'add', type, text: value, hand: true, group, section, quiet: true })} />}
      {addingSection && <NewSection onClose={() => setAddingSection(false)} onCreate={async (name) => { const message = await onEdit({ tokenId: name, field: 'sectionadd', text: '', quiet: true }); if (!message) onView({ tab: 'tokens', selected: null, group: null, section: name }); return message }} />}
      {grouping && <MoveToGroup token={grouping} groups={groupNames} sections={groupSections} css={system.css} onClose={() => setGrouping(null)} onMove={(to) => onEdit({ tokenId: grouping.id, field: 'regroup', text: to, quiet: true })} />}
      {menuGroup && <TokenMenu group={menuGroup} locked={menuGroup.startsWith('sets.')} at={menu.at} onClose={() => setMenu(null)} onOpen={openGroup}
        onAdd={askAdd} onDeleteGroup={(path) => askDeleteGroup(path, groupInfo(path, system.tokens, system.css))} />}
      {menuToken && <TokenMenu token={menuToken} onGroup={setGrouping} onDelete={askDelete} sections={sectionNames} at={menu.at} onClose={() => setMenu(null)} onOpen={onToken}
        onMove={async (name) => { const id = menuToken.id; await onEdit({ tokenId: id, field: 'move', text: name }) }} />}
      {linkFrom && (
        <LinkPicker token={linkFrom} tokens={system.tokens} byId={byId} theme={curTheme} anchor={linking.anchor} onClose={closeLink}
          onPick={(id) => { closeLink(); const input = curTheme ? linkFrom.themes?.[curTheme]?.input ?? linkFrom.input : linkFrom.input; onEdit({ tokenId: linkFrom.id, field: 'value', text: linking.part ? input.replace(linking.part, referenceTo(id, system.css)) : referenceTo(id, system.css), theme: curTheme }) }} />
      )}
    </aside>
  )
}

/** The Gaps view: what the system lacks (worked out from the system itself), then the gaps recorded for it, all as the same rows: click one, or its icon, to ask chat to solve it. */
function GapsView({ system, ...rest }) {
  const missing = useMissing(system)
  const items = useMemo(() => [...missing.map((text) => ({ text, tokens: [] })), ...system.gaps], [missing.join('\n'), system.gaps]) // eslint-disable-line react-hooks/exhaustive-deps
  return <Notes scope={system.id} items={items} empty="No gaps recorded for this import." {...rest} />
}
