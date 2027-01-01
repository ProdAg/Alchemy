'use client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Header from './Header'
import PushModal from './PushModal'
import CreateForm from './CreateForm'
import CommitModal from './CommitModal'
import DeleteModal from './DeleteModal'
import ImportPage from './import/ImportPage'
import { importApi } from './import/api'
import Toast from './Toast'
import PushSnackbar from './PushSnackbar'
import DocsSnackbar from './DocsSnackbar'
import RenameModal from './RenameModal'
import PreviewDrawer from './PreviewDrawer'
import BackChip from './BackChip'
import RelinkModal from './RelinkModal'
import { referenceTo, waitingFor } from '../lib/view.mjs'
import Sidebar from './Sidebar'
import Chat from './Chat'
import Panel from './Panel'
import usePreloadPreview from './usePreloadPreview'
import SettingsModal from './SettingsModal'
import SignInModal from './SignInModal'
import ConnectAiModal from './ConnectAiModal'
import PrereqNotice from './PrereqNotice'
import { needsOf, askSignIn } from '../lib/needs'
import { apply, historyOf, readSaved, save } from '../lib/chats.mjs'

const CLEAN = { query: '', filter: 'all', theme: '', selected: null, group: null, section: null, component: null }
// The chat starts at this width on every load (Adam's chosen width, 2026-11-28); the side panel takes the rest.
const CHAT_WIDTH = 410
const MENU_WIDTH = 200 // matches .sidebar in globals.css

