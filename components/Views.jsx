'use client'
// The views of a working copy beyond tokens: themes, motion, files, changes and documentation.
import Select from './Select'
import { useEffect, useMemo, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { Swatch } from './Tokens'
import Markdown from './Markdown'
import { inTheme } from '../lib/view.mjs'

const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
const LAYER = /^sets\.layer_([^.]+)\./, SIZE = /^sets\.breakpoint_([^.]+)\./
const label = (s) => s.replace(/_/g, ' ')

/** Everything the system says about its themes, layers and screen sizes, with a few of the colours each changes. */
export const hasThemes = (s) => !!s && (s.themes?.length > 0 || s.tokens.some((t) => LAYER.test(t.id) || SIZE.test(t.id)))
const ROWS = 300

/** Tokens down the left, one column for the default and one for each theme. Any value opens the token's drawer, in that theme. */
export function ThemesView({ system, byId, onPick }) {
  const themes = system.themes ?? []
  const [all, setAll] = useState(false)
  const [shown, setShown] = useState(ROWS)
  const base = useMemo(() => system.tokens.filter((t) => !t.id.startsWith('sets.')), [system])
  const rows = useMemo(() => (themes.length && !all ? base.filter((t) => themes.some((th) => t.themes?.[th])) : base), [base, themes, all])
  const columns = [['', 'Default'], ...themes.map((t) => [t, label(t)])]
  // Layers and screen sizes are not themes: they sit on top of the table as short summaries.
  const extras = useMemo(() => {
    const layers = new Map(), sizes = new Map()
    for (const t of system.tokens) {
      const l = t.id.match(LAYER)?.[1], z = t.id.match(SIZE)?.[1]
      if (l) { const v = layers.get(l) ?? { n: 0, themes: new Set(), sw: [] }; v.n++; Object.keys(t.themes ?? {}).forEach((x) => v.themes.add(x)); if (t.swatch && v.sw.length < 14) v.sw.push(t); layers.set(l, v) }
      if (z) sizes.set(z, (sizes.get(z) ?? 0) + 1)
    }
    return { layers: [...layers], sizes: [...sizes] }
  }, [system])
  return (
    <div className="views themes-view">
      {themes.length > 0 && <label className="check-row"><input type="checkbox" checked={all} onChange={(e) => { setAll(e.target.checked); setShown(ROWS) }} /> Show every token, not only those that change between themes</label>}
      {rows.length === 0 ? <p className="empty">No token changes between themes.</p> : <>
        <div className="theme-scroll">
          <table className="theme-table">
            <thead><tr><th scope="col">Token</th>{columns.map(([k, name]) => <th key={k || 'default'} scope="col">{name}{k && <span className="muted"> {many(base.filter((t) => t.themes?.[k]).length, 'change')}</span>}</th>)}</tr></thead>
            <tbody>
              {rows.slice(0, shown).map((t) => (
                <tr key={t.id}>
                  <th scope="row"><button type="button" className="token-link" onClick={() => onPick(t.id, '')}>{t.id}</button></th>
                  {columns.map(([k, name]) => {
                    const v = k ? inTheme(t, k, byId) : t, own = !k || !!t.themes?.[k]
                    return (
                      <td key={k || 'default'} className={own ? '' : 'inherited'}>
                        <div className="theme-cell">
                          {v.swatch && <button type="button" className="strip-swatch cell-swatch" style={{ '--c': v.swatch }} aria-label={`${t.id} in ${name}: ${v.value}`} onClick={() => onPick(t.id, k)} />}
                          <button type="button" className="cell-value" title={`${v.value}${own ? '' : ' (same as the default)'}`} onClick={() => onPick(t.id, k)}>{v.value}</button>
                        </div>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length > shown && <button type="button" className="button" onClick={() => setShown((n) => n + ROWS)}>Show {Math.min(ROWS, rows.length - shown)} more of {rows.length - shown}</button>}
      </>}
      {(extras.layers.length > 0 || extras.sizes.length > 0) && <>
        <h3>Layers and screen sizes</h3>
        <ul className="cards">
          {extras.layers.map(([name, v]) => (
            <li key={`l-${name}`} className="card">
              <div className="card-head"><strong>{label(name)}</strong><span className="muted">{`Layer over ${v.themes.size ? [...v.themes].join(', ') + ' and the default' : 'the default'}. Not a theme.`}</span><span className="count">{many(v.n, 'token')}</span></div>
              {v.sw.length > 0 && <div className="strip">{v.sw.map((t) => <button type="button" key={t.id} className="strip-swatch" style={{ '--c': t.swatch }} title={`${t.id}: ${t.value}`} aria-label={`${t.id}, ${t.value}`} onClick={() => onPick(t.id, '')} />)}</div>}
            </li>
          ))}
          {extras.sizes.map(([name, n]) => <li key={`s-${name}`} className="card"><div className="card-head"><strong>{label(name)}</strong><span className="muted">Screen size</span><span className="count">{many(n, 'token')}</span></div></li>)}
        </ul>
      </>}
    </div>
  )
}

/** Durations as bars on one scale, and easing curves drawn. */
export const motionTokens = (s) => (s?.tokens ?? []).filter((t) => !t.id.startsWith('sets.') && (t.type === 'duration' || t.type === 'cubicBezier'))
const ms = (v) => { const m = String(v).match(/^([\d.]+)(ms|s)$/); return m ? Number(m[1]) * (m[2] === 's' ? 1000 : 1) : null }
const curve = (v) => { const m = String(v).match(/cubic-bezier\(([^)]*)\)/); const n = m?.[1].split(',').map(Number); return n?.length === 4 && n.every(Number.isFinite) ? n : null }
export function MotionView({ system, onToken }) {
  const list = motionTokens(system)
  const durations = list.filter((t) => t.type === 'duration').map((t) => [t, ms(t.value)]).filter(([, v]) => v !== null)
  const max = Math.max(1, ...durations.map(([, v]) => v))
  const easings = list.filter((t) => t.type === 'cubicBezier').map((t) => [t, curve(t.value)]).filter(([, c]) => c)
  return (
    <div className="views">
      {durations.length > 0 && <><h3>Durations</h3><ul className="bars">{durations.map(([t, v]) => (
        <li key={t.id} className="motion-row" style={{ '--d': `${v}ms` }}><button type="button" className="token-link" onClick={() => onToken(t.id)}>{t.id}</button><span className="dur"><span style={{ width: `${(v / max) * 100}%` }} /></span><span className="value">{t.value}</span></li>
      ))}</ul></>}
      {easings.length > 0 && <><h3>Easing</h3><ul className="curves">{easings.map(([t, [a, b, c, d]]) => (
        <li key={t.id} className="motion-row" style={{ '--e': `cubic-bezier(${a}, ${b}, ${c}, ${d})` }}>
          <svg viewBox="-4 -4 108 108" width="72" height="72" role="img" aria-label={`Curve of ${t.id}`}><path d={`M0 100 C ${a * 100} ${100 - b * 100}, ${c * 100} ${100 - d * 100}, 100 0`} fill="none" stroke="currentColor" strokeWidth="3" /><path d="M0 100 H100 V0" fill="none" stroke="var(--line)" strokeWidth="1.5" /></svg>
          <button type="button" className="token-link" onClick={() => onToken(t.id)}>{t.id}</button><span className="value">{t.value}</span>
          <span className="track" aria-hidden="true"><i /></span>
        </li>
      ))}</ul></>}
      {!durations.length && !easings.length && <p className="empty">No durations or easing curves.</p>}
    </div>
  )
}

/** Which files were read and what each gave, and which were left out. */
export function FilesView({ system }) {
  return (
    <div className="views">
      <h3>Read ({system.sources?.length ?? 0})</h3>
      <table className="files"><thead><tr><th>File</th><th>Holds</th><th>Tokens</th></tr></thead><tbody>
        {(system.sources ?? []).map((f) => <tr key={f.file}><td><code>{f.file}</code></td><td>{f.roles.join(', ')}</td><td>{f.tokens}</td></tr>)}
      </tbody></table>
      {(system.left?.length ?? 0) > 0 && <><h3>Left out</h3><ul className="plain">{system.left.map((f) => <li key={f.file}><code>{f.file}</code> <span className="muted">{f.why}</span></li>)}</ul></>}
      {system.gaps?.some((g) => /mixin/i.test(g.text)) && <p className="hint">Values set inside Sass mixins aren’t shown. They are listed under Gaps.</p>}
      {system.repo && <Tidy system={system} />}
      {system.repo && <Independent system={system} />}
      {/* Change 36 (E8): the design-file converter is hidden; the Build tab edits the component's own code. The code stays until the new route covers every case. */}
      {SHOW_CONVERTER && system.repo && <ConvertComponents system={system} />}
    </div>
  )
}

/** What an import left out because it was the original's own tooling, and a button to do it again. Everything shows in Changes first. */
function Tidy({ system }) {
  const t = system.tidyState
  const [busy, setBusy] = useState(false)
  const run = async () => { setBusy(true); try { await repoCall({ action: 'tidy', id: system.id }) } finally { setBusy(false) } }
  return (
    <>
      <h3>Tidy up</h3>
      <p className="hint">Files that only served the original’s own work are removed, and plain versions of what is still needed are written. Review them in Changes; nothing is pushed until Commit and push.</p>
      {t?.removed?.length > 0 && <><p><strong>Removed ({t.removed.length})</strong></p><ul className="plain">{t.removed.slice(0, 60).map((r) => <li key={r.path}><code>{r.path}</code> <span className="muted">{r.why}</span></li>)}{t.removed.length > 60 && <li className="muted">and {t.removed.length - 60} more</li>}</ul></>}
      {t?.replaced?.length > 0 && <><p><strong>Written for this system</strong></p><ul className="plain">{t.replaced.map((r) => <li key={r.path}><code>{r.path}</code> <span className="muted">{r.why}</span></li>)}</ul></>}
      {t?.suggest?.length > 0 && <p className="hint">These packages look like the original’s own tooling. They are code, so they are kept: {t.suggest.map((n) => `packages/${n}`).join(', ')}.</p>}
      {t?.loose?.length > 0 && <p className="hint">Scripts no package script calls: {t.loose.join(', ')}.</p>}
      {t && !t.removed?.length && !t.replaced?.length && <p className="hint">Nothing to remove.</p>}
      <button type="button" className="button" disabled={busy} onClick={run}>{busy ? 'Tidying…' : 'Tidy up'}</button>
    </>
  )
}

/** Convert hand-written components to the standard shape (Change 35 M4): a design file and generated code, checked before anything is kept. */
const SHOW_CONVERTER = false
function ConvertComponents({ system }) {
  const [rep, setRep] = useState(null), [error, setError] = useState('')
  const load = () => repoCall({ action: 'convert-state', id: system.id }).then(setRep).catch(() => {})
  useEffect(() => { load() }, [system.id])
  useEffect(() => { if (rep?.state !== 'running') return; const t = setInterval(load, 3000); return () => clearInterval(t) }, [rep?.state, system.id])
  const start = async () => { setError(''); try { const r = await repoCall({ action: 'convert-components', id: system.id }); if (r.error) setError(r.error); else setRep({ state: 'running', items: [] }) } catch (e) { setError(e.message) } }
  const label = { waiting: 'Waiting', working: 'Converting…', converted: 'Converted', 'code-first': 'Left as code', already: 'Already converted' }
  return (
    <>
      <h3>Convert components</h3>
      <p className="hint">Turns each hand-written component into a design you can edit in the Build tab plus code the app writes. Claude proposes the design; the app keeps it only if every prop keeps its name and type, the type check and tests pass, and (with the preview running) every story draws the same. Otherwise the component stays as it is, with the reason. Review in Changes.</p>
      {rep?.items?.length > 0 && <ul className="plain">{rep.items.map((i) => <li key={i.name}><strong>{i.name}</strong>: {label[i.status] ?? i.status}{i.reason ? ` (${i.reason})` : ''}</li>)}</ul>}
      {error && <p className="notice" role="alert">{error}</p>}
      <div className="row-actions"><button type="button" className="button" disabled={rep?.state === 'running'} onClick={start}>{rep?.state === 'running' ? 'Converting…' : 'Convert components'}</button></div>
    </>
  )
}

/** Make independent (Change 25): new names for every package so nothing points back to where the system was imported from. */
function Independent({ system }) {
  const [scope, setScope] = useState(() => String(system.name ?? system.id).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''))
  const [plan, setPlan] = useState(null)
  const [done, setDone] = useState(null)
  const [check, setCheck] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const act = async (key, body, set) => { setBusy(key); setError(''); try { set(await repoCall({ ...body, id: system.id, scope })) } catch (e) { setError(e.message) } finally { setBusy('') } }
  useEffect(() => { repoCall({ action: 'independent-state', id: system.id }).then((d) => setDone(d.scope || d.failed ? d : null)).catch(() => {}); repoCall({ action: 'independent-check-status', id: system.id }).then((d) => d.state !== 'none' && setCheck(d)).catch(() => {}) }, [system.id])
  useEffect(() => {
    if (check?.state !== 'running') return
    const t = setInterval(() => repoCall({ action: 'independent-check-status', id: system.id }).then(setCheck).catch(() => {}), 4000)
    return () => clearInterval(t)
  }, [check?.state, system.id])
  const startCheck = async () => { setError(''); try { setCheck(await repoCall({ action: 'independent-check', id: system.id, oldScope: done?.oldScope })) } catch (e) { setError(e.message) } }
  const r = done ?? plan
  return (
    <>
      <h3>Make independent</h3>
      <p className="hint">Gives every package a name under your own scope and rewrites every reference, so the system doesn’t depend on where it was imported from. Nothing is installed or run. Review it in Changes; nothing is pushed until Commit and push.</p>
      <label className="import-field">New scope<input value={scope} onChange={(e) => { setScope(e.target.value); setPlan(null) }} disabled={!!done} placeholder="my-system" /><span className="hint">Package names become @{scope || '…'}/button and so on.</span></label>
      {r && <>
        <p><strong>{r.renames} package names</strong> change from @{r.oldScope ?? '…'} to @{r.scope}, in {r.files} files.</p>
        <ul className="plain">{r.examples.map(([a, b]) => <li key={a}><code>{a}</code> → <code>{b}</code></li>)}</ul>
        {r.copies.length > 0 && <><p><strong>Packages the original published</strong></p><ul className="plain">{r.copies.map((c) => <li key={c.name}><code>{c.name}</code> {c.available ? <>is copied in as <code>{c.to}</code></> : <span className="muted">stays as it is: {c.why}</span>}</li>)}</ul></>}
        {r.left?.length > 0 && <><p><strong>Still mentioning the original</strong> <span className="muted">(reported, not changed)</span></p><ul className="plain">{r.left.map((l) => <li key={l.kind}>{l.kind}: {l.files} files, for example <code>{l.examples[0]}</code></li>)}</ul></>}
        {done?.lockfileNote && <p className="hint">{done.lockfileNote}</p>}
        {done && <p className="hint">The running Storybook was stopped. Open a component and set up the preview again to start it with the new names.</p>}
      </>}
      {error && <p className="notice" role="alert">{error}</p>}
      {!done && <div className="row-actions"><button type="button" className="button" disabled={!!busy || !scope.trim()} onClick={() => act('plan', { action: 'independent-plan' }, setPlan)}>{busy === 'plan' ? 'Reading…' : 'Show what changes'}</button>{plan && <button type="button" className="button primary" disabled={!!busy} onClick={() => act('apply', { action: 'independent' }, setDone)}>{busy === 'apply' ? 'Renaming…' : 'Make independent'}</button>}</div>}
      {done && <>
        <p><strong>Done:</strong> {done.changed} files changed{done.copied?.length ? `, ${done.copied.length} package copied in` : ''}.</p>
        {done.imports && <>
          <p>{done.imports.changed} files now import the system’s own packages by path, not by name.{done.imports.unresolvedCount > 0 && <> {done.imports.unresolvedCount} imports could not be followed and were left as they were (mostly built files that are not in the source): <code>{[...new Set(done.imports.unresolved.map((u) => u.spec))].slice(0, 4).join(', ')}</code>{new Set(done.imports.unresolved.map((u) => u.spec)).size > 4 ? ' and more' : ''}.</>}</p>
          {done.imports.brokenCount > 0 ? <p role="alert"><strong>{done.imports.brokenCount} rewritten imports point at a file that does not exist</strong>, for example <code>{done.imports.broken[0].spec}</code> in <code>{done.imports.broken[0].file}</code>.</p> : <p className="muted">Checked: every rewritten import reaches an existing file.</p>}
        </>}
        {done.failed && <p role="alert">The import rewrite failed: {done.failed}</p>}
        <p className="hint">Proof: a clean copy is installed (install scripts off) and built with the original’s scope pointed at an address that doesn’t answer. This takes several minutes and runs the build scripts of this repository.</p>
        <button type="button" className="button" disabled={check?.state === 'running'} onClick={startCheck}>{check?.state === 'running' ? 'Checking…' : 'Check it works without the original'}</button>
        {check?.state === 'done' && <><p role="status"><strong>{check.ok ? 'Independent: it installs and builds without the original.' : 'Not independent yet: it did not install and build.'}</strong></p>{check.steps?.filter((x) => !x.ok).map((x) => <pre key={x.name} className="run-log">{x.name}: {x.log}</pre>)}</>}
      </>}
    </>
  )
}

async function repoCall(body) {
  const res = await fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({ error: 'The server sent an unreadable reply.' }))
  if (!res.ok) throw new Error(data.error)
  return data
}

/** What differs from the last commit, kept up to date while it is open. */
export function ChangesView({ system, onCommit }) {
  const [info, setInfo] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let stop = false
    const load = () => repoCall({ action: 'status', id: system.id }).then((i) => { if (!stop) { setInfo(i); setError('') } }).catch((e) => { if (!stop) setError(e.message) })
    load()
    const t = setInterval(() => { if (!document.hidden) load() }, 3000)
    return () => { stop = true; clearInterval(t) }
  }, [system.id, system.fingerprint])
  if (error) return <p className="notice" role="alert">{error}</p>
  if (!info) return <p className="working" role="status"><LoaderCircle size={15} className="spin" /> Checking the files…</p>
  const nothing = !info.files.length && !info.unpushed
  return (
    <div className="views">
      <p>On <code>{info.branch}</code>{info.remote ? '' : ', no GitHub repository yet'}. {nothing ? 'Nothing has changed since the last commit.' : `${many(info.files.length, 'file')} changed${info.unpushed ? `, ${many(info.unpushed, 'commit')} not pushed` : ''}.`}</p>
      {!nothing && <p><button type="button" className="button primary" onClick={onCommit}>Push/Publish</button></p>}
      {info.files.length > 0 && <><ul className="plain">{info.files.map((f) => <li key={f.path}><code>{f.state} {f.path}</code></li>)}</ul><pre className="diff">{info.diff}</pre></>}
    </div>
  )
}

/** The repository's own README and documentation pages, shown as they are written. */
export function DocsView({ system, byId, onToken }) {
  const docs = system.docs ?? []
  const [path, setPath] = useState(docs[0] ?? null)
  const [doc, setDoc] = useState(null)
  useEffect(() => {
    if (!path) return
    let stop = false
    setDoc(null)
    repoCall({ action: 'doc', id: system.id, path }).then((d) => { if (!stop) setDoc({ path, text: d.text }) }).catch((e) => { if (!stop) setDoc({ path, error: e.message }) })
    return () => { stop = true }
  }, [system.id, path])
  const ds = system.docsState
  // While it runs, the progress is a snackbar (App), not text on this page.
  const status = !ds || ds.state === 'running' ? null : ds.state === 'failed' ? <p className="notice" role="alert">The documentation couldn’t be written: {ds.error}</p>
    : <p className="hint">Wrote {many(ds.written.length, 'page')}.{ds.failed.length ? ` ${many(ds.failed.length, 'page')} could not be made true and ${ds.failed.length === 1 ? 'was' : 'were'} left as they were. ${ds.failed.slice(0, 3).map((f) => `${f.path}: ${f.problems[0]}`).join(' ')}` : ''}{ds.stale?.length ? ` ${many(ds.stale.length, 'other page')} still ${ds.stale.length === 1 ? 'mentions' : 'mention'} where the system came from or other sites.` : ''}</p>
  const rewrite = <button type="button" className="button" disabled={ds?.state === 'running'} onClick={() => repoCall({ action: 'docs-rewrite', id: system.id })}>{ds ? 'Rewrite documentation' : 'Write the documentation'}</button>
  if (!docs.length) return <div className="views docs"><p className="empty">This repository has no documentation files.</p>{status}{rewrite}</div>
  return (
    <div className="views docs">
      <div className="docs-bar">{status}{rewrite}</div>
      <label className="field-inline"><span className="sr">Page</span>
        <Select className="select" value={path ?? ''} onChange={(e) => setPath(e.target.value)} aria-label="Page">{docs.map((d) => <option key={d} value={d}>{d}</option>)}</Select>
      </label>
      {!doc || doc.path !== path ? <p className="working" role="status"><LoaderCircle size={15} className="spin" /> Opening…</p>
        : doc.error ? <p className="notice" role="alert">{doc.error}</p> : <Markdown text={doc.text} tokenIds={byId} onToken={onToken} doc={{ systemId: system.id, path: doc.path, open: setPath, resolve: (href) => { const rel = href.split(/[?#]/)[0]; if (!rel) return null; const base = doc.path.includes('/') ? doc.path.slice(0, doc.path.lastIndexOf('/') + 1) : ''; const parts = (rel.startsWith('/') ? rel.slice(1) : base + rel).split('/'); const out = []; for (const p of parts) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p) } return docs.find((d) => d.toLowerCase() === out.join('/').toLowerCase()) ?? null } }} />}
    </div>
  )
}
