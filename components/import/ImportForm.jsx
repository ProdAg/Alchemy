'use client'
import { useState } from 'react'
import { Plus, X, FolderOpen, LoaderCircle, Info } from 'lucide-react'
import { repoApi } from './api'

export const MAX_LINKS = 8
const REPO = /^(https?:\/\/)?(www\.)?github\.com\/[^/\s]+\/[^/\s]+/i

/** Name and links. Every link goes into the same new system. */
export default function ImportForm({ draft, onDraft, model, onStart, onWorkingCopy, onCancel }) {
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const { name, links } = draft
  // Off until the user turns it on: completing a system costs two more Claude calls.
  const complete = draft.complete ?? false
  // A repository import always lists its components.
  const components = links.some((l) => REPO.test(l.trim()))
  // One repository link among the links is the code base: cloned to a folder, edited in place, pushed back. The other links are kept with the
  // system as extra information (documentation and guidance for AI agents come later). Several repositories can't all be the code base:
  // they are combined into one read-only system, as before.
  const only = links.map((l) => l.trim()).filter(Boolean)
  const repos = only.filter((l) => REPO.test(l))
  const code = repos.length === 1 && !draft.readOnly
  const others = code ? only.filter((l) => l !== repos[0]) : []
  const setup = draft.setup ?? true
  const keep = draft.mode === 'keep', existing = keep && !!draft.existing
  const scope = draft.scope ?? name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  async function choose() {
    setError(null)
    try { const r = await repoApi({ action: 'pick' }); onDraft({ ...draft, pick: r.pick, folder: r.label }) } catch (x) { setError({ message: x.message, field: 'folder' }) }
  }
  const set = (patch) => { setError(null); onDraft({ ...draft, ...patch }) }
  const bad = (field) => error?.field === field
  const Help = ({ id, field }) => bad(field) ? <p className="field-error" id={id} role="alert">{error.message}</p> : null
  async function submit(e) {
    e.preventDefault()
    setBusy(true); setError(null)
    try { if (code) await onWorkingCopy({ name, url: repos[0], extra: others, pick: draft.pick, model, mode: keep ? 'keep' : 'create', scope, existing, setup }); else await onStart({ name, links, model, complete, components }) } catch (x) { setError({ message: x.message, field: x.field }) } finally { setBusy(false) }
  }
  return (
    <form className="import-form" onSubmit={submit} noValidate>
      <p>Add every link that belongs to this system. They are combined into <strong>one</strong> new system.</p>
      <label className="import-field">System name<input value={name} maxLength={60} onChange={(e) => set({ name: e.target.value })} autoFocus aria-invalid={bad('name') || undefined} aria-describedby={bad('name') ? 'err-name' : undefined} /><Help id="err-name" field="name" /></label>
      <fieldset>
        <legend>Links</legend>
        <p className="hint">Websites, including their documentation pages, and public GitHub repositories.</p>
        {links.map((link, i) => (
          <div key={i}>
          <div className="import-link">
            <input type="url" aria-label={`Link ${i + 1}`} aria-invalid={bad(`link${i}`) || undefined} aria-describedby={bad(`link${i}`) ? `err-link${i}` : undefined} placeholder="https://" value={link} onChange={(e) => set({ links: links.map((l, n) => (n === i ? e.target.value : l)) })} />
            {links.length > 1 && <button type="button" className="icon-btn" aria-label={`Remove link ${i + 1}`} onClick={() => set({ links: links.filter((_, n) => n !== i) })}><X size={15} /></button>}
          </div>
          <Help id={`err-link${i}`} field={`link${i}`} />
          </div>
        ))}
        {links.length < MAX_LINKS && <button type="button" className="button with-icon" onClick={() => set({ links: [...links, ''] })}><Plus size={14} /> Add a link</button>}
      </fieldset>
      {repos.length > 1 && <p className="hint">Several repositories are combined into one read-only system. Use one repository to import its code.</p>}
      {code && <fieldset className="code-options">
        <>
          <p className="hint">Reads CSS variables from the code.{!setup && ' Nothing from the repository runs.'}{others.length > 0 && ' The other links are saved with the system as extra information.'}</p>
          <div className="mode-cards" role="radiogroup" aria-label="What to do with this code base">
            <label className={`mode-card${!keep ? ' on' : ''}`}><input type="radio" name="mode" checked={!keep} onChange={() => set({ mode: 'create', pick: null, folder: '' })} /><strong>Clone code base</strong><span>Make a new, separate code base from this one. Package names change, and nothing points back to the original.</span></label>
            <label className={`mode-card${keep ? ' on' : ''}`}><input type="radio" name="mode" checked={keep} onChange={() => set({ mode: 'keep', pick: null, folder: '' })} /><strong>Link code base</strong><span>Carry on managing a system you already have on GitHub. Names, packages and documentation stay as they are.</span></label>
          </div>
          {!keep && <label className="import-field">New scope<input value={scope} onChange={(e) => set({ scope: e.target.value })} aria-invalid={bad('scope') || undefined} /><span className="hint">Package names become @{scope || '…'}/button and so on. Saved to a new repository when you first commit and push.</span><Help id="err-scope" field="scope" /></label>}
          {keep && <label className="import-switch"><input type="checkbox" role="switch" checked={existing} onChange={(e) => set({ existing: e.target.checked, pick: null, folder: '' })} /><span className="track" aria-hidden="true" /><span>Use a clone I already have on this Mac</span></label>}
          <div className="import-field">{existing ? 'Clone' : 'Save to'}<div className="import-link"><button type="button" className="button with-icon" onClick={choose}><FolderOpen size={14} /> {draft.folder ? `${existing ? '' : 'In '}${draft.folder}` : existing ? 'Choose the clone…' : 'Choose a folder…'}</button></div></div>
          <Help id="err-folder" field="folder" />
        </>
      </fieldset>}
      {error && !error.field && <p className="notice" role="alert">{error.message}{code && /No CSS variables found/.test(error.message) && <> <button type="button" className="button" onClick={() => { set({ readOnly: true }); }}>Import as read-only instead</button></>}</p>}
      {busy && code && <p className="working" role="status"><LoaderCircle size={15} className="spin" /> Copying the repository. Large ones take a minute.</p>}
      <div className="import-actions">
        {code && <span className="import-switch-wrap"><label className="import-switch"><input type="checkbox" role="switch" checked={setup} onChange={(e) => set({ setup: e.target.checked })} /><span className="track" aria-hidden="true" /><span>Install and build packages</span></label>
          <span className="info-tip" tabIndex={0} role="img" aria-label="About install and build packages" aria-describedby="setup-tip"><Info size={14} aria-hidden="true" /><span className="info-tip-text" id="setup-tip" role="tooltip">Runs on this Mac after the copy: the repository’s package install (its install scripts stay off), the build script of each of its own packages that Storybook needs, then its Storybook. It can do anything you can, so tick it only for a repository you trust.</span></span></span>}
        {!code && <label className="import-switch" title="Fills gaps, links tokens and solves problems from the site and best practice. No questions asked.">
          <input type="checkbox" role="switch" checked={complete} onChange={(e) => set({ complete: e.target.checked })} />
          <span className="track" aria-hidden="true" />
          <span>Fix gaps and bugs</span>
        </label>}
        <button type="button" className="button" onClick={onCancel}>Cancel</button><button type="submit" className="button primary" disabled={busy || !name.trim() || !links.some((l) => l.trim()) || (code && !draft.pick)}>{busy ? (code ? 'Copying…' : 'Checking the addresses…') : code ? 'Copy and open' : 'Check the links'}</button></div>
    </form>
  )
}
