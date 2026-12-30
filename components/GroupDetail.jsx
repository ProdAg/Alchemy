'use client'
import { X } from 'lucide-react'
import EditField from './EditField'
import { groupInfo, groupLockedBecause } from '../lib/view.mjs'
import { Item, Ids } from './parts'

/** The drawer for a group: rename the part of the path its tokens share, and see what is in it. */
export default function GroupDetail({ path, system, failed, onEdit, onSelect, onGroup, onRelink, onClose, onAdd, onDelete }) {
  const css = !!system.css
  const info = groupInfo(path, system.tokens, css)
  const cut = css ? 0 : path.lastIndexOf('.') + 1
  const prefix = path.slice(0, cut)
  const name = path.slice(cut)
  const locked = groupLockedBecause(path, css)
  const mine = failed?.tokenId === path && failed.field === 'group' ? failed : null
  const n = info.members.length
  return (
    <section className="detail" aria-label={`Details of the group ${path}`}>
      <div className="detail-head">
        <span className="prefix">{prefix}</span>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close details"><X size={15} /></button>
      </div>
      <div className="name-edit">
        {locked ? <><code>{name}</code><span className="hint">{locked}</span></>
          : <EditField key={path} label="Group name" value={name} error={mine?.message} failedText={mine?.text} onSave={(text) => onEdit({ tokenId: path, field: 'group', text, theme: '' })} />}
      </div>
      {!locked && <p className="hint">Renaming changes where {n === 1 ? 'the 1 token' : `the ${n} tokens`} {n === 1 ? 'is' : 'are'} listed. No token name, value or link changes, and nothing in your code changes.</p>}
      {info.waiting.length > 0 && (
        <div className="waiting">
          <span>Broken links are looking for {info.waiting.length === 1 ? '1 token' : `${info.waiting.length} tokens`} in this group.</span>
          <button type="button" className="button" onClick={() => onRelink(info.waiting)} aria-haspopup="dialog">Review and link</button>
        </div>
      )}
      {!locked && <div className="detail-actions"><button type="button" className="button" onClick={() => onAdd(path)}>Add token…</button><button type="button" className="button danger-text" onClick={() => onDelete(path, info)}>Delete group…</button></div>}
      <div className="badges"><span className="badge">group</span><span className="badge">{n} token{n === 1 ? '' : 's'}</span>{info.types.map(([t, c]) => <span className="badge" key={t}>{c} {t}</span>)}</div>
      <dl>
        <Item term="Shown under">
          <ul>{info.sections.map(([s, c]) => <li key={s}>{s}: {c}</li>)}</ul>
          {info.sections.length > 1 && <span className="hint">The same group appears under more than one section header. This drawer and renaming cover all of them.</span>}
        </Item>
        {info.groups.length > 0 && <Item term="Groups inside"><ul>{info.groups.map(([g, c]) => <li key={g}><button type="button" className="token-link" onClick={() => onGroup(g)}>{g.slice(path.length + 1)}</button> {c}</li>)}</ul></Item>}
        <Item term="Broken">{info.broken.length ? <Ids ids={info.broken.map((t) => t.id)} onSelect={onSelect} /> : 'None'}</Item>
        {/* Only links that cross the group's edge: links between its own tokens are not listed. */}
        <Item term="References">{info.pointsOutside.length ? <Ids ids={info.pointsOutside} onSelect={onSelect} /> : 'No tokens outside this group'}</Item>
        <Item term="Referenced by">{info.usedOutside.length ? <Ids ids={info.usedOutside} onSelect={onSelect} /> : 'No tokens outside this group'}</Item>
        <Item term="Tokens"><Ids ids={info.members.map((t) => t.id)} onSelect={onSelect} /></Item>
      </dl>
    </section>
  )
}
