'use client'
// Start-up note when Git or Node is missing on this Mac (the installed app does not bundle them). It can be dismissed; it returns on the next start.
import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'

export default function PrereqNotice() {
  const ref = useRef(null)
  const [miss, setMiss] = useState(null)
  useEffect(() => {
    fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'prereqs' }) }).then((r) => r.json()).then((d) => {
      const m = []
      if (!d.git) m.push({ name: 'Git', why: 'Cloning, committing and pushing a design system.', how: <>In Terminal run <code>xcode-select --install</code>, or install it from <a href="https://git-scm.com/download/mac" target="_blank" rel="noopener noreferrer">git-scm.com</a>.</> })
      if (!d.node) m.push({ name: 'Node.js', why: 'Installing and running a repository’s component preview.', how: <>Install the LTS version from <a href="https://nodejs.org" target="_blank" rel="noopener noreferrer">nodejs.org</a>.</> })
      if (m.length) setMiss(m)
    }).catch(() => {})
  }, [])
  useEffect(() => { const d = ref.current; if (miss && d && !d.open) d.showModal(); if (!miss && d?.open) d.close() }, [miss])
  if (!miss) return null
  const close = () => setMiss(null)
  return (
    <dialog ref={ref} className="modal prereq" aria-labelledby="prereq-title" onClose={close} onClick={(e) => { if (e.target === ref.current) close() }}>
      <div className="modal-head"><h2 id="prereq-title">Install {miss.map((x) => x.name).join(' and ')}</h2><button className="icon-btn" onClick={close} aria-label="Close"><X size={16} /></button></div>
      <div className="modal-main">
        <p>Alchemy needs {miss.length > 1 ? 'these' : 'this'} on your Mac. Install, then restart Alchemy.</p>
        {miss.map((x) => <div className="setting" key={x.name}><div><strong>{x.name}</strong><p>{x.why}</p><p className="hint">{x.how}</p></div></div>)}
      </div>
      <div className="modal-foot"><button type="button" className="button" onClick={close}>Not now</button></div>
    </dialog>
  )
}
