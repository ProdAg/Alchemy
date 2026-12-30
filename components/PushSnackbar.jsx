'use client'
import { useEffect, useRef, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import TopLayer from './TopLayer'

const LABEL = { github: 'Pushing to GitHub', storybook: 'Publishing Storybook', npm: 'Publishing to npm' }
const call = (body) => fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json())

/** Shown while a push runs: no close button, the app stays usable. Only Cancel ends it early. Reports to onFinished when the push ends. */
export default function PushSnackbar({ push, onFinished }) {
  const [cancelling, setCancelling] = useState(false)
  const [steps, setSteps] = useState([])
  const done = useRef(onFinished)
  done.current = onFinished
  useEffect(() => {
    let stop = false
    const tick = async () => {
      let s
      try { s = await call({ action: 'push-status', id: push.systemId }) } catch { return }
      if (stop) return
      if (s.steps) setSteps(s.steps)
      if (s.state === 'done' || s.state === 'failed') done.current({ ...(s.result ?? {}), branch: s.result?.branch ?? s.branch, steps: s.steps })
      else if (s.state === 'none') done.current({ error: 'The push stopped. Try Commit and push again.', branch: push.branch })
    }
    const t = setInterval(tick, 1500)
    return () => { stop = true; clearInterval(t) }
  }, [push.systemId, push.branch])
  return (
    <TopLayer>
    <div className="toast snackbar" role="status" aria-live="polite">
      <LoaderCircle size={18} className="spin" aria-hidden="true" />
      <div className="toast-text">
        <strong>{cancelling ? 'Cancelling…' : `${LABEL[(steps.find((x) => x.state === 'running') ?? { id: 'github' }).id]}…`}</strong>
        <span>{push.name}: branch {push.branch}. You can keep working.</span>
      </div>
      <button type="button" className="button" disabled={cancelling || steps.some((x) => x.id !== 'github' && x.state === 'running')} onClick={() => { setCancelling(true); call({ action: 'push-cancel', id: push.systemId }) }}>Cancel</button>
    </div>
    </TopLayer>
  )
}
