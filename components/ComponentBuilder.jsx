'use client'
// The Build tab of a component (Change 27). The user designs a draft (layers, layout, tokens, states, or code), sees it drawn live by the
// repository's own Storybook, steps back and forward through every change, and saves it: Claude then writes the real component.
// This file holds the state; Preview draws it: the draft in the preview area, the layers and properties in the tab, Save and Discard in the footer.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { takeReal, liveEditsOf, asDrawn, cssOf, realStyle, addChild, blank, canAdd, duplicate, find, mapNode, moveNode, placeNode, node as makeNode, normalise, cleanA11y, mergeDerived, layerSheet, removeNode, setStyle, styleIn } from '../lib/component-spec.mjs'
import { stateSuffix } from '../lib/repo/state-selector.mjs'
import { Layers, LayerTools, Properties, StateMenu } from './BuilderParts'
import Select from './Select'
import { NewToken } from './TokenModals'
import { groupWords, referenceTo } from '../lib/view.mjs'
import { iconDefaults, textDefaults } from '../lib/text-defaults.mjs'

const call = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => {
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error ?? 'That didn’t work.')
  return d
})

/** Undo and redo over whole drafts. Edits with the same `key` within a moment (typing in one field) count as one step. */
export function useHistory(initial) {
  const [h, setH] = useState({ past: [], present: initial, future: [], key: null, at: 0 })
  const set = useCallback((fn, key = null) => setH((s) => {
    const next = typeof fn === 'function' ? fn(s.present) : fn
    if (next === s.present) return s
    const now = Date.now(), merge = key && s.key === key && now - s.at < 800
    return { past: merge ? s.past : [...s.past.slice(-99), s.present], present: next, future: [], key, at: merge ? s.at : now }
  }), [])
  const undo = useCallback(() => setH((s) => (s.past.length ? { past: s.past.slice(0, -1), present: s.past.at(-1), future: [s.present, ...s.future], key: null, at: 0 } : s)), [])
  const quiet = useCallback((fn) => setH((s) => { const next = fn(s.present); return next === s.present ? s : { ...s, present: next } }), []) // a change that is not the user's: no undo step
  const reset = useCallback((spec) => setH({ past: [], present: spec, future: [], key: null, at: 0 }), [])
  const redo = useCallback(() => setH((s) => (s.future.length ? { past: [...s.past, s.present], present: s.future[0], future: s.future.slice(1), key: null, at: 0 } : s)), [])
  return { spec: h.present, set, quiet, undo, redo, reset, canUndo: h.past.length > 0, canRedo: h.future.length > 0, steps: h.past.length }
}

/**
 * Loads the saved design of a component and gives `children` what the Preview needs for its Build tab (`build`): the draft preview, the tab's
 * body, the hand-code editor, and Save and Discard. A component made outside the builder has no design, so `build.available` is false.
 * `stash` keeps unsaved changes while another component is shown.
 */
/** A component made outside the builder has no saved design: it starts as an empty one, and the layers of its real story fill it in (they are what the Build tab edits). */
const bare = (name) => ({ name, description: '', relations: '', code: '', states: [], root: { id: 'root', type: 'frame', name: String(name || 'Component'), style: {}, states: {}, children: [] } })

export default function ComponentBuilder(props) {
  const { system, component, stash, children } = props
  const isNew = !!component.draft
  const [saved, setSaved] = useState(isNew ? { spec: component.spec } : null) // { spec } (null spec: no design), or null while loading
  useEffect(() => {
    if (isNew) return setSaved({ spec: component.spec })
    let stop = false
    setSaved(null)
    call('/api/repo', { action: 'component-spec', id: system.id, name: component.name }).then((d) => { if (!stop) setSaved({ spec: d.spec ? normalise(d.spec).spec : bare(component.name), generated: !!d.generated }) }, () => { if (!stop) setSaved({ spec: bare(component.name) }) })
    return () => { stop = true }
  }, [system.id, component.id, component.name, isNew])
  if (!saved) return children({ available: false, loading: true })
  return <Inner key={component.id} {...props} isNew={isNew} generated={!!saved.generated} baseline={saved.spec} initial={stash.get(component.id) ?? saved.spec}>{children}</Inner>
}

const ids = (n, out = new Set()) => { out.add(n.id); n.children.forEach((c) => ids(c, out)); return out }

