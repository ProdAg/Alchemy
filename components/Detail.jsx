'use client'
import { X, ArrowRight, Info } from 'lucide-react'
import { knockOn, inTheme, namesIn, missingPart, withoutPart, startFor } from '../lib/view.mjs'
import { Swatch, LinkButton } from './Tokens'
import EditField from './EditField'
import { CreateIt } from './Fixes'

const Link = ({ id, onSelect }) => <button className="token-link" onClick={() => onSelect(id)}>{id}</button>
const Ids = ({ ids, onSelect }) => <ul>{ids.map((i) => <li key={i}><Link id={i} onSelect={onSelect} /></li>)}</ul>
const PART_NAMES = { fontFamily: 'Font', fontWeight: 'Weight', fontSize: 'Size', lineHeight: 'Line height', letterSpacing: 'Letter spacing' }
const Item = ({ term, children }) => <><dt>{term}</dt><dd>{children}</dd></>
/** Help text behind an info icon: shown on hover or keyboard focus. */
const InfoTip = ({ children }) => (
  <span className="info"><button type="button" className="info-btn" aria-label="About this field"><Info size={13} /></button><span className="info-text" role="tooltip">{children}</span></span>
)

/** Says exactly which links in the value have no token, and how to fix each. */
function Missing({ text, byId, css, onLink, onRemove, onFix, onCreate, removable }) {
  const names = [...new Set(namesIn(text).filter((n) => !byId.has(n)))]
  // A link whose closing brace is missing is a typo, not a missing token.
  const open = String(text).match(/\{[^{}]*$/)
  if (!names.length && open) return <div className="problem" role="alert"><p>A link is missing its closing brace:</p><div className="problem-row"><code>{open[0]}</code><button type="button" className="button" onClick={() => onFix(`${text}}`)}>Add the brace</button></div></div>
  if (!names.length) return <div className="problem" role="alert"><p>Every token this links to exists, but the value still can’t be worked out. Its syntax may be one the app can’t read. Edit the value to a plain value or a single link.</p></div>
  return (
    <div className="problem" role="alert">
      <p>{names.length === 1 ? 'This token doesn’t exist:' : `${names.length} tokens don’t exist:`}</p>
      {names.map((n) => {
        const part = missingPart(text, n, css)
        return (
          <div key={n} className="problem-row"><code className="missing">{n}</code>
            {part && removable && startFor(text, part) && <CreateIt name={n} start={startFor(text, part)} byId={byId} onCreate={(type, value) => onCreate(n, { type, value })} />}
            {part && <button type="button" className="button" onClick={(e) => onLink(part, e.currentTarget.getBoundingClientRect())}>Choose another token</button>}
            {part && removable && withoutPart(text, part) !== text && <button type="button" className="button" onClick={() => onRemove(part)}>Remove it</button>}
          </div>
        )
      })}
    </div>
  )
}

export default function Detail({ generated = [], onOpenFile, components = [], onComponent, token, byId, theme, css, failed, onEdit, onLink, waiting, onRelink, onSelect, onTheme, onClose, onDelete, labels, notes }) {
  // The chain follows single links to the end; it stops at a missing target or a loop.
  const chain = []
  for (let t = token, seen = new Set(); t && !seen.has(t.id); t = t.refs.length === 1 ? byId.get(t.refs[0]) : null) { seen.add(t.id); chain.push(t.id) }
  // Only the ones not already listed as referencing it directly.
  const indirect = knockOn(token.id, byId).filter((i) => !token.usedBy.includes(i))
  const shown = inTheme(token, theme, byId)
  // The last part of a dotted name can be edited; a CSS variable name is edited whole.
  const prefix = css ? '--' : token.id.slice(0, token.id.lastIndexOf('.') + 1)
  const name = css ? token.id : token.id.slice(prefix.length)
  const valueText = theme ? token.themes[theme]?.input ?? token.input : token.input
  const help = !css && token.type === 'typography' ? 'Weight size/line-height family. Letter spacing goes after a bar. Any part can be a reference.' : token.formula ? 'A calculation. Edit it, or type a size to replace it.'
    : !css && token.type === 'shadow' && token.refs.join() !== token.written.slice(1, -1) ? 'Each layer: x y blur spread colour. Commas separate layers.'
      : !css && token.type === 'gradient' ? 'Each stop: colour position (0 to 1). Commas separate stops.'
        : token.type === 'dimension' && !theme ? 'A size, a link, or a calculation: {size-8} / 2. Use + - * / and brackets.' : null
  // Defined only inside themes: the first theme's value is shown, in grey, in the empty default field.
  const themeOnly = shown.status === 'theme-only' && !theme, firstTheme = themeOnly ? Object.entries(token.themes)[0] : null
  const field = (kind, label, value, multiline) => {
    const mine = failed?.tokenId === token.id && failed.field === kind && failed.theme === (kind === 'value' ? theme : '') ? failed : null
    return <EditField key={`${token.id} ${kind} ${theme}`} multiline={multiline} label={label} placeholder={kind === 'value' && firstTheme ? `${firstTheme[0]}: ${firstTheme[1].written}` : undefined} value={value} error={mine?.message} failedText={mine?.text}
      onSave={(text) => onEdit({ tokenId: token.id, field: kind, text, theme: kind === 'value' ? theme : '' })} />
  }
  return (
    <section className="detail" aria-label={`Details of ${token.id}`}>
      <div className="detail-head">
        {!css && <span className="prefix">{prefix}</span>}
        <button className="icon-btn" onClick={onClose} aria-label="Close details"><X size={15} /></button>
      </div>
      <div className="name-edit">{css && <p className="name-label">Name</p>}{field('name', 'Name', name)}</div>
      {waiting > 0 && (
        <div className="waiting">
          <span>{waiting === 1 ? '1 broken link is' : `${waiting} broken links are`} looking for this token.</span>
          <button type="button" className="button" onClick={onRelink} aria-haspopup="dialog">Review and link</button>
        </div>
      )}
      <dl>
        <Item term={<>{theme ? `Value (${theme})` : 'Value'}{!token.locked && help && <InfoTip>{help}</InfoTip>}</>}>
          {token.locked ? <><code>{token.written}</code><span className="hint">{token.locked}</span></> : <span className={`value-field${shown.swatch || firstTheme?.[1].swatch ? ' has-swatch' : ''}`}><Swatch value={shown.swatch ?? firstTheme?.[1].swatch} />{field('value', theme ? `Value in the ${theme} theme` : 'Value', valueText, true)}<LinkButton id={token.id} onLink={onLink} /></span>}
          {theme && !token.themes[theme] && !token.locked && <span className="hint">This theme uses the default. Editing sets its own value for this theme only.</span>}
          {theme && token.themes[theme]?.from && !token.locked && <span className="hint">This comes from the {token.themes[theme].from} theme. Editing sets its own value for {theme}.</span>}
          {(() => {
            const file = (token.evidence ?? []).map((e) => /\bin (\S+)$/.exec(e)?.[1]).find((f) => f && generated.some((g) => g.file === f)), g = file && generated.find((x) => x.file === file)
            const parts = token.id.split('-'), base = g?.bases?.find((b) => parts.includes(b.key))
            return g ? <>
              <span className="hint" role="note" title={`${g.file} is written by the ${g.package} build. Your change shows in the preview and is kept in alchemy-overrides.css, which the package imports last, so every build includes it.`}>Kept across builds.</span>
              {base && <button type="button" className="text-link" title={`${base.text} in ${g.source} sets every shade of the ${base.key} palette, not just this token. Opens ${g.source} in your editor.`} onClick={() => onOpenFile?.(g.source, base.line)}>Edit config file</button>}
            </> : null
          })()}
          {shown.status === 'ok' ? (shown.value !== valueText && <span className="hint">Shows <code>{shown.value}</code></span>)
            : shown.unset ? <span className="hint">The layer gives no value in this theme.</span>
            : shown.status === 'theme-only' ? <span className="hint">No default value. Defined only in themes: edit {Object.keys(token.themes).map((n, i, all) => <span key={n}><button type="button" className="text-link" onClick={() => onTheme?.(n)}>{n}</button>{i < all.length - 2 ? ', ' : i === all.length - 2 ? ' or ' : ''}</span>)}.</span>
              : shown.status === 'circular' ? <span className="badge danger">The links go in a loop</span>
                : <Missing text={valueText} byId={byId} css={css} onLink={(part, rect) => onLink(token.id, rect, part)} onCreate={(name, start) => onEdit({ tokenId: name, field: 'add', type: start.type, text: start.value })} onFix={(next) => onEdit({ tokenId: token.id, field: 'value', text: next, theme })} onRemove={(part) => onEdit({ tokenId: token.id, field: 'value', text: withoutPart(valueText, part), theme })} removable={token.type === 'typography'} />}
        </Item>
        {shown.parts && <Item term="Parts"><ul className="parts">{Object.entries(shown.parts).map(([k, v]) => <li key={k}>{PART_NAMES[k]}: <code>{v || 'no value'}</code></li>)}</ul></Item>}
        <div className="badges">
          <span className="badge">{token.type}</span>
          {labels && token.origin && <span className="badge origin">{token.origin}</span>}
          {/* No import states its layers: a script or the AI assigned them. */}
          {token.layer && <span className="badge">{token.layer} layer (tool’s guess)</span>}
          {token.confidence && <span className={`badge ${token.confidence === 'low' ? 'warn' : ''}`}>{token.confidence} confidence</span>}
          {token.nameSource && <span className="badge">name {token.nameSource === 'source' ? 'from source' : 'made up by the tool'}</span>}
        </div>
        <Item term="Group">{token.id.startsWith('sets.') || token.locked ? <code>{token.group || 'none'}</code> : <>{field('regroup', 'Group', token.group)}<span className="hint">Changes where it is listed. Its name stays the same.</span></>}</Item>
        <div className="drawer-rule" role="separator" />
        {token.refs.length === 1 && byId.has(token.refs[0]) && (
          <Item term="References">
            <span className="chain">{chain.slice(1).map((i, n) => <span className="chain" key={i}>{n > 0 && <ArrowRight size={13} />}<Link id={i} onSelect={onSelect} /></span>)}</span>
          </Item>
        )}
        {(token.refs.length > 1 || (token.refs.length === 1 && !byId.has(token.refs[0]))) && (
          <Item term="References"><ul>{token.refs.map((r) => <li key={r}>{byId.has(r) ? <Link id={r} onSelect={onSelect} /> : <><code>{r}</code> (not found)</>}</li>)}</ul></Item>
        )}
        {token.proposedFix && <Item term="Proposed fix">Point to <Link id={token.proposedFix.ref} onSelect={onSelect} /> ({token.proposedFix.confidence} confidence, not applied). {token.proposedFix.evidence}</Item>}
        {components.length > 0 && <Item term="Used by components"><ul>{components.map((c) => <li key={c.id}><button className="token-link" onClick={() => onComponent(c.id)}>{c.name}</button></li>)}</ul></Item>}
        <Item term="Referenced by">{token.usedBy.length ? <Ids ids={token.usedBy} onSelect={onSelect} /> : 'No tokens'}</Item>
        {indirect.length > 0 && <Item term="Indirectly referenced by"><Ids ids={indirect} onSelect={onSelect} /></Item>}
        {Object.keys(token.themes).length > 0 && (
          <Item term="Themes"><ul>{Object.entries(token.themes).map(([n, t]) => <li key={n} className="chain"><Swatch value={t.swatch} />{n}: <code>{t.written}</code></li>)}</ul></Item>
        )}
        {token.contexts && <Item term="Variants"><code>{JSON.stringify(token.contexts)}</code></Item>}
        {token.responsive && <Item term="Screen sizes"><code>{JSON.stringify(token.responsive)}</code></Item>}
        {token.evidence.length > 0 && <Item term="Evidence"><ul>{token.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul></Item>}
      </dl>
      {notes && <><h4 className="detail-sub">Guidelines</h4>{notes}</>}
      {onDelete && !token.id.startsWith('sets.') && <div className="detail-actions"><button type="button" className="button danger-text" onClick={() => onDelete(token)}>Delete token…</button></div>}
    </section>
  )
}
