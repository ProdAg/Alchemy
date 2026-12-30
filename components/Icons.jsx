'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import NotesFor from './Guidelines'
import Drawer from './Drawer'
import { Ellipsis, FolderOpen, Upload, Trash2, X, LoaderCircle, Search } from 'lucide-react'

async function call(body) {
  const r = await fetch('/api/icons', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || 'That didn’t work.')
  return d
}
const uri = (svg) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
const SHOWN = 400
const SHIP_OPTIONS = [
  ['files', 'Separate SVG files', 'An icons folder with one SVG per icon and an index. The most common way; works with any app.'],
  ['sprite', 'One SVG sprite', 'A single file holding every icon, used by name. Fewer requests for large sets.'],
  ['both', 'Files and sprite', 'Both of the above.'],
  ['link', 'A link to a hosted library', 'Only the index goes out, pointing at where the library is hosted (an npm package on a CDN, for example). No icon files are included.'],
]

/** The pane header's overflow button for the Icons view: load a library, or remove the loaded one. */
export function IconsMenu({ hasLibrary, onLoad, onRemove }) {
  const pop = useRef(null)
  return (
    <>
      <button type="button" className="icon-btn" popoverTarget="icons-menu" aria-label="Icon options" title="Icon options"
        onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); Object.assign(pop.current.style, { inset: `${r.bottom + 4}px auto auto ${Math.max(8, Math.min(r.right - 260, window.innerWidth - 268))}px`, width: '260px' }) }}><Ellipsis size={16} /></button>
      <div id="icons-menu" className="menu" popover="auto" ref={pop}>
        <button type="button" className="row" onClick={() => { pop.current.hidePopover(); onLoad() }}><Upload size={15} /><span className="label">Add icons</span></button>
        {hasLibrary && <button type="button" className="row danger-row" onClick={() => { pop.current.hidePopover(); onRemove() }}><Trash2 size={15} /><span className="label">Remove this icon library</span></button>}
      </div>
    </>
  )
}

/** Choose where the icons come from. Files are kept with the system; a folder of the repository stays in the repository. */
function LoadModal({ system, canScan, onClose, onDone }) {
  const ref = useRef(null)
  const [name, setName] = useState('Icons')
  const [ship, setShip] = useState('files')
  const [link, setLink] = useState('')
  const [folders, setFolders] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { ref.current?.showModal(); if (canScan) call({ action: 'scan', id: system.id }).then((d) => setFolders(d.folders)).catch((e) => setError(e.message)) }, [])
  const run = async (f) => { setBusy(true); setError(''); try { await f(); onDone() } catch (e) { setError(e.message); setBusy(false) } }
  const chooseFiles = (list) => run(async () => {
    const files = await Promise.all([...list].filter((f) => /\.svg$/i.test(f.name)).map(async (f) => ({ name: f.name, text: await f.text() })))
    if (!files.length) throw new Error('Choose SVG files (.svg).')
    await call({ action: 'load-files', id: system.id, files, library: name, ship, link })
  })
  return (
    <dialog ref={ref} className="modal push-modal" aria-labelledby="icons-title" onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose() }}>
      <div className="modal-head"><h2 id="icons-title">Load an icon library</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button></div>
      <div className="modal-main" aria-live="polite">
        <label className="import-field">Library name<input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
        <h3>SVG files</h3>
        <p className="hint">Choose the icons as SVG files, one icon per file. They are kept with this system. Choose how they go out with it:</p>
        <fieldset className="ship-options"><legend className="sr">How the icons are sent out</legend>
          {SHIP_OPTIONS.map(([k, label, note]) => <label key={k} className="check-row ship-option"><input type="radio" name="ship" checked={ship === k} onChange={() => setShip(k)} /><span><strong>{label}</strong><small>{note}</small></span></label>)}
          {ship === 'link' && <label className="import-field">Link<input type="url" placeholder="https://unpkg.com/your-icons" value={link} onChange={(e) => setLink(e.target.value)} /></label>}
        </fieldset>
        <label className="button"><Upload size={14} /> Choose SVG files<input type="file" accept=".svg,image/svg+xml" multiple hidden disabled={busy} onChange={(e) => e.target.files?.length && chooseFiles(e.target.files)} /></label>
        {canScan && <>
          <h3>From this repository</h3>
          <p className="hint">A folder of icons that is already in the repository. It stays where it is and ships with the repository.</p>
          {folders === null ? <p className="working"><LoaderCircle size={15} className="spin" /> Looking for icon folders…</p>
            : folders.length === 0 ? <p className="hint">No folder with several SVG files was found.</p>
              : <ul className="plain">{folders.map((f) => <li key={f.dir}><button type="button" className="button" disabled={busy} onClick={() => run(() => call({ action: 'use-folder', id: system.id, dir: f.dir, library: name }))}><FolderOpen size={14} /> <code>{f.dir}</code> · {f.count} icons</button></li>)}</ul>}
        </>}
        {busy && <p className="working" role="status"><LoaderCircle size={15} className="spin" /> Loading…</p>}
        {error && <p className="notice" role="alert">{error}</p>}
      </div>
    </dialog>
  )
}