function Inner({ system, byId, run, onSetup, component, isNew, generated, baseline: first, initial, stash, onEdit, onName, onSaved, onGone, children }) {
  const [baseline, setBaseline] = useState(first)
  const { spec, set, quiet, undo, redo, reset, canUndo, canRedo, steps } = useHistory(initial)
  const [sel, setSel] = useState(null) // no layer is selected when the tab opens
  const [stateId, setStateId] = useState(null)
  const rootDefault = useRef(null), rootByState = useRef({}) // the component's own element as the preview draws it with nothing held, and with each state held: its classes and attributes (E12)
  const readRoot = () => new Promise((ok) => { const req = Math.random().toString(36).slice(2); const on = (e) => { if (e.detail?.req === req) { window.removeEventListener('alchemy-root-attrs', on); ok({ classes: e.detail.classes ?? [], attrs: e.detail.attrs ?? {} }) } }; window.addEventListener('alchemy-root-attrs', on); window.dispatchEvent(new CustomEvent('alchemy-want-root-attrs', { detail: { req } })); setTimeout(() => { window.removeEventListener('alchemy-root-attrs', on); ok(null) }, 4000) })
  const [storyControls, setStoryControls] = useState([]) // the story's controls that can be a state (list and yes/no props), from the Overview's own list (Change 36, E10)
  const [editing, setEditing] = useState(false) // the Build tab is showing: Undo, Redo and ⌘Z belong to the design, even when the real story (not the draft page) is what is drawn
  const drafted = isNew || generated // drawn as a page of real components (a new component, or one this app wrote from its design), not as the code's own story with temporary layers
  const [active, setActive] = useState(drafted) // the draft is drawn only while the Build tab (or, for a new component, any tab) shows
  const [draft, setDraft] = useState({ url: '', problems: [] })
  const [checks, setChecks] = useState(null) // the accessibility check of the preview: null until it has run, then the problems found
  const checksRef = useRef(null); checksRef.current = checks
  const specNow = useRef(spec); specNow.current = spec
  const baselineNow = useRef(baseline); baselineNow.current = baseline
  const [origins, setOrigins] = useState({}), usesRef = useRef({}) // layer id -> { name, uses }: layers drawn by another component's code (E13)
  const [repeats, setRepeats] = useState({}), nthRef = useRef(new Map()), [scopeAll, setScopeAll] = useState(() => new Set()) // layers the code draws more than once (list items, a nested component used in several places): id -> { n, at }; scopeAll: the ones whose edits are meant for every copy (E11)
  const scopeOf = (id) => repeats[id] ?? (origins[id]?.uses > 1 ? { n: origins[id].uses, at: 0, nested: origins[id].name } : null) // a layer more than one place draws: a list item, or a nested component used elsewhere too (E11, E13)
  const writtenRef = useRef(new Set()) // layers made here that the app has written to the code: they come back from the preview as the code's own layers, so the design's temporary copies are ignored and dropped
  const dropWritten = (sp) => (writtenRef.current.size ? { ...sp, root: [...writtenRef.current].reduce((x, i) => removeNode(x, i), sp.root) } : sp)
  const parentRef = useRef(new Map()) // layer id -> its parent layer's id
  const [methods, setMethods] = useState({}) // layer id -> 'inline' | 'tailwind': written by the app at Save, not by the live stylesheet writer (E5)
  const srcRef = useRef(new Map()) // layer id -> where its code is (data-src: file:line:column), from the preview's marks (Change 36)
  const realRef = useRef(new Set()), knownRef = useRef(new Set()), goneRef = useRef(new Set()), structSent = useRef('') // ids the code draws; ids ever known as real or saved; real layers deleted here, not saved yet
  const [saving, setSaving] = useState(null) // null, or { busy, step, steps } or { error }
  const [confirm, setConfirm] = useState(false)
  const [icons, setIcons] = useState([])
  const [newTok, setNewTok] = useState(null)
  const root = useRef(null)
  const components = system.components ?? []
  const nodeNow = find(spec.root, sel) ?? null // null: no layer selected
  const dirty = isNew ? steps > 0 : JSON.stringify(spec) !== JSON.stringify(baseline)
  const hidden = !active
  const mine = active || editing // the header's Undo and Redo and the keys act on this design

  // Unsaved changes are kept while another component is shown.
  const keep = useRef({}); keep.current = { spec, dirty }
  const gone = useRef(false) // saved or discarded: nothing to keep
  useEffect(() => () => { if (gone.current) return; if (keep.current.dirty || isNew) stash.set(component.id, keep.current.spec); else stash.delete(component.id) }, [])
  useEffect(() => { if (gone.current) return; if (dirty || isNew) stash.set(component.id, spec); else stash.delete(component.id) }, [spec, dirty]) // also while editing, so a reload keeps it
  useEffect(() => { if (isNew) onName?.(spec.name) }, [spec.name, isNew])

  useEffect(() => { if (sel && !find(spec.root, sel)) setSel(spec.root.id) }, [spec, sel])
  useEffect(() => {
    const on = (e) => { if (e.detail?.id === component.id) setStoryControls(e.detail.controls ?? []) }
    window.addEventListener('alchemy-preview-controls', on); window.dispatchEvent(new CustomEvent('alchemy-want-controls'))
    return () => window.removeEventListener('alchemy-preview-controls', on)
  }, [component.id])
  // The state being edited is shown in the preview, as the Overview tab shows it: a browser state holds the main part in it, a prop value sets that control (E10).
  useEffect(() => {
    if (!editing || drafted) return
    const st = stateId ? spec.states.find((s) => s.id === stateId) : null
    const norm = (x) => String(x).toLowerCase().replace(/[^a-z0-9]/g, '')
    let main = '', values = {}
    if (st?.variant) { const [k, v] = st.variant.split('='); values = { [k]: v === 'true' ? 'on' : v } }
    else if (st) {
      const n = st.name.toLowerCase()
      if (/hover/.test(n)) main = 'hover'; else if (/focus/.test(n)) main = 'focus'; else if (/press|activ/.test(n)) main = 'active'
      else { const c = storyControls.find((x) => x.kind === 'boolean' && [norm(st.name), `is${norm(st.name)}`, `force${norm(st.name)}`].includes(norm(x.name))); if (c) values = { [c.name]: 'on' } }
    }
    window.dispatchEvent(new CustomEvent('alchemy-build-state', { detail: { main, values } }))
    const t = setTimeout(async () => { if (main) return; const r = await readRoot(); if (!r) return; if (!st) rootDefault.current = r; else rootByState.current[st.id] = r }, 1800) // once the preview has drawn it
    return () => { clearTimeout(t); window.dispatchEvent(new CustomEvent('alchemy-build-state', { detail: { main: '', values: {} } })) } // leaving the tab or the state lets go
  }, [stateId, editing, drafted, storyControls, spec.states])
  useEffect(() => { if (stateId && !spec.states.some((s) => s.id === stateId)) setStateId(null) }, [spec.states, stateId])
  useEffect(() => { call('/api/icons', { action: 'list', id: system.id }).then((d) => setIcons(d.icons ?? [])).catch(() => {}) }, [system.id])
  // The draft files are removed when the view goes away.
  useEffect(() => () => { call('/api/repo', { action: 'component-draft-discard', id: system.id }).catch(() => {}) }, [system.id])

  // The draft page is rewritten a moment after each change; Storybook's server redraws it.
  useEffect(() => {
    if (hidden) return
    const t = setTimeout(() => { call('/api/repo', { action: 'component-draft', id: system.id, spec, state: stateId }).then(setDraft, (e) => setDraft({ url: '', problems: [e.message] })) }, 250)
    return () => clearTimeout(t)
  }, [spec, stateId, system.id, hidden])

  // A design drawn by code: the layers' changes are sent to the open preview at once (the page is rewritten a moment later to keep it in step).
  useEffect(() => { if (!hidden && spec.code) frameEl.current?.contentWindow?.postMessage({ alchemyDraft: 'css', css: layerSheet(spec, stateId, iconUrls(spec, icons)) }, '*') }, [spec, stateId, hidden, icons])
  const update = (id, fn, key) => set((s) => ({ ...s, root: mapNode(s.root, id, fn) }), key)
  // A saved component's layer edit is also written to its real files (the preview, in Preview.jsx, finds the element and writes it): Change 33.
  const onStyle = (k, v) => { if (!sel) return; update(sel, (n) => setStyle(n, stateId, k, v), `${sel}:${stateId}:${k}`) }
  const onNode = (fn, key) => sel && update(sel, fn, key)
  // The eye on a layer: hide it in the state being edited (or by default), or show it again.
  const toggleHidden = (id) => update(id, (n) => { const hid = styleIn(n, stateId).hidden === 'true'; return setStyle(n, stateId, 'hidden', !hid ? 'true' : stateId && n.style.hidden === 'true' ? 'false' : '') }, `${id}:${stateId}:hidden`)
  const add = (type, parentId, extra = {}) => {
    // A new text layer starts with the system's own body-text tokens; a new icon is the first icon of the library. Both take the darkest text or icon colour token.
    const n = makeNode(type, type === 'text' ? { text: 'Text', style: textDefaults(system.tokens) } : type === 'icon' ? { icon: extra.icon ?? icons[0]?.name, style: iconDefaults(system.tokens) } : type === 'component' ? { component: extra.component } : {})
    if (type === 'frame') n.style = { layout: 'row', gap: '8px' }
    if (stateId) { n.style = { ...n.style, hidden: 'true' }; n.states = { ...n.states, [stateId]: { ...n.states?.[stateId], hidden: 'false' } } } // made while a state is chosen: it belongs to that state only (hidden otherwise)
    set((s) => (canAdd(s.root, parentId) ? { ...s, root: addChild(s.root, parentId, n) } : s)); setSel(n.id)
  }
  const move = (by) => sel && set((s) => ({ ...s, root: moveNode(s.root, sel, by) }))
  const dup = (id = sel) => { if (!id) return; const r = duplicate(spec.root, id); if (r.id) { set((s) => ({ ...s, root: r.root })); setSel(r.id) } }
  const remove = (id = sel) => { if (!id || id === spec.root.id) return; set((s) => ({ ...s, root: removeNode(s.root, id) })); setSel(spec.root.id) }

  useEffect(() => {
    if (!mine) return
    const key = (e) => {
      if (!root.current?.contains(document.activeElement) && document.activeElement !== document.body) return
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo() }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [mine, undo, redo])

  const problems = [...draft.problems]
  const nameOk = /^[A-Z][A-Za-z0-9]{0,39}$/.test(spec.name)
  const taken = isNew && components.some((c) => c.name === spec.name)
  const reason = !spec.name ? 'Name it first.' : !nameOk ? 'Start the name with a capital letter; letters and numbers only.' : taken ? `${spec.name} already exists.` : ''
  const busy = saving?.busy // a save that changed layers stays busy until the story has redrawn from the new code, so a layer never shows, vanishes and shows again

  // Resolves when the story has redrawn after the files were written (a new layer tree arrived since `since`), or after 25 s.
  const treeAt = useRef(0)
  const [treeIn, setTreeIn] = useState(false) // the preview has drawn the component and sent its layers: until then the fields have nothing real to show or change
  const [tired, setTired] = useState(false) // the layers did not arrive in 10 s: stop covering the fields (the design's own layers still work)
  useEffect(() => { setTreeIn(false); setTired(false); const t = setTimeout(() => setTired(true), 10000); return () => clearTimeout(t) }, [component.id, run.port])
  const settled = async (since) => { for (let i = 0; i < 50 && treeAt.current <= since; i++) await new Promise((ok) => setTimeout(ok, 500)) }
  // Change 36: when what changed is only what the app can write itself (deleted, added, moved layers, text, state styles), it edits the code directly: exact edits, no AI. Returns true when it did.
  // `quiet` is the automatic try a moment after a change: no busy screen, and nothing is asked of Claude.
  // One try at a time: the automatic try and Save never write the same layer twice.
  const engineChain = useRef(Promise.resolve())
  const engineBusy = useRef(0) // tries running or waiting: the preview shows a loading animation over itself when they take a while
  const tellBusy = (d) => { engineBusy.current += d; window.dispatchEvent(new CustomEvent('alchemy-preview-busy', { detail: { source: 'engine', busy: engineBusy.current > 0 } })) }
  function tryEngine(silent) { tellBusy(1); const p = engineChain.current.then(() => tryEngineNow(silent)); engineChain.current = p.catch(() => {}); p.catch(() => {}).then(() => tellBusy(-1)); return p }
  async function tryEngineNow(silent) {
    if (isNew || drafted) return false
    if (silent) { await Promise.race([new Promise((ok) => window.dispatchEvent(new CustomEvent('alchemy-live-flush', { detail: { done: ok } }))), new Promise((ok) => setTimeout(ok, 5000))]); await new Promise((ok) => setTimeout(ok, 50)) }
    const spec = specNow.current, baseline = baselineNow.current, real = realRef.current
    // Change 36: when the only changes are deleted layers and new text on layers the code draws (plus styles, which the preview already wrote), the app edits the elements itself:
    // exact edits, no AI. Anything else goes to Claude as before.
    const addedTop = []; const walkA = (n) => n.children.forEach((c, i) => { if (writtenRef.current.has(c.id)) return; if (!real.has(c.id)) addedTop.push({ node: c, parent: n.id, next: n.children.slice(i + 1).find((x) => real.has(x.id))?.id ?? null }); else walkA(c) }); if (real.has(spec.root.id)) walkA(spec.root)
    // Styles edited in a browser state (Hover, Focus, Pressed) become rules for that state; styles in any other state are not written here.
    const pseudoOf = (name) => (/hover/i.test(name) ? 'hover' : /focus/i.test(name) ? 'focus' : /press|activ/i.test(name) ? 'active' : null)
    const handled = new Map(spec.states.filter((x) => !x.variant && pseudoOf(x.name)).map((x) => [x.id, { kind: pseudoOf(x.name) }]))
    for (const x of spec.states) { if (handled.has(x.id)) continue; const r = rootByState.current[x.id], sf = r ? stateSuffix(rootDefault.current, r) : null; if (sf?.suffix) handled.set(x.id, { kind: 'attr', suffix: sf.suffix }) } // a prop value or a state like Disabled: the class or attribute the preview saw it add
    // Layers moved up or down among the siblings the code draws: the same layers in a new order.
    const reorders = []; { const walkO = (n) => { const b = find(baseline.root, n.id); if (b) { const was = b.children.map((c) => c.id).filter((i) => real.has(i) && !goneRef.current.has(i)), now = n.children.map((c) => c.id).filter((i) => real.has(i) && !goneRef.current.has(i)); if (was.length > 1 && was.join() !== now.join() && [...was].sort().join() === [...now].sort().join()) reorders.push({ id: n.id, order: now }) } n.children.forEach(walkO) }; walkO(spec.root) }
    const stateEdits = []; let stateUnsupported = false
    // Hiding a layer in a prop-value state can also be written as the code's own test of that prop, for when the component's classes cannot carry a rule (a class built in an expression).
    const notOf = (sid, changed, n) => { const m = /^([A-Za-z_$][\w$]*)=([\w-]+)$/.exec(spec.states.find((x) => x.id === sid)?.variant ?? ''); if (!m || Object.keys(changed).join() !== 'hidden' || changed.hidden !== 'true' || n.style?.hidden === 'true') return null; return m[2] === 'true' ? `!${m[1]}` : m[2] === 'false' ? m[1] : `${m[1]} !== '${m[2]}'` }
    const walkS = (n) => {
      if (!real.has(n.id)) return // a layer made here: its states are written with it
      const b = find(baseline.root, n.id)
      for (const [sid, h] of handled) {
        const cur = n.states?.[sid] ?? {}, was = b?.states?.[sid] ?? {}
        const gone = Object.keys(was).filter((k) => (!(k in cur) || cur[k] === '') && was[k] !== '')
        if (gone.length) { // a style taken away in this state comes out of its rule; only styles that are one plain CSS property can
          const one = gone.map((k) => { const ks = Object.keys(cssOf({ [k]: was[k] })).filter((x) => x !== 'boxSizing'); return ks.length === 1 ? ks[0].replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`) : null })
          if (one.every(Boolean) && real.has(n.id) && b) stateEdits.push({ id: n.id, kind: h.kind, suffix: h.suffix, unset: one }); else stateUnsupported = true
        }
        const changed = Object.fromEntries(Object.entries(cur).filter(([k, v]) => v !== '' && was[k] !== v))
        if (Object.keys(changed).length) { if (real.has(n.id) && b) stateEdits.push({ id: n.id, kind: h.kind, suffix: h.suffix, style: changed, alt: notOf(sid, changed, n) }); else stateUnsupported = true }
      }
      n.children.forEach(walkS)
    }
    walkS(spec.root)
    // A layer shown or hidden by a prop value (a state that is `prop=value`): the element is drawn only when the code's own test of that prop holds (E12). Only for layers that are visible by default; other style changes in that state go to Claude.
    const shows = [], showStates = new Set()
    for (const x of spec.states) {
      const m = /^([A-Za-z_$][\w$]*)=([\w-]+)$/.exec(x.variant ?? ''); if (!m || handled.has(x.id)) continue // a state the preview showed as a class or attribute is written as a rule instead
      showStates.add(x.id)
      const eq = m[2] === 'true' ? m[1] : m[2] === 'false' ? `!${m[1]}` : `${m[1]} === '${m[2]}'`, not = m[2] === 'true' ? `!${m[1]}` : m[2] === 'false' ? m[1] : `${m[1]} !== '${m[2]}'`
      const walkV = (n) => {
        const b = find(baseline.root, n.id), cur = n.states?.[x.id] ?? {}, was = b?.states?.[x.id] ?? {}
        const rest = (o) => JSON.stringify(Object.entries(o).filter(([k, v]) => k !== 'hidden' && v !== '').sort())
        if (rest(cur) !== rest(was)) stateUnsupported = true
        else if (cur.hidden !== was.hidden) {
          if (real.has(n.id) && b && cur.hidden === 'true' && n.style?.hidden !== 'true') shows.push({ id: n.id, expr: not })
          else stateUnsupported = true
        }
        n.children.forEach(walkV)
      }
      walkV(spec.root)
    }
    const plain = (r) => { let x = r; for (const i of goneRef.current) x = removeNode(x, i); for (const i of writtenRef.current) x = removeNode(x, i); for (const a of addedTop) x = removeNode(x, a.node.id); const f = (n) => ({ ...n, children: [...n.children].sort((a, b) => (a.id < b.id ? -1 : 1)).map(f), style: undefined, states: n.states ? Object.fromEntries(Object.entries(n.states).filter(([k]) => !handled.has(k) && !showStates.has(k))) : undefined, base: undefined, baseText: undefined, text: undefined }); return JSON.stringify(f(x)) } // the design without the deleted layers, styles or text
    // Style edits the live write could not put in a stylesheet (it is still different from the saved copy): written into an inline style object or as Tailwind classes, when the code is built that way (E5).
    const styleOps = []; { const le = liveEditsOf(spec, baseline, real).edits; for (const [id, css] of Object.entries(le)) if (!id.includes('::') && !goneRef.current.has(id) && Object.keys(css).length) styleOps.push({ id, css, item: !methods[id] && !!scopeOf(id) && !scopeAll.has(id) }) }
    const texts = []; const walkT = (n) => { const b = find(baseline.root, n.id); if (b && typeof n.text === 'string' && n.text !== (b.text ?? '') && !goneRef.current.has(n.id)) texts.push({ id: n.id, text: n.text }); n.children.forEach(walkT) }
    walkT(spec.root)
    window.__engineWhy = { real: real.size, gone: goneRef.current.size, texts: texts.length, added: addedTop.length, states: stateEdits.length, shows: shows.length, styles: styleOps.length, reorders: reorders.length, unsupported: stateUnsupported, same: plain(spec.root) === plain(baseline.root) } // for the real-browser checks: why the app did or did not write by itself
    if (!isNew && !drafted && real.size > 0 && (goneRef.current.size > 0 || texts.length > 0 || addedTop.length > 0 || stateEdits.length > 0 || shows.length > 0 || styleOps.length > 0 || reorders.length > 0) && !stateUnsupported && plain(spec.root) === plain(baseline.root)) {
      const srcOf = (i) => srcRef.current.get(i) ?? (i.endsWith('~t') ? srcRef.current.get(i.slice(0, -2)) : undefined)
      const todo = [...[...goneRef.current].map((i) => ({ id: i, op: 'remove', args: {} })), ...texts.map((t) => ({ id: t.id, op: 'text', args: { text: t.text } })),
        ...reorders.map((r) => ({ id: r.id, op: 'reorder', order: r.order })),
        ...shows.map((x) => ({ id: x.id, op: 'showWhen', args: { expr: x.expr } })),
        ...styleOps.map((x) => ({ id: x.id, op: x.item ? 'override' : 'style', css: x.css, nth: nthRef.current.get(x.id) ?? null, parent: parentRef.current.get(x.id) })),
        ...stateEdits.map((x) => ({ id: x.id, op: 'state', kind: x.kind, suffix: x.suffix, style: x.style, unset: x.unset, alt: x.alt })),
        ...addedTop.map((a) => { const anchor = a.next && !goneRef.current.has(a.next) && !texts.some((t) => t.id === a.next) ? a.next : null; return { id: anchor ?? a.parent, op: 'add', node: a.node, states: Object.fromEntries([...handled].filter(([k]) => JSON.stringify(a.node).includes(`"${k}":`)).map(([k, h]) => [k, h])), where: anchor ? 'before' : 'end', blocked: a.next && !anchor } })]
        .map((t) => { if (t.blocked) return null; const m = /^(.*):(\d+):(\d+)$/.exec(srcOf(t.id) ?? ''); return m ? { ...t, file: m[1], line: Number(m[2]), col: Number(m[3]) } : null })
      if (todo.every(Boolean) && (reorders.length === 0 || todo.every((t) => t.op === 'reorder'))) { // moving layers changes where the others are: it is done on its own
        todo.sort((a, b) => a.file.localeCompare(b.file) || b.line - a.line || b.col - a.col) // later lines first, so earlier marks stay where they are
        const rootMark = (() => { const r = /^(.*):(\d+):(\d+)$/.exec(srcOf(spec.root.id) ?? ''); return r ? { file: r[1], line: Number(r[2]), col: Number(r[3]) } : null })()
        const markOf = (i) => { const r = /^(.*):(\d+):(\d+)$/.exec(srcOf(i) ?? ''); return r ? [Number(r[2]), Number(r[3])] : null }
        const plan = (m) => call('/api/repo', m.op === 'override' ? { action: 'override-plan', id: system.id, target: { file: m.file, line: m.line, col: m.col }, root: rootMark ?? {}, parent: (() => { const p = m.parent && m.parent !== spec.root.id ? markOf(m.parent) : null, f = /^(.*):\d+:\d+$/.exec(srcOf(m.parent) ?? ''); return p && f ? { file: f[1], line: p[0], col: p[1] } : null })(), nth: m.nth, css: m.css } : m.op === 'style' ? { action: 'style-element-plan', id: system.id, file: m.file, line: m.line, col: m.col, css: m.css } : m.op === 'tailwind' ? { action: 'style-element-plan', id: system.id, file: m.file, line: m.line, col: m.col, css: m.css, state: m.state, unset: m.unset } : m.op === 'reorder' ? { action: 'jsx-plan', id: system.id, file: m.file, line: m.line, col: m.col, op: 'reorder', args: { marks: m.order.map(markOf) } } : m.op === 'state' ? { action: 'state-style-plan', id: system.id, state: m.kind, suffix: m.suffix, style: m.style, unset: m.unset, target: { file: m.file, line: m.line, col: m.col }, root: rootMark ?? {} } : m.op === 'add' ? { action: 'layer-add-plan', id: system.id, file: m.file, line: m.line, col: m.col, node: m.node, where: m.where, states: m.states, root: rootMark } : { action: 'jsx-plan', id: system.id, file: m.file, line: m.line, col: m.col, op: m.op, args: m.args }).catch(() => ({ error: 'x' }))
        const kebabOf = (o) => Object.fromEntries(Object.entries(cssOf(o)).filter(([k]) => k !== 'boxSizing').map(([k, v]) => [k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`), v]))
        const planOrAlt = async (m) => { const p = await plan(m)
          // A state on the component's own element, in a component styled with Tailwind: a hover: / focus: / active: class (E5).
          if (p.error && m.op === 'state' && ['hover', 'focus', 'active'].includes(m.kind) && m.line === rootMark?.line && m.col === rootMark?.col && m.file === rootMark?.file) { const t = await plan({ ...m, op: 'tailwind', state: m.kind, css: m.style ? kebabOf(m.style) : {}, unset: m.unset ?? [] }); if (!t.error) return t }
          return p.error && m.alt ? plan({ id: m.id, op: 'showWhen', args: { expr: m.alt }, file: m.file, line: m.line, col: m.col }) : p }
        const checked = await Promise.all(todo.map(planOrAlt)) // every edit is checked before any is made: if the engine cannot do one, nothing is written and Claude takes the whole save
        let ok = checked.every((p) => !p.error)
        const since = Date.now()
        if (ok) for (const m of todo) { const p = await planOrAlt(m); if (p.error) { ok = false; break } await call('/api/repo', { action: 'code-apply', id: system.id, edits: p.edits ?? [p.edit] }) } // planned afresh each time: the file has changed since the last one
        if (ok) {
          stash.delete(component.id)
          // The layers just written are in the code now and come back from the preview as the code's own layers: the design's temporary copies are ignored from here on.
          addedTop.forEach((a) => writtenRef.current.add(a.node.id))
          setBaseline(dropWritten(spec)); if (addedTop.length) { quiet((x) => dropWritten(x)); if (sel && addedTop.some((a) => find(a.node, sel))) setSel(null) }
          if (!silent) { setSaving({ busy: true, step: 'Waiting for the preview to update', steps: ['Changed the code'] }); await settled(since); setSaving(null) } else if (todo.some((t) => ['add', 'remove', 'reorder', 'showWhen', 'text'].includes(t.op))) await settled(since) /* the next try waits for the layers the code now draws, or it would write the same layer twice */; return true }
      }
    }
    return false
  }
  async function save() {
    setSaving({ busy: true })
    try {
      await call('/api/repo', { action: 'component-save-status', id: system.id, clear: true })
      // Edits to layers the code already draws are written to the files first (the preview holds them until now); what is left goes to Claude.
      if (!drafted) { await Promise.race([new Promise((ok) => window.dispatchEvent(new CustomEvent('alchemy-live-flush', { detail: { done: ok } }))), new Promise((ok) => setTimeout(ok, 120000))]); await new Promise((ok) => setTimeout(ok, 50)) }
      const spec = specNow.current, baseline = baselineNow.current
      // The design as the code draws it now: layers made here and not saved yet are not in it, so they count as additions.
      const real = realRef.current
      const before = isNew ? null : asDrawn(baseline, real)
      const structural = !isNew && real.size > 0 && ([...ids(spec.root)].some((i) => !real.has(i)) || goneRef.current.size > 0)
      let addAt = 0
      if (await tryEngine(false)) return
      const r = await call('/api/repo', { action: 'component-save', id: system.id, spec, before, edit: !isNew, a11y: checksRef.current ?? [] })
      if (r.state === 'failed') throw new Error(r.error)
      for (;;) {
        await new Promise((ok) => setTimeout(ok, 700))
        const s = await call('/api/repo', { action: 'component-save-status', id: system.id })
        if (!addAt && /Adding the files/.test(s.step ?? '')) addAt = Date.now() - 800
        if (s.state === 'writing' && s.step) setSaving({ busy: true, step: s.step, steps: s.steps ?? [s.step] })
        if (s.state === 'done') {
          if (structural && !(s.files ?? []).length) throw new Error('Nothing was written to the code for the new layers. Try again.')
          stash.delete(component.id)
          // Storybook builds its list of story files when it starts, so a new story file fails to load ("importers[path] is not a function") until it restarts.
          if (isNew) await call('/api/repo', { action: 'run-restart', id: system.id }).catch(() => {})
          if (isNew) { gone.current = true; await call('/api/repo', { action: 'component-draft-discard', id: system.id }); onSaved(spec.name) } else { setBaseline(spec); if (structural) { setSaving({ busy: true, step: 'Waiting for the preview to update', steps: [...(s.steps ?? []), 'Waiting for the preview to update'] }); await settled(addAt || Date.now() - 3000) } setSaving(null) }
          return
        }
        if (s.state === 'failed') throw new Error(s.error)
        if (s.state === 'idle') throw new Error('The save stopped. Try again.')
      }
    } catch (e) { setSaving({ error: e.message === 'Failed to fetch' ? 'The local server isn’t responding. Run npm start again.' : e.message }) }
  }
  // The automatic try: a moment after the last change, what the app can write itself is written (E: instant edits). Anything else waits for Save.
  const autoBusy = useRef(false), autoTried = useRef(''), [autoTick, setAutoTick] = useState(0)
  useEffect(() => {
    if (isNew || drafted || !editing || !dirty || saving) return
    const sig = JSON.stringify(spec); if (autoTried.current === sig) return
    const t = setTimeout(async () => { if (autoBusy.current) return; autoBusy.current = true; autoTried.current = sig; try { await tryEngine(true) } catch { /* Save will show what went wrong */ } finally { autoBusy.current = false; setAutoTick((n) => n + 1) } }, 1200)
    return () => clearTimeout(t)
  }, [spec, dirty, editing, saving, drafted, isNew, autoTick])
  // A new component goes away; an existing one goes back to how it was last saved.
  async function discard() {
    setConfirm(false)
    if (isNew) { gone.current = true; stash.delete(component.id); await call('/api/repo', { action: 'component-draft-discard', id: system.id }).catch(() => {}); onGone() } else { reset(baseline); setStateId(null); setSel(baseline.root.id) }
  }

  const frameSrc = run.state === 'running' && run.port && draft.url ? `http://127.0.0.1:${run.port}${draft.url}` : ''

  // The app header's Undo and Redo, and the pane's overflow menu (Delete), drive this view through events.
  const live = useRef({})
  live.current = { undo, redo, ask: () => (dirty || !isNew ? setConfirm(true) : discard()) }
  useEffect(() => { window.dispatchEvent(new CustomEvent('alchemy-builder-state', { detail: !mine ? null : { canUndo: canUndo && !busy, canRedo: canRedo && !busy, busy: !!busy } })) }, [mine, canUndo, canRedo, busy])
  useEffect(() => () => { window.dispatchEvent(new CustomEvent('alchemy-builder-state', { detail: null })) }, [])
  // Chat sees the open design and can replace it (one undo step) without a save. The name stays; a different selected layer that is gone falls back to the root.
  useEffect(() => {
    if (hidden) return
    const me = window.__alchemyBuilder = {
      spec, name: spec.name, a11y: checks ?? undefined,
      apply: (next) => { const n = normalise({ ...next, name: spec.name, code: typeof next.code === 'string' ? next.code : spec.code }).spec; set(() => ({ ...n, name: spec.name }))
        // Stay on the state and layer being edited when they are still there.
        if (stateId && !n.states.some((x) => x.id === stateId)) setStateId(null)
        if (sel && !find(n.root, sel)) setSel(n.root.id)
      },
    }
    return () => { if (window.__alchemyBuilder === me) delete window.__alchemyBuilder }
  }, [hidden, spec, stateId, sel, checks])
  useEffect(() => {
    const on = { undo: () => live.current.undo(), redo: () => live.current.redo(), ...(isNew ? { discard: () => live.current.ask() } : {}) }
    const hs = Object.entries(on).map(([k, f]) => { const h = () => f(); window.addEventListener(`alchemy-builder-${k}`, h); return [k, h] })
    return () => hs.forEach(([k, h]) => window.removeEventListener(`alchemy-builder-${k}`, h))
  }, [isNew])

  // The draft page reports its own height, so the preview grows and shrinks with the component (at most half the pane).
  const [fit, setFit] = useState(null), frameEl = useRef(null), selRef = useRef(null)
  selRef.current = sel
  // A saved component: the real story and the layers point at each other (hover and click either way; Change 33).
  useEffect(() => { window.dispatchEvent(new CustomEvent('alchemy-layer-mark', { detail: { select: sel } })) }, [sel])
  useEffect(() => {
    if (drafted) return
    const on = (e) => { if (e.detail.kind === 'click' && find(spec.root, e.detail.id)) setSel(e.detail.id); if (e.detail.kind === 'hover') window.dispatchEvent(new CustomEvent('alchemy-layer-mark', { detail: { hover: e.detail.id && find(spec.root, e.detail.id) ? e.detail.id : null } })) }
    window.addEventListener('alchemy-layer', on)
    return () => window.removeEventListener('alchemy-layer', on)
  })
  // A saved component's layers are the elements its real story draws (the code's own marks and the draft page's ids), so every layer finds its part.
  useEffect(() => {
    if (drafted) return
    const on = (e) => {
      treeAt.current = Date.now(); setTreeIn(true)
      { const m = new Map(), walkSrc = (d) => { if (d.src) m.set(d.id, d.src); (d.children ?? []).forEach(walkSrc) }; walkSrc(e.detail); srcRef.current = m
        { const marks = []; for (const [i, v] of m) { const r = /^(.*):(\d+):(\d+)$/.exec(v); if (r && !i.endsWith('~t')) marks.push({ id: i, file: r[1], line: Number(r[2]), col: Number(r[3]) }) }
          call('/api/repo', { action: 'style-methods', id: system.id, marks }).then((r) => { const x = r.methods ?? {}; setMethods((o) => (JSON.stringify(o) === JSON.stringify(x) ? o : x)) }).catch(() => {}) }
        { const bySrc = new Map(), nth = new Map(), walkR = (d, par) => { if (d.src) bySrc.set(d.src, [...(bySrc.get(d.src) ?? []), d.id]); if (d.nth) nth.set(d.id, d.nth); if (par) parentRef.current.set(d.id, par); (d.children ?? []).forEach((c) => walkR(c, d.id)) }; parentRef.current = new Map(); walkR(e.detail); nthRef.current = nth
          const rep = {}; for (const ids of bySrc.values()) if (ids.length > 1) ids.forEach((i, at) => { rep[i] = { n: ids.length, at: at + 1 } }); setRepeats((o) => (JSON.stringify(o) === JSON.stringify(rep) ? o : rep)) }
        // A layer whose code is in another component's file is that component: editing it changes every place it is used.
        const fileOf = (v) => (/^(.*):\d+:\d+$/.exec(v ?? '') ?? [])[1], own = fileOf(e.detail.src), found = {}
        if (own) for (const [i, v] of m) { const f = fileOf(v); if (f && f !== own && !(i.endsWith('~t'))) { const c = components.find((x) => (x.files ?? []).includes(f)); if (c) found[i] = { file: f, name: c.name } } }
        const files = [...new Set(Object.values(found).map((o) => o.file))]
        Promise.all(files.filter((f) => !usesRef.current[f]).map(async (f) => { try { const r = await call('/api/repo', { action: 'component-uses', id: system.id, file: f }); if (!r.error) usesRef.current[f] = r } catch { /* the label shows without a count */ } })).then(() => setOrigins(Object.fromEntries(Object.entries(found).map(([i, o]) => [i, { name: o.name, uses: usesRef.current[o.file]?.places }]))))
      }
      const cur = dropWritten(specNow.current), ids = new Set(); const seenIds = (d) => { ids.add(d.id); (d.children ?? []).forEach(seenIds) }; seenIds(e.detail)
      const next = mergeDerived(cur, e.detail, { known: knownRef.current, gone: goneRef.current })
      realRef.current = ids; ids.forEach((i) => knownRef.current.add(i))
      if (!next) return
      const clean = JSON.stringify(normalise(cur).spec) === JSON.stringify(normalise(baselineNow.current).spec)
      quiet(() => next)
      if (clean) setBaseline(next)
      else { const nb = mergeDerived(dropWritten(baselineNow.current), e.detail, { known: knownRef.current, gone: new Set(), keepText: true }); if (nb) setBaseline(nb) } // unsaved edits (a draft kept in this browser): the saved copy still takes the real layers' ids, else no edit finds its layer
    }
    window.addEventListener('alchemy-layer-tree', on)
    window.dispatchEvent(new CustomEvent('alchemy-want-tree')) // the preview may have reported its layers before this mounted
    return () => window.removeEventListener('alchemy-layer-tree', on)
  }, [drafted])
  // A style edit that went into the files as it was made is part of the saved design: Save does not send it to Claude again.
  useEffect(() => {
    if (drafted) return
    const on = (e) => { const { id, key, value } = e.detail; setBaseline((b) => ({ ...b, root: mapNode(b.root, id, (n) => ({ ...n, style: { ...n.style, [key]: value } })) })) }
    window.addEventListener('alchemy-live-saved', on)
    return () => window.removeEventListener('alchemy-live-saved', on)
  }, [drafted])
  // A saved component's fields show what the real element has (the lines as written, else the browser's values), not the design's older copy.
  useEffect(() => {
    if (drafted) return
    const on = (e) => {
      const { id, declared, computed } = e.detail
      const fill = realStyle(declared, computed)
      if (!id || !Object.keys(fill).length) return
      setBaseline((b) => (find(b.root, id) ? { ...b, root: mapNode(b.root, id, (x) => ({ ...x, style: { ...fill }, base: fill })) } : b)) // reading the real values is not a change: the saved copy takes them too
      const was = find(baselineNow.current.root, id) // what the design held for this layer when last saved: a value changed since is the user's unsaved edit and stays
      quiet((s) => { const n = find(s.root, id); if (!n) return s; const style = takeReal(n.style, fill, was?.style); if (JSON.stringify(style) === JSON.stringify(n.style) && JSON.stringify(n.base) === JSON.stringify(fill)) return s; return { ...s, root: mapNode(s.root, id, (x) => ({ ...x, style, base: fill })) } })
    }
    window.addEventListener('alchemy-located', on)
    return () => window.removeEventListener('alchemy-located', on)
  }, [drafted])
  // The edits to layers the code already draws (default state), against the saved copy: the preview draws them while this tab is open and writes them to the files at Save (Change 34).
  const editsSent = useRef('')
  useEffect(() => {
    if (drafted) return
    const real = realRef.current; if (!real.size) return
    const detail = { ...liveEditsOf(spec, baseline, real), hold: [...new Set([...Object.keys(repeats), ...Object.keys(origins), ...Object.keys(methods)])].filter((i) => methods[i] || (scopeOf(i) && !scopeAll.has(i))) }, sig = JSON.stringify(detail) // a copy of repeated code is not written to the shared rule: Save writes it as an override
    if (sig === editsSent.current) return
    editsSent.current = sig
    window.dispatchEvent(new CustomEvent('alchemy-live-edits', { detail }))
  }, [spec, baseline, drafted, repeats, origins, scopeAll, methods])
  // Layers added or deleted here are drawn in the real story at once, as temporary elements (the code is rewritten at Save). A saved design counts as real.
  useEffect(() => {
    if (drafted) return
    const ids = []; const collect = (n) => { ids.push(n.id); n.children.forEach(collect) }; collect(spec.root)
    if (JSON.stringify(normalise(spec).spec) === JSON.stringify(normalise(baseline).spec)) ids.forEach((i) => knownRef.current.add(i))
    const real = realRef.current
    goneRef.current = real.size && ids.some((i) => real.has(i)) ? new Set([...real].filter((i) => !ids.includes(i))) : new Set()
    const urls = iconUrls(spec, icons), added = []
    const clean = JSON.stringify(normalise(spec).spec) === JSON.stringify(normalise(baseline).spec)
    const visit = (n, parent, before) => {
      if (parent && real.size && !real.has(n.id) && (!clean || busy)) added.push({ id: n.id, parent, before, type: n.type, name: n.name, component: n.type === 'component' ? n.component : undefined, args: n.type === 'component' ? n.props : undefined, text: n.text, src: n.type === 'icon' ? urls[n.icon] : undefined, css: Object.entries(cssOf(styleIn(n, null))).map(([k, v]) => `${k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}:${v}`).join(';') })
      n.children.forEach((c, i) => visit(c, n.id, n.children[i + 1]?.id ?? null))
    }
    visit(spec.root, null, null)
    const detail = { added, removed: clean && !busy ? [] : [...goneRef.current] }, sig = JSON.stringify(detail)
    if (sig === structSent.current) return
    structSent.current = sig
    window.dispatchEvent(new CustomEvent('alchemy-live-structure', { detail }))
  }, [spec, baseline, icons, drafted, busy])
  // The selected layer is outlined in the preview.
  useEffect(() => { frameEl.current?.contentWindow?.postMessage({ alchemyDraft: 'select', id: sel }, '*') }, [sel, frameSrc, draft])
  useEffect(() => {
    const on = (e) => {
      if (!e.source || e.source !== frameEl.current?.contentWindow) return
      if (e.data?.alchemyDraft === 'size' && Number.isFinite(e.data.h)) setFit(Math.max(64, Math.min(Math.round(e.data.h), 2000)))
      else if (e.data?.alchemyDraft === 'tree') { // the elements the design's code draws become its layers (the user's own changes are kept)
        const cur = specNow.current; if (!cur.code) return
        const next = mergeDerived(cur, e.data.tree); if (!next) return
        quiet(() => next); if (!isNew && JSON.stringify(normalise(cur).spec) === JSON.stringify(normalise(baselineNow.current).spec)) setBaseline(next)
      }
      else if (e.data?.alchemyDraft === 'a11y') setChecks(cleanA11y(e.data.violations))
      else if (e.data?.alchemyDraft === 'ready') frameEl.current.contentWindow.postMessage({ alchemyDraft: 'select', id: selRef.current }, '*') // the page (re)loaded: show the selection again
    }
    window.addEventListener('message', on); return () => window.removeEventListener('message', on)
  }, [])
  const top = (
    <div className="builder-preview" aria-label="Preview" style={fit ? { height: `min(${fit}px, 50cqh)` } : undefined}>
      {frameSrc ? <iframe ref={frameEl} title="Draft preview" className="builder-frame" src={frameSrc} sandbox="allow-scripts allow-same-origin" />
        : <div className="builder-empty">{run.state === 'installing' || run.state === 'starting' ? <p className="working" role="status"><LoaderCircle size={15} className="spin" /> Starting preview…</p>
          : ['off', 'stopped', 'failed'].includes(run.state) ? <><p className="hint">The preview needs to be started.</p><button type="button" className="button" onClick={onSetup}>Set up preview</button></>
            : <p className="working" role="status"><LoaderCircle size={15} className="spin" /> Drawing…</p>}</div>}
      {problems.length > 0 && <ul className="builder-problems" role="alert">{problems.slice(0, 4).map((p, i) => <li key={i}>{p}</li>)}</ul>}
    </div>
  )
  const waitingTree = !drafted && run.state === 'running' && !treeIn && !tired
  const bodyNode = (
    <div className="build" ref={root} role="region" aria-label="Build">
      {(saving?.error || (reason && spec.name)) && <p className="notice" role="alert">{saving?.error || reason}</p>}
      <div className="build-cols" aria-busy={waitingTree || undefined}>
        {waitingTree && <div className="build-loading" role="status"><LoaderCircle size={15} className="spin" /> Drawing the component…</div>}
        <div className="build-left" onMouseOver={(e) => { const id = e.target.closest?.('[data-layer]')?.dataset.layer ?? null; window.dispatchEvent(new CustomEvent('alchemy-layer-mark', { detail: { hover: id } })) }} onMouseLeave={() => window.dispatchEvent(new CustomEvent('alchemy-layer-mark', { detail: { hover: null } }))} onClick={(e) => { if (!e.target.closest('.cb-lrow, button, input, textarea, .menu, [role=toolbar]')) setSel(null) }} onKeyDown={(e) => { if (e.key === 'Escape' && !e.target.closest('input, textarea, .menu')) setSel(null) }}>
          <div className="cb-staterow"><span className="cb-label">State</span><StateMenu spec={spec} stateId={stateId} onSelect={setStateId} onChange={set} storyControls={storyControls} /></div>
          {(system.themes ?? []).length > 1 && <div className="cb-staterow"><span className="cb-label">Theme</span><ThemeMenu themes={system.themes} /></div>}
          <LayerTools spec={spec} sel={sel} components={components} icons={icons} onAdd={add} onMove={move} onDuplicate={() => dup()} onRemove={() => remove()} />
          <Layers origins={origins} root={spec.root} sel={sel} stateId={stateId} onToggle={toggleHidden} onSelect={setSel} onDeselect={() => setSel(null)} onRename={(id, name) => set((s) => ({ ...s, root: mapNode(s.root, id, (n) => ({ ...n, name })) }))} onDuplicate={dup} onRemove={remove} onDrop={(id, to, where) => set((s) => ({ ...s, root: placeNode(s.root, id, to, where) }))} />
        </div>
        <div className="build-right">
          {sel && scopeOf(sel) && <div className="cb-scope" role="group" aria-label="Edits apply to">
            <span className="cb-label">Edits apply to</span>
            <span className="cb-seg">{[['This one', false], [`All ${scopeOf(sel).n}`, true]].map(([label, all]) => <button key={label} type="button" aria-pressed={scopeAll.has(sel) === all} className="cb-seg-btn" onClick={() => setScopeAll((o) => { const n = new Set(o); if (all) n.add(sel); else n.delete(sel); return n })}>{label}</button>)}</span>
            <span className="cb-hint">{scopeOf(sel).nested ? (scopeAll.has(sel) ? `Changes ${scopeOf(sel).nested} everywhere: ${scopeOf(sel).n} places.` : `Only here. Written as a rule in this component; ${scopeOf(sel).nested} stays as it is.`) : scopeAll.has(sel) ? `Changes the code every ${scopeOf(sel).n} copies share.` : `Item ${scopeOf(sel).at} of ${scopeOf(sel).n}. Written as a rule for this position only.`}</span>
          </div>}
          <Properties spec={spec} node={nodeNow} stateId={stateId} system={system} byId={byId} onNew={(apply) => setNewTok(() => apply)} components={components} icons={icons} onStyle={onStyle} onNode={onNode} onStateId={setStateId} onSpec={set} nameOk={nameOk} nameLocked={!isNew} />
        </div>
      </div>
      {newTok && <NewTokenHost system={system} onEdit={onEdit} onApply={newTok} onClose={() => setNewTok(null)} />}
      {confirm && <ConfirmDiscard isNew={isNew} onCancel={() => setConfirm(false)} onDiscard={discard} />}
      {busy && <div className="builder-saving" role="status" aria-live="polite"><div className="saving-box"><p><LoaderCircle size={18} className="spin" /> {saving.steps?.length && !(saving.steps.length === 1 && saving.steps[0] === 'Keeping the design') ? `Claude is writing ${spec.name}. This can take a minute.` : `Saving ${spec.name}…`}</p>{saving.steps?.length > 0 && <p className="saving-step" aria-label="Step" key={saving.step ?? saving.steps.at(-1)}>{saving.step ?? saving.steps.at(-1)}<span className="dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span></p>}</div></div>}
    </div>
  )
  const code = (
    <div className="cb-code">
      <p className="hint">Write the component here instead of designing it. Import the system’s files by paths starting <code>../../</code>. End with <code>export default</code> of the component to draw. When this has code, the layers are ignored.</p>
      <textarea className="cb-input cb-code-text" spellCheck={false} aria-label="Component code" value={spec.code} placeholder={'import React from \'react\'\nexport default function App() {\n  return <div />\n}'} onChange={(e) => set((s) => ({ ...s, code: e.target.value.slice(0, 20000) }), 'code')} />
    </div>
  )
  const footer = (
    <div className="build-foot">
      <button type="button" className="button" disabled={busy || (!isNew && !dirty)} title={!isNew && !dirty ? 'No changes' : undefined} onClick={() => live.current.ask()}>Discard</button>
      <button type="button" className="button primary" disabled={busy || !!reason || (!isNew && !dirty)} title={reason || (!isNew && !dirty ? 'No changes' : undefined)} onClick={save}>Save</button>
    </div>
  )
  return children({ available: true, busy, a11y: checks, a11yAvailable: draft.a11y, states: (baseline?.states ?? []).map((x) => x.name), isNew, drafted, setActive, setEditing, top, body: bodyNode, code, footer })
}

function ConfirmDiscard({ isNew, onCancel, onDiscard }) {
  const ref = useRef(null)
  const cancel = useRef(null)
  useEffect(() => { ref.current?.showModal(); cancel.current?.focus() }, [])
  return (
    <dialog ref={ref} className="modal" aria-labelledby="discard-title" onClose={onCancel}>
      <div className="modal-head"><h2 id="discard-title">{isNew ? 'Discard this component?' : 'Discard your changes?'}</h2></div>
      <div className="modal-main"><p>{isNew ? 'Your layers, states and notes are lost. This can’t be undone.' : 'The design goes back to how it was last saved.'}</p></div>
      <div className="modal-foot"><button type="button" className="button" ref={cancel} onClick={onCancel}>Keep editing</button><button type="button" className="button danger" onClick={onDiscard}>Discard</button></div>
    </dialog>
  )
}

// The New token window, opened from a value field's link menu. The new token is linked into the field when it is made.
function NewTokenHost({ system, onEdit, onApply, onClose }) {
  return <NewToken prefix="" css={true} groups={[]} words={groupWords(system.tokens)} onClose={onClose}
    onCreate={async ({ name, type, value, group }) => { const message = await onEdit({ tokenId: name, field: 'add', type, text: value, hand: true, group, quiet: true }); if (message) return message; onApply(referenceTo(name, true)) }} />
}

/** The pictures (data addresses) of the icons a design's icon layers use, for drawing a changed icon over the one its code draws. */
function iconUrls(spec, icons) {
  const used = new Set(); const visit = (n) => { if (n.type === 'icon' && n.icon) used.add(n.icon); n.children.forEach(visit) }; visit(spec.root)
  return Object.fromEntries(icons.filter((i) => used.has(i.name) && i.svg).map((i) => [i.name, `data:image/svg+xml;utf8,${encodeURIComponent(i.svg)}`]))
}

/** Which theme the preview is drawn in (the story's own until one is chosen). The page sets the themes' attribute; the fields then show tokens as they look there. */
function ThemeMenu({ themes }) {
  const [, tick] = useState(0), [pick, setPick] = useState('')
  useEffect(() => { const on = () => tick((n) => n + 1); window.addEventListener('alchemy-vars', on); return () => window.removeEventListener('alchemy-vars', on) }, [])
  const now = pick || (themes.includes(window.__alchemyTheme) ? window.__alchemyTheme : themes[0])
  return <Select value={now} aria-label="Theme of the preview" title="Draw the preview in this theme" onChange={(e) => { setPick(e.target.value); window.dispatchEvent(new CustomEvent('alchemy-set-theme', { detail: { theme: e.target.value } })) }}>{themes.map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}</Select>
}
