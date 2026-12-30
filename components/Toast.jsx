import { useState } from 'react'
import TopLayer from './TopLayer'
import { needsOf, askSignIn } from '../lib/needs'
import { X, Check, ExternalLink } from 'lucide-react'

const NAME = { github: 'GitHub', storybook: 'Storybook', npm: 'npm' }
const say = (s) => s.state === 'done' ? (s.result?.same ? 'already up to date' : s.result?.url ? `published, ${s.result.url}` : s.result?.done ? `published ${s.result.done.length}${s.result.skipped?.length ? `, ${s.result.skipped.length} already there` : ''}` : 'done') : s.state === 'failed' ? `failed. ${s.error ?? ''}` : 'not run'

/** Stays until the user dismisses it: no timer, and clicking elsewhere or pressing Escape leaves it. */
export default function Toast({ toast, onDismiss, onRetry }) {
  const [otp, setOtp] = useState('')
  const steps = toast.commit?.steps ?? []
  const need = toast.commit?.error ? needsOf(toast.commit.error) : null // a sign-in problem gets its fix right here
  const retryable = steps[0]?.state === 'done' && steps.some((s) => s.state === 'failed' || s.state === 'waiting')
  return (
    <TopLayer>
    <div className="toast" role="status">
      <Check size={18} aria-hidden="true" />
      <div className="toast-text">
        {toast.published ? <>
          <strong>Registry published</strong>
          <span>{toast.name}: {toast.items} items from {toast.branch}.</span>
          <a href={toast.address} target="_blank" rel="noopener noreferrer">Open the registry page <ExternalLink size={13} aria-hidden="true" /></a>
        </> : toast.built ? <>
          <strong>{toast.rebuilt ? 'Packages rebuilt' : 'Packages built'}</strong>
          <span>{toast.name}: {toast.rebuilt ? 'the preview shows your changes.' : 'the preview is ready.'}</span>
        </> : toast.commit ? <>
          <strong>{toast.commit.pushed ? 'Pushed' : 'Committed, not pushed'}</strong>
          <span>{toast.name}: branch {toast.commit.branch}.{toast.commit.error ? ` ${toast.commit.error}` : ''}</span>
          {need && <button type="button" className="button" onClick={() => askSignIn(need)}>Fix GitHub sign-in</button>}
          {steps.length > 1 && <ul className="steps">{steps.map((s) => <li key={s.id}><strong>{NAME[s.id]}</strong>: {say(s)}</li>)}</ul>}
          {retryable && <span className="row-actions">{/one-time/.test(steps.map((s) => s.error).join(' ')) && <input className="version" inputMode="numeric" maxLength={8} aria-label="One-time code" placeholder="Code" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} />}<button type="button" className="button" onClick={() => onRetry?.(otp)}>Try the rest</button></span>}
          {toast.commit.pushed && toast.commit.pullRequest && <a href={toast.commit.pullRequest} target="_blank" rel="noopener noreferrer">Open a pull request <ExternalLink size={13} aria-hidden="true" /></a>}
        </> : <>
          <strong>Pushed to code</strong>
          <span>{toast.name}: version {toast.version}, {toast.included} tokens{toast.omitted ? ` (${toast.omitted} left out)` : ''}.</span>
          <a href={`/export/${toast.systemId}`} target="_blank" rel="noopener">View export <ExternalLink size={13} aria-hidden="true" /></a>
        </>}
      </div>
      <button type="button" className="icon-btn" onClick={onDismiss} aria-label="Dismiss notification"><X size={15} /></button>
    </div>
    </TopLayer>
  )
}
