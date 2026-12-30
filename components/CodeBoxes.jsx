'use client'
// A one-time code shown one character to a box, like the boxes where it is typed in (Change 32), with a Copy button. The dash stays between the groups.
import { useState } from 'react'
import { Copy, Check } from 'lucide-react'

export default function CodeBoxes({ code }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try { await navigator.clipboard.writeText(String(code)); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch {}
  }
  return (
    <span className="code-boxes">
      <span role="img" aria-label={`Code ${String(code).split('').join(' ')}`} className="code-row">
        {String(code).split('').map((c, i) => (c === '-' ? <span key={i} className="code-dash" aria-hidden="true">-</span> : <span key={i} className="code-box" aria-hidden="true">{c}</span>))}
      </span>
      <button type="button" className="button code-copy" onClick={copy}>{copied ? <><Check size={13} aria-hidden="true" /> Copied</> : <><Copy size={13} aria-hidden="true" /> Copy</>}</button>
    </span>
  )
}
