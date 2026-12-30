'use client'
// The drawer for something picked in the hover card (Change 17): a style or a component. A token opens the token drawer.
import { X } from 'lucide-react'
import { Swatch } from './Tokens'
import StyleEdit from './StyleEdit'
import { ADDS } from '../lib/style-value.mjs'
import { describeEdit } from '../lib/code-proposals.mjs'
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '')
const rel = (f, dir) => String(f).startsWith(`${dir}/`) ? String(f).slice(dir.length + 1) : String(f).split('/').slice(-2).join('/')

export default function InspectDrawer({ pick, system, byId, onPick, onOpenComponent, onClose, onEdit, groups, onApplied }) {
  const dir = system.repo?.dir ?? ''
  const tokenLink = (id, label = id) => <button type="button" className="token-link" onClick={() => onPick({ kind: 'token', id, ...(pick.theme && byId.get(id)?.themes?.[pick.theme] ? { theme: pick.theme } : {}) })}>{label}</button>
  if (pick.kind === 'proposal') {
    const { changes, selector } = describeEdit(pick)
    const isColor = (v) => /^(#|rgb|hsl|var\()/i.test(v)
    // A value that is a token shows what the token is now, so it can be checked before anything is changed.
    const tokenOf = (v) => { const m = /var\(\s*--([\w-]+)/.exec(v); return m ? byId.get(m[1]) : null }
    const val = (v) => { const t = tokenOf(v); return <span className="drawer-use">{(t?.swatch || (isColor(v) && !t)) && <Swatch value={t?.swatch ?? v} />}<code>{v}</code>{t && <> = {tokenLink(t.id, t.value ?? t.id)}</>}</span> }
    return (
      <section className="detail" aria-label="Proposed change">
        <div className="detail-head"><h3>{pick.component ?? 'Proposed change'} · {changes[0]?.prop ?? 'code'}</h3><button type="button" className="icon-btn" onClick={onClose} aria-label="Close details"><X size={15} /></button></div>
        <dl>
          {changes.length ? changes.map((c) => <div key={c.prop}><dt>{c.prop} now</dt><dd>{val(c.from)}</dd><dt>Proposed</dt><dd>{val(c.to)}</dd></div>)
            : <><dt>Now</dt><dd><pre className="diff"><code>{pick.find}</code></pre></dd><dt>Proposed</dt><dd><pre className="diff"><code>{pick.replace}</code></pre></dd></>}
          <div className="drawer-rule" role="separator" />
          {selector && <><dt>Rule</dt><dd><code>{selector}</code></dd></>}
          <dt>File</dt><dd><code>{rel(pick.file, dir)}</code></dd>
        </dl>
        <p className="hint">Nothing has changed. Apply or dismiss it in the chat.</p>
      </section>
    )
  }
  if (pick.kind === 'component') {
    const c = (system.components ?? []).find((x) => norm(x.name) === norm(pick.name))
    return (
      <section className="detail" aria-label={`Details of ${pick.name}`}>
        <div className="detail-head"><h3>{pick.name}</h3><button type="button" className="icon-btn" onClick={onClose} aria-label="Close details"><X size={15} /></button></div>
        {!c ? <p className="hint">{pick.name} is a React component in this preview, but it isn’t one of this system’s listed components.</p> : <dl>
          {c.purpose && <><dt>Purpose</dt><dd>{c.purpose}</dd></>}
          {c.variants.length > 0 && <><dt>Variants</dt><dd><ul>{c.variants.map((v) => <li key={v.name}>{v.name}: {v.values.length ? v.values.join(', ') : 'none listed'}</li>)}</ul></dd></>}
          {c.props.length > 0 && <><dt>Props</dt><dd>{c.props.map((p) => <code key={p} className="prop">{p}</code>)}</dd></>}
          <dt>Uses</dt>
          <dd>{c.uses.length === 0 ? 'No tokens.' : <ul>{c.uses.map((u) => { const t = byId.get(u.token); return <li key={`${u.token}|${u.where}`} className="drawer-use">{t?.swatch && <Swatch value={t.swatch} />}{tokenLink(u.token)}<span className="where">{u.where}</span></li> })}</ul>}</dd>
          {c.files.length > 0 && <><dt>Found at</dt><dd><ul>{c.files.map((f) => <li key={f}><code>{f}</code></li>)}</ul></dd></>}
          <dt /><dd><button type="button" className="button" onClick={() => onOpenComponent(c.id)}>Open in the components menu</button></dd>
        </dl>}
        <p className="hint">Components can’t be edited here yet. Their tokens can.</p>
      </section>
    )
  }
  const r = pick.row
  const editable = !!system.repo && (r.declared || r.empty || !!ADDS[r.label]) // any row the app can write a line for: with none of its own, the line goes last in the part's rule
  return (
    <section className="detail" aria-label={`Details of ${r.label}`}>
      <div className="detail-head"><h3>{pick.component ?? pick.tag} · {r.label.toLowerCase()}</h3><button type="button" className="icon-btn" onClick={onClose} aria-label="Close details"><X size={15} /></button></div>
      <dl>
        <dt>Value</dt><dd>{editable
          ? <StyleEdit key={`${r.label}|${r.selector || r.home?.selector}|${r.rev ?? 0}`} row={r} system={system} byId={byId} onEdit={onEdit} groups={groups} onApplied={onApplied} onRow={(row) => onPick({ ...pick, row })} />
          : <span className="drawer-use">{r.color && r.value && <Swatch value={r.value} />}<code>{r.value || 'None'}</code></span>}</dd>
        <div className="drawer-rule" role="separator" />
        <dt>Part</dt><dd>{pick.part === 'text' ? 'The text' : 'The box'} of a <code>{pick.tag}</code>{r.inheritedFrom ? `, inherited from <${r.inheritedFrom}>` : ''}</dd>
        <dt>Set by</dt>
        <dd>{r.tokens.length ? <ul>{r.tokens.map((t) => { const k = byId.get(t.name.slice(2)); return <li key={t.name} className="drawer-use">{k?.swatch && <Swatch value={k.swatch} />}{k ? tokenLink(k.id) : <code>{t.name}</code>}<span className="muted">{k ? (t.value && t.value !== r.value ? `= ${t.value}` : '') : 'not a token here'}</span></li> })}</ul>
          : r.declared ? 'Written directly in the code. There is no token.' : r.empty ? 'Nothing sets it.' : 'The browser’s default. Nothing sets it.'}</dd>
        {r.declared && !editable && <><dt>Written as</dt><dd><code>{r.declared}</code></dd></>}
        {r.selector && <><dt>Rule</dt><dd><code>{r.selector}</code></dd></>}
        {r.file && <><dt>File</dt><dd><code>{rel(r.file, dir)}</code></dd></>}
      </dl>
    </section>
  )
}
