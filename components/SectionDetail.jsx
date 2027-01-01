'use client'
import { X } from 'lucide-react'
import EditField from './EditField'
import { sectionInfo, sectionMeaning, slug } from '../lib/view.mjs'
import { Item, Ids } from './parts'

/** The drawer for a section heading: rename it, and see what is in it and what it means for the export. */
export default function SectionDetail({ name, system, failed, onEdit, onSelect, onGroup, onClose }) {
  const info = sectionInfo(name, system.tokens)
  const mine = failed?.tokenId === name && failed.field === 'section' ? failed : null
  const n = info.members.length
  const pushable = n - info.broken.length
  const file = `${slug(name)}.css`
  const removable = n === 0 && system.emptySections?.some((s) => s.name === name)
  const sizeSet = info.screenSizes ? info.members[0].id.split('.')[1] : null
  return (
    <section className="detail" aria-label={`Details of the section ${name}`}>
      <div className="detail-head">
        <span className="prefix">Section heading</span>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close details"><X size={15} /></button>
      </div>
      <div className="name-edit">
        <EditField key={name} label="Section name" value={name} error={mine?.message} failedText={mine?.text} onSave={(text) => onEdit({ tokenId: name, field: 'section', text, theme: '' })} />
      </div>
      <p className="hint">Renaming changes this heading only. The same tokens stay in it, and no token’s name, value or link changes.</p>
      {removable && <div><button type="button" className="button" onClick={async () => { const m = await onEdit({ tokenId: name, field: 'sectiondelete', text: '' }); if (!m) onClose() }}>Delete section</button></div>}
      <div className="badges"><span className="badge">section</span><span className="badge">{n} token{n === 1 ? '' : 's'}</span>{info.types.map(([t, c]) => <span className="badge" key={t}>{c} {t}</span>)}</div>
      <dl>
        <Item term="What goes here">
          {sectionMeaning(info.from)}
          <span className="hint">{removable ? 'A section made here. Delete it while it is empty.' : 'This is the tool’s grouping, not something your source states.'}{info.from !== name && !removable && ` It was first called “${info.from}”.`} Editing a token never moves it to another section.</span>
        </Item>
        <Item term="In the export">
          <ul>
            <li>One file: {info.layer ? <code>layer-{slug(info.layer)}.css</code> : sizeSet ? <code>sizes-{slug(sizeSet)}.css</code> : <>part of <code>tokens.css</code></>}</li>
            <li>Files by section headers: {pushable ? <code>{info.layer ? `layer-${slug(info.layer)}.css` : file}</code> : 'no file, as it has nothing to push'}</li>
          </ul>
          {info.broken.length > 0 && <span className="hint">{pushable} of {n} would be pushed; broken tokens are left out.</span>}
          {sizeSet && <span className="hint">Its file is never switched on automatically.</span>}
          {info.layer && <span className="hint">The layer is off until you add the class <code>layer-{slug(info.layer)}</code> beside the theme’s.</span>}
          {!info.layer && <span className="hint">With Files by section headers, renaming changes this file’s name. Apps that load it by name would need updating after your next push.</span>}
        </Item>
        {info.groups.length > 0 && <Item term="Groups here"><ul>{info.groups.map(([g, c]) => <li key={g}><button type="button" className="token-link" onClick={() => onGroup(g)}>{g}</button> {c}</li>)}</ul></Item>}
        <Item term="Broken">{info.broken.length ? <Ids ids={info.broken.map((t) => t.id)} onSelect={onSelect} /> : 'None'}</Item>
        {/* Only links that cross the section's edge. */}
        <Item term="References">{info.pointsOutside.length ? <Ids ids={info.pointsOutside} onSelect={onSelect} /> : 'No tokens outside this section'}</Item>
        <Item term="Referenced by">{info.usedOutside.length ? <Ids ids={info.usedOutside} onSelect={onSelect} /> : 'No tokens outside this section'}</Item>
        <Item term="Tokens"><Ids ids={info.members.map((t) => t.id)} onSelect={onSelect} /></Item>
      </dl>
    </section>
  )
}
