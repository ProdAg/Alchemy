'use client'
import { useEffect, useState } from 'react'
import { Check, Circle, LoaderCircle, X } from 'lucide-react'
import { label } from './label'
import { ART, artFor } from './art'

const ICONS = { done: [Check, 'Done'], running: [LoaderCircle, 'In progress'], waiting: [Circle, 'Waiting'], failed: [X, 'Failed'] }
const QUIET_MS = 20000
const duration = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} seconds` : `${Math.floor(s / 60)} min ${s % 60} s` }

/** The steps still to come. Script tries aren't known in advance, so they appear as they happen. */
function upcoming(job) {
  if (job.status !== 'running') return []
  if (job.phase !== 'run') return []
  const sources = job.sources.filter((s) => ['system', 'none', 'repo'].includes(s.kind))
  const have = new Set(job.steps.map((s) => s.key))
  const list = sources.flatMap((s) => (s.failed ? [] : [
    [`collect-${s.id}`, `${s.kind === 'repo' ? 'Downloading the repository' : 'Collecting pages'}: ${label(s.url)}`], [`look-${s.id}`, `Looking at what was collected: ${label(s.url)}`], [`approach-${s.id}`, `Choosing an approach, running any script and checking values: ${label(s.url)}`],
  ]))
  if (sources.length > 1) list.push(['combine', 'Combining the sources'])
  list.push(['prepare', 'Preparing the review'])
  return list.filter(([key]) => !have.has(key)).map(([key, title]) => ({ key, label: title, state: 'waiting' }))
}

/** Progress as one spinner: the step now running and "Step n of N". Finished steps are not listed. A failed step stays, so the cause is visible. */
export default function Steps({ job }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { if (job.status !== 'running') return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [job.status])
  const all = [...job.steps, ...upcoming(job)]
  const shown = all.filter((s) => s.state === 'running' || s.state === 'failed')
  // Between two steps nothing is running yet: show the next one as starting.
  if (!shown.length && job.status === 'running') { const next = all.find((s) => s.state === 'waiting'); if (next) shown.push({ ...next, state: 'running' }) }
  // A stopped import with no failed step still shows where it got to.
  if (!shown.length && job.status !== 'running' && job.steps.length) shown.push(job.steps.at(-1))
  if (!shown.length) return null
  return (
    <div className="steps" role="group" aria-label="Progress">
      {shown.map((s) => {
        const [Icon, word] = ICONS[s.state]
        const art = s.state === 'running' ? artFor(s.key) : null
        return (
          <div key={s.key}>
          {art && <div className="stage-art" aria-hidden="true" data-art={art} dangerouslySetInnerHTML={{ __html: ART[art] }} />}
          <div className={`step step-${s.state}`}>
            <div>
              <p className="step-count">{s.state === 'failed' ? 'Failed' : 'Step'} {all.findIndex((x) => x.key === s.key) + 1} of {all.length}</p>
              <p className="step-label">{s.label}<span className="sr">: {word}</span></p>
              {s.text && <p className="step-text">{s.text}</p>}
              {/* Only the newest line is announced, so a screen reader isn't flooded. */}
              {s.note && <p className="step-note" aria-live={s.state === 'running' ? 'polite' : undefined}>{s.note}</p>}
              {s.state === 'running' && now - s.updatedAt > QUIET_MS && <p className="step-note">Still working: {duration(now - s.startedAt)}.</p>}
              {s.state === 'running' && <div className="bar-anim" aria-hidden="true"><span /></div>}
            </div>
            {s.state !== 'running' && <Icon size={16} aria-hidden="true" />}
          </div>
          </div>
        )
      })}
    </div>
  )
}
