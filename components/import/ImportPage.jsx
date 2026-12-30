'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { LoaderCircle, X } from 'lucide-react'
import ImportForm from './ImportForm'
import ConfirmLinks from './ConfirmLinks'
import Steps from './Steps'
import Disputes from './Disputes'
import { importApi, repoApi, stateOf } from './api'

/**
 * One import. It runs in its own process, so this page only shows it: leaving changes nothing,
 * and coming back shows it as it is now. `id` null is the new-import form.
 */
export default function ImportPage({ id, job: listed, form, onForm, model, onStarted, onChanged, onCreated, onGone, onClose }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const job = data?.job.id === id ? data.job : listed
  const draft = data?.job.id === id ? data.draft : null

  const load = useCallback(async () => {
    if (!id) return
    try { setData(await importApi(null, id)); setError('') } catch (e) { setError(e.message) }
  }, [id])
  useEffect(() => { load() }, [load])
  const running = job?.status === 'running'
  useEffect(() => { if (!running) return; const t = setInterval(load, 1000); return () => clearInterval(t) }, [running, load])
  // The left menu hears of a change of state as soon as this page does.
  const state = data?.job.id === id ? `${data.job.status} ${data.job.need}` : null
  useEffect(() => { if (state) onChanged() }, [state, onChanged])

  // load() clears the error when it succeeds, so a refusal's reason is set after reading the page again.
  async function act(body, then) {
    setBusy(true); setError(''); setDiscarding(false)
    try { const result = await importApi({ id, ...body }); if (then) then(result); else { await load(); onChanged() } } catch (e) { await load(); setError(e.message) } finally { setBusy(false) }
  }
  const confirming = job?.status === 'needs-you' && job.need === 'confirm'
  const discard = job && !running && (discarding
    ? <><span>Delete this import and its collected pages?</span><button type="button" className="button" onClick={() => setDiscarding(false)}>Keep it</button><button type="button" className="button danger" disabled={busy} onClick={() => act({ action: 'discard' }, onGone)}>Yes, discard</button></>
    : <button type="button" className="button" disabled={busy} onClick={() => setDiscarding(true)}>Discard</button>)
  const decide = (decision) => act({ action: 'decide', decision })
  const stopped = job && ['failed', 'stopped'].includes(job.status)
  // No draft screen: the finished import becomes the system, where problems, gaps and tokens can be seen and fixed.
  const ready = job?.status === 'review' && draft && !draft.outdated && draft.disputes.every((d) => d.choice !== null)
  const creating = useRef(false)
  useEffect(() => { if (ready && !creating.current) { creating.current = true; act({ action: 'createSystem' }, onCreated) } }, [ready]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <main className="import-page" aria-label="Import a system">
      <div className="import-body">
        <div className="import-column">
          <div className="import-title">
            <h2>{id ? `Import: ${job?.name ?? ''}` : 'Import a system'}</h2>
            {job && !(job.status === 'needs-you' && job.need === 'confirm') && <span className={`badge ${job.status === 'failed' ? 'danger' : job.status === 'needs-you' ? 'warn' : ''}`}>{stateOf(job)}</span>}
            {job && !running && !(job.status === 'needs-you' && job.need === 'confirm') && <button type="button" className="icon-btn" onClick={onClose} aria-label="Close" title="Close"><X size={16} /></button>}
          </div>
          {!id && <ImportForm onCancel={onClose} draft={form} onDraft={onForm} model={model} onStart={async (request) => onStarted((await importApi({ action: 'create', ...request })).job)}
            onWorkingCopy={async (request) => onCreated(await repoApi({ action: 'create', ...request }))} />}
          {error && <p className="notice" role="alert">{error}</p>}
          {id && !job && !error && <p className="working"><LoaderCircle size={15} className="spin" /> Opening the import…</p>}
          {job && <>
            {running && <p className="hint">Reload the page and the import carries on: find it under Imports in the left menu. Stopping the app pauses it.</p>}
            {job.error && <p className="notice" role="alert">{job.error}</p>}
            {job.status === 'stopped' && <p className="notice">The import stopped before it finished. What was collected is kept.</p>}
            {job.status === 'needs-you' && job.need === 'confirm' && <ConfirmLinks job={job} busy={busy} before={discard} onConfirm={(kinds) => act({ action: 'confirm', kinds })} />}
            {job.status === 'needs-you' && job.need === 'disputes' && (draft ? <Disputes draft={draft} onDecide={decide} busy={busy} /> : <p className="working"><LoaderCircle size={15} className="spin" /> Loading the disputed values…</p>)}
            {job.status === 'review' && !error && !draft?.outdated && <p className="working"><LoaderCircle size={15} className="spin" /> Creating the system…</p>}
            {job.status === 'review' && draft?.outdated && <p className="notice" role="alert">{draft.outdated}</p>}
            {job.steps.length > 0 && (running || stopped || job.status === 'failed') && <Steps job={job} />}
            <div className="import-actions">
              {running && <button type="button" className="button" disabled={busy} onClick={() => act({ action: 'cancel' })}>Cancel import</button>}
              {stopped && <button type="button" className="button primary" disabled={busy} onClick={() => act({ action: 'retry' })}>Retry</button>}
              {!confirming && discard}
              {job.status === 'review' && error && <button type="button" className="button primary" disabled={busy} onClick={() => act({ action: 'createSystem' }, onCreated)}>Create system</button>}
            </div>
          </>}
        </div>
      </div>
    </main>
  )
}
