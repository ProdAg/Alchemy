'use client'
import Select from './Select'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp, Square, FileText, Search, Plus, LoaderCircle } from 'lucide-react'
import Markdown from './Markdown'
import { ChangeCard, PushOffer } from './ChangeCard'
import { CodeCard } from './CodeCard'
import { ComponentCard } from './ComponentCard'
import PanelToggle from './PanelToggle'

const STEP = { Read: ['Read', FileText], Grep: ['Searched for', Search], Glob: ['Looked for', Search] }
const SUGGESTIONS = ['What are the biggest problems in this import?', 'Create a new calendar picker component', 'What is missing from this system?']
// Prompt options per page (Adam, 2026-12-29): the three above are the default; the pages below have their own.
const BY_PAGE = {
  tokens: ['Which tokens are unused or duplicated?', 'Check the colours for contrast problems', 'Propose a spacing scale for this system'],
  themes: ['Which tokens have no value in some theme?', 'Create a dark theme from the light one', 'Which theme values are hard to read?'],
  icons: ['Which icons are missing from this library?', 'Are the icon names consistent?', 'Suggest icons this system needs'],
  motion: ['Are the durations and easings consistent?', 'Propose a motion scale for this system', 'Which components animate without a motion token?'],
  components: ['Create a new calendar picker component', 'Which components break the accessibility rules?', 'Which components use values that are not tokens?'],
}
const suggestionsFor = (page) => BY_PAGE[page] ?? SUGGESTIONS

const ROW = 40 // height of one suggestion in the rotating list, matches .rotator in globals.css

/** One suggestion at a time, sliding up to the next every few seconds in a loop (used when the three don't fit). */
function Rotator({ items, onPick }) {
  const [i, setI] = useState(0)
  const [snap, setSnap] = useState(false) // jumping back to the first one with no slide
  const [paused, setPaused] = useState(false)
  useEffect(() => { if (!paused && !snap) { const t = setTimeout(() => setI((n) => n + 1), 3000); return () => clearTimeout(t) } }, [i, paused, snap])
  useEffect(() => {
    if (i < items.length) return
    // The copy of the first item is showing: after the slide, move back to the real first one without animating.
    const t = setTimeout(() => { setSnap(true); setI(0) }, 520)
    return () => clearTimeout(t)
  }, [i, items.length])
  useEffect(() => { if (snap) { const r = requestAnimationFrame(() => requestAnimationFrame(() => setSnap(false))); return () => cancelAnimationFrame(r) } }, [snap])
  const list = [...items, items[0]]
  return (
    <div className="rotator" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <div className="rotator-track" style={{ transform: `translateY(${-i * ROW}px)`, transition: snap ? 'none' : undefined }}>
        {list.map((text, k) => <div className="rotator-row" key={k} aria-hidden={k === items.length}><button className="suggestion" tabIndex={k === i % (items.length + 1) ? 0 : -1} onClick={() => onPick(text)}>{text}</button></div>)}
      </div>
    </div>
  )
}