/** Every icon in the system's library, with its name. */
export default function IconsView({ system, version, loading, selected, onSelect, onOpenRef, onAdd, onHas, onLoadClose, onChanged }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [more, setMore] = useState(SHOWN)
  useEffect(() => { let live = true; setData(null); setError(''); call({ action: 'list', id: system.id }).then((d) => { if (live) { setData(d); onHas?.(!!d.library) } }).catch((e) => live && setError(e.message)); return () => { live = false } }, [system.id, version])
  const icons = useMemo(() => (data?.icons ?? []).filter((i) => i.name.toLowerCase().includes(q.trim().toLowerCase())), [data, q])
  return (
    <div className="views icons-view">
      {error && <p className="notice" role="alert">{error}</p>}
      {!error && !data && <p className="working"><LoaderCircle size={15} className="spin" /> Loading icons…</p>}
      {data && !data.library && <div className="empty-state"><button type="button" className="button" onClick={onAdd}><Upload size={14} /> Add icons</button></div>}
      {data?.library && <>
        <div className="icons-head">
          <p className="hint"><strong>{data.library.name}</strong> · {data.icons.length} icons · {data.library.source === 'repo' ? <>in the repository, <code>{data.library.dir}</code></> : `kept with this system, sent out as ${{ files: 'separate SVG files', sprite: 'a sprite', both: 'files and a sprite', link: 'a link' }[data.library.ship ?? 'files']}`}</p>
          <label className="field"><Search size={14} /><span className="sr">Search icons</span><input type="search" placeholder="Search icons" value={q} onChange={(e) => { setQ(e.target.value); setMore(SHOWN) }} /></label>
        </div>
        {data.icons.length === 0 && <p className="empty">This library has no icons{data.library.source === 'repo' && !data.canScan ? ' (the working copy isn’t available)' : ''}.</p>}
        <ul className="icon-grid">
          {icons.slice(0, more).map((i) => <li key={i.name}><button type="button" className="icon-tile" aria-pressed={selected === i.name} onClick={() => onSelect(selected === i.name ? null : i.name)}><img src={uri(i.svg)} alt="" width="28" height="28" loading="lazy" /><span title={i.name}>{i.name}</span></button></li>)}
        </ul>
        {icons.length > more && <button type="button" className="button" onClick={() => setMore((n) => n + SHOWN)}>Show more ({icons.length - more} left)</button>}
        {q && icons.length === 0 && data.icons.length > 0 && <p className="empty">No icon matches “{q}”.</p>}
      </>}
      {selected && data?.icons.find((i) => i.name === selected) && (
        <Drawer><section className="detail icon-detail" aria-label={`Icon ${selected}`}>
          <div className="detail-head"><h3>{selected}</h3><button type="button" className="icon-btn" onClick={() => onSelect(null)} aria-label="Close"><X size={16} /></button></div>
          <div className="icon-preview"><img src={uri(data.icons.find((i) => i.name === selected).svg)} alt="" width="64" height="64" /></div>
          {system.repo && <><h4>Guidelines</h4><NotesFor system={system} kind="icon" name={selected} onOpen={onOpenRef} /></>}
        </section></Drawer>
      )}
      {loading && <LoadModal system={system} canScan={!!system.repo} onClose={onLoadClose} onDone={() => { onLoadClose(); onChanged() }} />}
    </div>
  )
}

export const removeLibrary = (id) => call({ action: 'remove', id })