export default function App({ systems: loaded }) {
  const [systems, setSystems] = useState(loaded)
  const [failed, setFailed] = useState(null) // the last refused edit
  const [view, setView] = useState({ systemId: systems[0]?.id, tab: 'tokens', ...CLEAN })
  const [menuOpen, setMenu] = useState(false) // only matters in a narrow window, where the menu is hidden until the burger opens it
  const [chatOpen, setChat] = useState(true) // the left panel
  const [panelOpen, setPanel] = useState(true) // the right panel
  // Hiding one panel while the other is hidden shows the other: the screen is never blank.
  const toggle = (side) => {
    const [mine, other] = side === 'left' ? [chatOpen, panelOpen] : [panelOpen, chatOpen]
    const [setMine, setOther] = side === 'left' ? [setChat, setPanel] : [setPanel, setChat]
    if (!mine) return setMine(true)
    setMine(false)
    if (!other) setOther(true)
  }
  const [chatWidth, setChatWidth] = useState(CHAT_WIDTH)
  const [chatHeight, setChatHeight] = useState(null) // stacked layout: null means both panels the same height
  const [dragging, setDragging] = useState(false) // no animation while a divider is being dragged
  const [settings, setSettings] = useState(false)
  const [pushing, setPushing] = useState(false)
  const [committing, setCommitting] = useState(false)
  const [creating, setCreating] = useState(false) // the create-from-scratch page is showing
  const [deleting, setDeleting] = useState(null) // the id of the system being deleted
  const [imports, setImports] = useState([]) // imports not yet turned into systems
  const [importing, setImporting] = useState(null) // { id } of the import page on screen; id null is the new-import form
  const [importForm, setImportForm] = useState({ name: '', links: [''] }) // kept here so leaving the page doesn't lose it
  const [toast, setToast] = useState(null)
  const [push, setPush] = useState(null)
  const [renaming, setRenaming] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const [relink, setRelink] = useState(null) // { systemId, targets }: names that broken links are asking for
  // The modal asks again if this changes, so it must stay the same function while it is open.
  const pushed = useRef(null)
  const [back, setBack] = useState(null) // where a followed link came from: { view, scroll }
  const viewRef = useRef(null)
  const onPushed = useCallback((summary) => pushed.current(summary), [])
  const [model, setModel] = useState('sonnet')
  const [chats, setChats] = useState([])
  const [chatId, setChatId] = useState(null)
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)
  const abort = useRef(null)

  useEffect(() => {
    const s = readSaved(window.localStorage)
    setChats(s.chats)
    setModel(s.model)
    setReady(true)
  }, [])
  useEffect(() => { if (ready && !busy) save(window.localStorage, { chats, model }) }, [ready, busy, chats, model])

  const system = systems.find((s) => s.id === view.systemId)
  // A preview the user already approved starts in the background when its system opens, so it is ready before the Components view or the preview pane is.
  const warmed = useRef(new Set())
  useEffect(() => {
    if (!system?.repo || warmed.current.has(system.id)) return
    warmed.current.add(system.id)
    fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'run-auto', id: system.id }) }).catch(() => {})
  }, [system?.id, system?.repo])
  const warmFrame = usePreloadPreview(system, previewing) // gets the Preview's Local tab ready in the background

  // A working copy can change outside the app: look at its files every few seconds while this page is showing.
  const copyId = system?.repo ? system.id : null
  // A build started by the import runs on without the Components page open: say so when it ends.
  useEffect(() => {
    if (!copyId) return
    const name = system.name; let seen = false, rebuilt = false, stop = false
    const check = async () => {
      try {
        const r = await (await fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'run-status', id: copyId }) })).json()
        if (r.step === 'Building packages') seen = true
        else if (seen && !['installing', 'starting'].includes(r.state)) { seen = false; if (r.state === 'running') setToast({ built: true, name }) }
        // A package rebuilt after an edit (the preview updates itself): say when it is done.
        if (r.rebuilding) rebuilt = true
        else if (rebuilt) { rebuilt = false; if (!r.rebuildError) setToast({ built: true, rebuilt: true, name }) }
      } catch {}
    }
    check()
    const t = setInterval(() => { if (!stop && !document.hidden) check() }, 3000)
    return () => clearInterval(t)
  }, [copyId])
  useEffect(() => {
    if (!copyId) return
    let stop = false
    const look = async () => {
      if (document.hidden) return
      try {
        const res = await fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'sync', id: copyId }) })
        const body = await res.json()
        if (!stop && res.ok && body.changed) setSystems((all) => all.map((s) => (s.id === copyId ? { ...body.system, id: copyId, report: s.report } : s)))
      } catch {}
    }
    const t = setInterval(look, 3000)
    return () => { stop = true; clearInterval(t) }
  }, [copyId])

  // The imports run in the background; the menu asks how they are getting on, wherever you are in the app.
  const refreshImports = useCallback(() => importApi().then((r) => setImports(r.jobs)).catch(() => {}), [])
  useEffect(() => { refreshImports() }, [refreshImports])
  const someRunning = imports.some((j) => j.status === 'running')
  useEffect(() => { const t = setInterval(refreshImports, someRunning ? 2000 : 15000); return () => clearInterval(t) }, [someRunning, refreshImports])
  const openImport = (id) => { setImporting({ id }); setMenu(false) }
  const byId = useMemo(() => new Map((system?.tokens ?? []).map((t) => [t.id, t])), [system])
  const chat = chats.find((c) => c.id === chatId) ?? null
  viewRef.current = view
  useEffect(() => setBack(null), [view.systemId])
  const onView = useCallback((patch) => setView((v) => ({ ...v, ...patch })), [])

  const openToken = useCallback((id) => {
    const from = { view: viewRef.current, scroll: document.getElementById('panel-body')?.scrollTop ?? 0 }
    setImporting(null)
    setPanel(true)
    // A search or filter could hide the row, so clear them when jumping to a token.
    setView((v) => ({ ...v, tab: 'tokens', query: '', filter: 'all', selected: id, group: null, section: null }))
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const row = [...document.querySelectorAll(`.token[data-id="${CSS.escape(id)}"]`)].find((el) => !el.closest('[hidden]'))
      if (!row) return
      // Open any collapsed groups around it, then bring it into view in both directions.
      for (let g = row.closest('details'); g; g = g.parentElement.closest('details')) g.open = true
      row.querySelector('.value').scrollIntoView({ block: 'center', inline: 'nearest' })
      // Offer a way back when the link changed the tab or moved the list.
      if (from.view.tab !== 'tokens' || Math.abs((document.getElementById('panel-body')?.scrollTop ?? 0) - from.scroll) > 40) setBack(from)
    }))
  }, [])
  const goBack = () => {
    if (!back) return
    const { tab, query, filter, theme, selected, group, section, systemId } = back.view
    setView((v) => ({ ...v, tab, query, filter, theme, selected, group, section, systemId }))
    requestAnimationFrame(() => requestAnimationFrame(() => { const body = document.getElementById('panel-body'); if (body) body.scrollTop = back.scroll }))
    setBack(null)
  }

  const showSystem = (id) => { setImporting(null); setCreating(false); if (id !== view.systemId) setView((v) => ({ ...v, ...CLEAN, systemId: id })); setPanel(true) }
  const selectSystem = (id) => { if (id !== view.systemId && !busy) setChatId(null); showSystem(id) }
  const selectChat = (id) => { setChatId(id); const c = chats.find((x) => x.id === id); if (c && systems.some((s) => s.id === c.systemId)) showSystem(c.systemId) }

  /** Undo, redo, or restore to a log entry. Returns a message if it was refused. */
  async function travel(action, index) {
    try {
      const res = await fetch('/api/history', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ systemId: system.id, action, ...(index !== undefined ? { index } : {}) }) })
      const body = await res.json().catch(() => ({ error: 'The server sent an unreadable reply.' }))
      if (!res.ok) return body.error
      setSystems((all) => all.map((s) => (s.id === system.id ? { ...body.system, id: system.id, report: s.report } : s)))
      setFailed(null)
    } catch (e) { return e.message === 'Failed to fetch' ? 'The local server is not responding. Run npm start again.' : e.message }
  }

  /** Save one edit. `text: null` only clears an earlier refusal. */
  async function edit({ tokenId, field, text, theme, type, hand, group, section, systemId = system.id, quiet, stay }) {
    if (text === null) return setFailed(null)
    try {
      const res = await fetch('/api/edit', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ systemId, tokenId, field, value: text, theme: theme || null, ...(type ? { type } : {}), ...(hand ? { hand: true } : {}), ...(group ? { group } : {}), ...(section ? { section } : {}) }),
      })
      const body = await res.json().catch(() => ({ error: res.status === 403 ? 'Restart the app with npm start.' : 'The server sent an unreadable reply.' }))
      if (!res.ok) throw new Error(body.error)
      setSystems((all) => all.map((s) => (s.id === systemId ? { ...body.system, id: systemId, report: s.report } : s)))
      if (field === 'value') window.dispatchEvent(new Event('alchemy-edit-saved')) // the preview shows "Applying change…" until the story's styles change
      setFailed((f) => (f?.tokenId === tokenId && f.field === field ? null : f))
      // Follow a renamed token, unless something else has been selected in the meantime.
      setView((v) => {
        if (v.systemId !== systemId) return v
        if (field === 'group') return v.group === tokenId ? { ...v, group: body.tokenId } : v
        if (field === 'section') return v.section === tokenId ? { ...v, section: body.tokenId } : v
        if (field === 'delete') return v.selected === tokenId ? { ...v, selected: null } : v
        if (field === 'deletegroup') return { ...v, group: v.group === tokenId ? null : v.group, selected: v.selected?.startsWith(tokenId + (system.css ? '-' : '.')) ? null : v.selected }
        return v.selected === tokenId ? { ...v, selected: body.tokenId } : v
      })
      // A token just created or moved is shown, with a way back to where the click was.
      if (!stay && (field === 'add' || field === 'move' || field === 'regroup')) openToken(body.tokenId)
      // A new name may be one that broken links have been asking for.
      if (field === 'name' && body.tokenId !== tokenId) {
        const targets = [body.tokenId].filter((id) => waitingFor(id, body.system.tokens).length)
        if (targets.length) setRelink({ systemId, targets })
      }
    } catch (e) {
      const message = e.message === 'Failed to fetch' ? 'The local server is not responding. Run npm start again.' : e.message
      // A change card shows its own refusals, so those don't also raise a notice in the panel.
      if (!quiet) setFailed({ systemId, tokenId, field, theme: theme ?? '', text, message })
      return message
    }
  }

  pushed.current = (summary) => {
    setPushing(false)
    setToast({ systemId: system.id, name: system.name, version: summary.version, included: summary.included, omitted: summary.omitted.length })
  }

  function created({ systemId, system: made }) {
    setSystems((all) => [...all.filter((s) => s.id !== systemId), made])
    setImporting(null); setImportForm({ name: '', links: [''] }); setChatId(null)
    setView((v) => ({ ...v, ...CLEAN, tab: 'tokens', systemId }))
    setPanel(true)
    refreshImports()
  }

  function deleted(id) {
    const rest = systems.filter((s) => s.id !== id)
    setDeleting(null)
    setSystems(rest)
    // Its chats go with it: a chat only works with its own system.
    if (chat?.systemId === id) setChatId(null)
    setChats((all) => all.filter((c) => c.systemId !== id))
    setFailed(null); setRelink(null); setToast((t) => (t?.systemId === id ? null : t))
    setView((v) => ({ ...v, ...CLEAN, tab: 'tokens', systemId: v.systemId === id ? rest[0]?.id : v.systemId }))
  }

  const saveCard = (id, index, source, result) => setChats((all) => all.map((c) => (c.id === id
    ? { ...c, messages: c.messages.map((m, n) => (n === index ? { ...m, cards: { ...m.cards, [source]: result } } : m)) } : c)))
  // A fix applied in a chat that was started from a gap takes that gap off the Gaps list (the row slides out).
  const GAP = 'Problem to solve (a gap in the system): ', PROBLEM = 'Problem to solve (a problem in the system): '
  const resolveQuestion = (systemId, question) => {
    const prefix = [GAP, PROBLEM].find((x) => question.startsWith(x))
    if (!prefix) return
    const text = question.slice(prefix.length)
    fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'gap-resolve', id: systemId, text }) })
      .then((r) => r.json()).then((b) => {
        // A recorded problem (not one rebuilt from the components) is marked fixed, so it leaves the list.
        const p = b.system?.problems?.find((x) => x.text === text && x.id && !x.fixed)
        if (p) edit({ tokenId: p.id, field: 'resolve', text: 'fixed', systemId, quiet: true, stay: true })
        if (b.system) setSystems((all) => all.map((s) => (s.id === systemId ? { ...b.system, id: systemId, report: s.report } : s)))
      }).catch(() => {})
  }
  const resolveGapOf = (id, index, result) => {
    if (result?.status !== 'applied') return
    const c = chats.find((x) => x.id === id)
    const asked = c && c.messages.slice(0, index).reverse().find((m) => m.role === 'user' && (m.text?.startsWith(GAP) || m.text?.startsWith(PROBLEM)))
    if (asked) resolveQuestion(c.systemId, asked.text)
  }
  const onCard = (id, index, source, result) => { saveCard(id, index, source, result); resolveGapOf(id, index, result) }
  const applyChange = (systemId, c) => edit({ tokenId: c.tokenId, field: c.field, text: c.value, theme: c.theme ?? '', type: c.type, hand: c.hand, group: c.group, section: c.section, systemId, quiet: true, stay: true })

  async function send(text) {
    const id = chat?.id ?? crypto.randomUUID()
    const user = { role: 'user', text }
    const reply = { role: 'assistant', parts: [], systemId: system.id }
    setChats((all) => chat
      ? all.map((c) => (c.id === id ? { ...c, messages: [...c.messages, user, reply] } : c))
      : [{ id, systemId: system.id, title: text.slice(0, 60), sessionId: null, messages: [user, reply] }, ...all])
    setChatId(id)
    setBusy(true)
    let said = ''
    const on = (event) => { if (event.type === 'text') said += event.text; if (event.type === 'error') { const need = needsOf(event.message); if (need) askSignIn(need, () => send(text)) }; setChats((all) => all.map((c) => (c.id === id ? apply(c, event) : c))) }
    const controller = (abort.current = new AbortController())
    try {
      const res = await fetch('/api/chat', {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({ message: text, history: historyOf(chat?.messages), model, system: system.id, token: view.selected, design: window.__alchemyBuilder?.spec, a11y: window.__alchemyBuilder?.a11y }),
      })
      if (!res.ok) throw new Error(await res.text())
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
      let buffer = '', finished = false
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        const lines = (buffer + value).split('\n')
        buffer = lines.pop()
        for (const line of lines) if (line) { const e = JSON.parse(line); finished ||= e.type === 'done' || e.type === 'error'; on(e) }
      }
      if (!finished) throw new Error('The reply was cut off. Send your message again.')
      // Chat found the problem already fixed or not there: it leaves the list like an applied fix.
      if (said.includes('```alchemy-resolved')) resolveQuestion(system.id, text)
    } catch (e) {
      on(controller.signal.aborted ? { type: 'stopped' } : { type: 'error', message: e.message === 'Failed to fetch' ? 'The local server is not responding. Run npm start again.' : e.message })
    } finally {
      setBusy(false)
    }
  }

  // Keeps both columns usable: at least 320px of chat and 340px of side panel.
  // Every import page stands alone: no menu, and the header names the page. Closing it returns to the system.
  const focused = !!importing || creating
  const menuWidth = () => (window.innerWidth > 900 && !focused ? MENU_WIDTH : 0)
  const fit = (w) => Math.max(320, Math.min(w, window.innerWidth - menuWidth() - 1 - 340))
  function drag(e) {
    e.preventDefault()
    setDragging(true)
    const move = (m) => setChatWidth(fit(m.clientX - menuWidth()))
    const up = () => { setDragging(false); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  // Stacked layout: the line between the panels sets the chat's height (the right panel takes the rest).
  // The chat keeps its header, its message box and a little room above it.
  const fitHeight = (h, total, shell) => {
    const chat = shell?.querySelector('.chat'), bar = chat?.querySelector('.bar'), composer = chat?.querySelector('.composer')
    const min = bar && composer ? bar.offsetHeight + composer.offsetHeight + 70 : 200
    return Math.max(min, Math.min(h, total - 120))
  }
  function dragHeight(e) {
    e.preventDefault()
    const bar = e.currentTarget
    bar.setPointerCapture(e.pointerId) // keeps the drag going over a preview frame
    setDragging(true)
    const box = bar.parentElement.getBoundingClientRect()
    const move = (m) => setChatHeight(fitHeight(box.bottom - m.clientY, box.height, bar.parentElement))
    const up = () => { setDragging(false); bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up) }
    bar.addEventListener('pointermove', move)
    bar.addEventListener('pointerup', up)
  }

  return (
    <div className="app">
      <div className="frame">
      {!focused && <Sidebar open={menuOpen} onClose={() => setMenu(false)} chats={chats.filter((c) => c.systemId === system?.id)} chatId={importing ? null : chatId} busy={busy} imports={imports} importId={importing?.id} onImportOpen={openImport}
        onChat={(id) => { setImporting(null); selectChat(id) }} onDelete={(id) => { setChats((a) => a.filter((c) => c.id !== id)); if (id === chatId) setChatId(null) }}
        onSettings={() => setSettings(true)}
        system={system} view={panelOpen && !importing ? view.tab : null} onViewChange={(tab) => { setImporting(null); setPanel(true); onView({ tab }); setMenu(false) }}
        tokensShown={!importing && panelOpen && view.tab === 'tokens'} onTokens={() => { setImporting(null); setPanel(true); onView({ tab: 'tokens' }); setMenu(false) }} />}
      <div className="main">
      <Header focused={focused} systems={systems} system={system} onSystem={selectSystem} onBurger={() => setMenu(true)} chatOpen={chatOpen} panelOpen={panelOpen} onToggle={toggle}
        onPush={() => setPushing(true)} onCommit={() => setCommitting(true)} onRename={() => setRenaming(true)} onPreview={() => setPreviewing((p) => !p)} onDelete={() => setDeleting(system.id)} onLog={() => { setImporting(null); setPanel(true); onView({ tab: 'log' }) }} onHistory={travel} onImport={() => { setCreating(false); openImport(null) }} onCreate={() => { setImporting(null); setCreating(true) }} importing={!!importing || creating} title={creating ? 'Build system' : undefined} />
      <div className={`shell${dragging ? ' dragging' : ''}`}>
      {importing && <ImportPage key={importing.id ?? 'new'} id={importing.id} job={imports.find((j) => j.id === importing.id)} form={importForm} onForm={setImportForm} model={model}
        onStarted={(job) => { setImports((all) => [...all, job]); setImporting({ id: job.id }); setImportForm({ name: '', links: [''] }) }} onChanged={refreshImports}
        onCreated={created} onGone={() => { setImporting(null); refreshImports() }} onClose={() => setImporting(null)} />}
      {!importing && !creating && system && <Chat page={view.tab} open={chatOpen} onToggle={() => toggle('left')} height={panelOpen ? chatHeight : null} width={panelOpen && chatOpen ? chatWidth : null} chat={chat} system={system} token={view.selected} busy={busy} onSend={send} onStop={() => abort.current?.abort()}
        model={model} onModel={setModel} tokenIds={byId} onToken={openToken} onComponent={(sid, id) => { setImporting(null); setPanel(true); setView((v) => ({ ...v, ...(v.systemId === sid ? {} : { systemId: sid }), tab: 'components', component: id, selected: null, query: '' })) }} onInspect={async (sid, edit) => {
          const sys = systems.find((x) => x.id === sid); const dirOf = (f) => f.slice(0, f.lastIndexOf('/'))
          const own = (sys?.components ?? []).find((c) => c.files.includes(edit.file)) ?? (sys?.components ?? []).find((c) => c.files.some((f) => dirOf(f) === dirOf(edit.file)))
          // The proposal holds only the lines to change: the rule they sit in is read from the file.
          let selector = ''
          try { selector = (await fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'code-rule', id: sid, file: edit.file, find: edit.find }) }).then((r) => r.json())).selector ?? '' } catch {}
          setImporting(null); setPanel(true)
          setView((v) => ({ ...v, ...(v.systemId === sid ? {} : { systemId: sid }), tab: 'components', component: own?.id ?? v.component, selected: null, query: '', inspect: { ...edit, selector, component: own?.name ?? null } }))
        }} onNew={() => setChatId(null)}
        systems={systems} onCard={onCard} onApply={applyChange} onCodeApplied={(id, next) => setSystems((all) => all.map((s) => (s.id === id ? { ...next, id, report: s.report } : s)))} onPush={(id) => { showSystem(id); setPushing(true) }} />}
      {!importing && !creating && system && panelOpen && chatOpen && <div className="divider" role="separator" aria-orientation="vertical" aria-label="Resize chat and side panel" tabIndex={0} aria-valuenow={chatWidth}
        onPointerDown={drag} onKeyDown={(e) => { const d = { ArrowLeft: -30, ArrowRight: 30 }[e.key]; if (d) setChatWidth((w) => fit(w + d)) }} />}
      {!importing && !creating && system && panelOpen && chatOpen && <div className="divider-h" role="separator" aria-orientation="horizontal" aria-label="Resize chat height" tabIndex={0}
        onPointerDown={dragHeight} onKeyDown={(e) => { const d = { ArrowUp: 30, ArrowDown: -30 }[e.key]; if (!d) return; e.preventDefault(); const shell = e.currentTarget.parentElement; setChatHeight((h) => fitHeight((h ?? shell.querySelector('.chat').offsetHeight) + d, shell.offsetHeight, shell)) }} />}
      {!importing && !creating && system && <Panel open={panelOpen} onToggle={() => toggle('right')} onAsk={(text) => { setChat(true); send(text) }} asking={busy} onCodeApplied={(id, next) => setSystems((all) => all.map((s) => (s.id === id ? { ...next, id, report: s.report } : s)))} onCommit={() => setCommitting(true)} onFindComponents={() => fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'components', id: system.id, model }) }).catch(() => {})} onHistory={travel} onRelink={(targets) => setRelink({ systemId: system.id, targets })} failed={failed} onEdit={edit} onDismiss={() => setFailed(null)} system={system} byId={byId} view={view} onView={onView} onToken={openToken}
        />}
      {warmFrame && <iframe className="warm-frame" title="" aria-hidden="true" tabIndex={-1} sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer" src={warmFrame} />}
      {previewing && system?.repo && <PreviewDrawer system={system} onClose={() => setPreviewing(false)} />}
      {creating && <CreateForm onCancel={() => setCreating(false)} onCreated={(r) => { setCreating(false); created(r) }} />}
      {!system && !focused && <main className="no-systems"><p>No design system yet.</p><div className="no-systems-actions"><button type="button" className="button primary" onClick={() => setCreating(true)}>Build system</button><button type="button" className="button" onClick={() => openImport(null)}>Import a system</button></div></main>}
      </div>
      </div>
      </div>
      {deleting && deleting === system?.id && <DeleteModal system={system} chats={chats.filter((c) => c.systemId === system.id).length} busy={busy} onClose={() => setDeleting(null)} onDeleted={deleted} />}
      {pushing && system && <PushModal system={system} onClose={() => setPushing(false)} onPushed={onPushed}
        onShowBroken={() => { setPushing(false); setPanel(true); onView({ tab: 'tokens', filter: 'broken', query: '', theme: '' }) }} />}
      {committing && system?.repo && <CommitModal system={system} onClose={() => setCommitting(false)} onPublished={(p) => setToast({ published: true, ...p })}
        onDone={(done) => { setCommitting(false); setSystems((all) => all.map((s) => (s.id === system.id ? { ...done.system, id: system.id, report: s.report } : s))); setPush({ systemId: system.id, name: system.name, branch: done.branch }) }} />}
      {relink && relink.systemId === system?.id && <RelinkModal key={relink.targets.join()} targets={relink.targets} tokens={system.tokens} byId={byId}
        onLink={(tokenId, target, theme) => edit({ tokenId, field: 'value', text: referenceTo(target, system.css), theme })} onClose={() => setRelink(null)} />}
      {back && <BackChip onBack={goBack} onDismiss={() => setBack(null)} />}
      {system?.docsState?.state === 'running' && <DocsSnackbar state={system.docsState} lifted={!!push} />}
      {renaming && system?.repo && <RenameModal system={system} onClose={() => setRenaming(false)} onRenamed={(s) => { setRenaming(false); setSystems((all) => all.map((x) => (x.id === system.id ? { ...s, id: system.id, report: x.report } : x))) }} />}
      {push && <PushSnackbar push={push} onFinished={(result) => { setPush(null); { const need = needsOf(result.error ?? result.steps?.map((s) => s.error).filter(Boolean).join(' ')); if (need) askSignIn(need, () => setCommitting(true)) }; setToast({ systemId: push.systemId, name: push.name, commit: { pushed: false, ...result } }) }} />}
      {toast && !push && <Toast toast={toast} onDismiss={() => setToast(null)} onRetry={async (otp) => {
        const t = toast
        const r = await fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'publish-retry', id: t.systemId, otp }) }).then((x) => x.json()).catch(() => ({ error: 'The local server is not responding.' }))
        if (r.error) return setToast({ ...t, commit: { ...t.commit, error: r.error } })
        setToast(null); setPush({ systemId: t.systemId, name: t.name, branch: t.commit.branch })
      }} />}
      <SignInModal />
      <ConnectAiModal />
      <PrereqNotice />
      <SettingsModal open={settings} onClose={() => setSettings(false)} model={model} onModel={setModel} systems={systems} chatCount={chats.length} busy={busy}
        onClearChats={() => { setChats([]); setChatId(null) }} />
    </div>
  )
}