export default function Chat({ page, open, onToggle, width, height, chat, system, token, busy, onSend, onStop, model, onModel, tokenIds, onToken, onComponent, onInspect, onNew, systems, onCard, onApply, onPush, onCodeApplied }) {
  const [draft, setDraft] = useState('')
  const box = useRef(null)
  const stick = useRef(true)
  // When the opening text and all three suggestions don't fit, show one suggestion at a time.
  // A hidden full-size copy gives the height they need at the chat's current width, so this follows every resize live.
  const full = useRef(null)
  const [mode, setMode] = useState('full') // 'full', 'one' (one suggestion) or 'tiny' (the suggestion alone)
  const empty = !chat || chat.messages.length === 0
  // The options change with the page: the old ones fade out, the new ones fade in.
  const first = useRef(page), [moved, setMoved] = useState(false) // the default options stay until another page is opened
  useEffect(() => { if (page !== first.current) setMoved(true) }, [page])
  const target = moved ? suggestionsFor(page) : SUGGESTIONS
  const [items, setItems] = useState(target), [fadeOut, setFadeOut] = useState(false)
  useEffect(() => {
    if (target === items) return
    setFadeOut(true)
    const t = setTimeout(() => { setItems(target); setFadeOut(false) }, 180)
    return () => clearTimeout(t)
  }, [target])
  useLayoutEffect(() => {
    const el = box.current
    if (!el || !empty) return
    const check = () => {
      const m = full.current
      if (!m || !el.clientHeight) return
      const avail = el.clientHeight - 28
      const suggestions = [...m.querySelectorAll('.suggestion')]
      const one = m.offsetHeight - suggestions.reduce((n, b) => n + b.offsetHeight + 8, 0) + ROW + 8 // opening text + one row
      setMode(avail >= m.offsetHeight ? 'full' : avail >= one ? 'one' : 'tiny')
    }
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    if (full.current) ro.observe(full.current)
    return () => ro.disconnect()
  }, [empty, system])
  const messages = chat?.messages ?? []
  const live = useRef(new Set()) // replies written during this visit: only these may change an open design by themselves
  useEffect(() => { const el = box.current; if (el && stick.current && messages.length) el.scrollTop = el.scrollHeight }, [messages]) // not for the opening text: scrolling it to the bottom would crop it at the top
  const send = (text) => { if (!text.trim() || busy || !system) return; stick.current = true; onSend(text.trim()); setDraft('') }

  return (
    <main className={`chat${open ? '' : ' collapsed'}`} style={open ? { ...(width ? { flex: `0 1 ${width}px` } : {}), ...(height ? { '--chat-flex': `0 0 ${height}px` } : {}) } : undefined}>
      <header className="bar">
        <h1 className="chat-title">{chat?.title ?? ''}</h1>
        <button type="button" className="tab new-chat" onClick={() => { setDraft(''); onNew() }} disabled={busy}><Plus size={15} />New chat</button>
        <PanelToggle side="left" open={open} onClick={onToggle} />
      </header>
      <div className="messages" ref={box} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60 }}>
        {messages.length === 0 ? (
          <div className="greeting">
            <div className="greeting-body">
              {mode !== 'tiny' && <h2>{system ? `Ask about ${system.name}` : 'Nothing imported yet'}</h2>}
              {system && mode !== 'tiny' && <p>Chat can propose changes; nothing is saved until you apply them.</p>}
              {system && <div className={`suggestions${fadeOut ? ' out' : ''}`}>{(mode !== 'full' ? <Rotator items={items} onPick={send} /> : items.map((s) => <button key={s} className="suggestion" onClick={() => send(s)}>{s}</button>))}</div>}
            </div>
            <div className="greeting-body greeting-measure" ref={full} aria-hidden="true" inert>
              <h2>{system ? `Ask about ${system.name}` : 'Nothing imported yet'}</h2>
              {system && <p>Chat can propose changes; nothing is saved until you apply them.</p>}
              {system && items.map((s) => <button key={s} className="suggestion" tabIndex={-1}>{s}</button>)}
            </div>
          </div>
        ) : messages.map((m, i) => m.role === 'user' ? (
          <div className="msg user" key={i}><p>{m.text}</p></div>
        ) : (
          <div className="msg" key={i}>
            {m.parts.map((p, j) => {
              if (p.type === 'text') {
                // A card belongs to the system the question was about, whatever is on screen now.
                const about = systems.find((s) => s.id === m.systemId)
                const writing = busy && i === messages.length - 1
                return <Markdown key={j} text={p.text} tokenIds={tokenIds} onToken={onToken} components={about?.components} onComponent={onComponent && about ? (id) => onComponent(about.id, id) : undefined} block={(language, source) => {
                  if (language !== 'alchemy-edit' && language !== 'alchemy-push' && language !== 'alchemy-code' && language !== 'alchemy-component' && language !== 'alchemy-resolved') return null
                  if (language === 'alchemy-resolved') return writing ? null : <div className="step">Removed from the list.</div>
                  if (writing) { live.current.add(`${chat.id}:${i}`); return <p className="working"><LoaderCircle size={15} className="spin" /> Preparing the changes…</p> }
                  if (language === 'alchemy-component') return <ComponentCard source={source} system={about} fresh={live.current.has(`${chat.id}:${i}`)} />
                  if (language === 'alchemy-push') return <PushOffer system={about} onOpen={onPush} />
                  if (language === 'alchemy-code') return <CodeCard source={source} system={about} done={m.cards?.[source]} onDone={(result) => onCard(chat.id, i, source, result)} onApplied={onCodeApplied} onInspect={onInspect} />
                  return <ChangeCard source={source} system={about} done={m.cards?.[source]} onDone={(result) => onCard(chat.id, i, source, result)} onApply={onApply} />
                }} />
              }
              const [verb, Icon] = STEP[p.name] ?? [p.name, FileText]
              return <div className="step" key={j}><Icon size={14} /><span>{verb} {p.detail}</span></div>
            })}
            {m.error && <div className="notice" role="alert">{m.error}</div>}
            {m.stopped && <div className="step">Stopped.</div>}
            {busy && i === messages.length - 1 && <div className="working"><LoaderCircle size={15} className="spin" /> Working…</div>}
          </div>
        ))}
      </div>
      <p className="sr" role="status">{busy ? 'Reply in progress' : messages.length ? 'Reply finished' : ''}</p>
      <form className="composer" onSubmit={(e) => { e.preventDefault(); send(draft) }}>
        <div className="input-box">
          <textarea rows={1} aria-label="Message" placeholder="Ask about this design system" value={draft} maxLength={20000}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(draft) } }} />
          {busy
            ? <button type="button" className="send" onClick={onStop} aria-label="Stop reply"><Square size={13} fill="currentColor" /></button>
            : <button type="submit" className="send" disabled={!draft.trim() || !system} aria-label="Send"><ArrowUp size={16} /></button>}
        </div>
        <div className="under">
          <span>Changes need Apply</span>
          <span className="context" title={token ?? undefined}>{system ? `${system.name}${token ? ` · ${token}` : ''}` : ''}</span>
          <label><span className="sr">Model</span>
            <Select value={model} onChange={(e) => onModel(e.target.value)}><option value="sonnet">Sonnet</option><option value="opus">Opus</option><option value="haiku">Haiku</option></Select>
          </label>
        </div>
      </form>
    </main>
  )
}
