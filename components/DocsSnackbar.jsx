import { LoaderCircle } from 'lucide-react'
import TopLayer from './TopLayer'

/** Progress of the documentation being written. No close button: it goes when the work ends. The app stays usable. */
export default function DocsSnackbar({ state, lifted }) {
  return (
    <TopLayer>
    <div className={`toast snackbar${lifted ? ' lifted' : ''}`} role="status" aria-live="polite">
      <LoaderCircle size={18} className="spin" aria-hidden="true" />
      <div className="toast-text"><strong>Writing the documentation…</strong><span>{state.done} of {state.total} pages</span></div>
    </div>
    </TopLayer>
  )
}
