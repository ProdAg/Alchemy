'use client'
// Gets the Preview's Local tab ready in the background (Change 22), so opening it is quick. It is patient and cheap:
// it starts a few seconds after a system is shown, waits for idle time, and does only what needs no approval.
//  1. Has the coffee page written (cached by the components' hash, so usually nothing to do). This is one Claude call the first time.
//  2. If this system's Storybook is already running (the user approved it earlier), loads the page once in a hidden frame so the
//     server and browser have it warm. It never starts Storybook: that stays behind the risk screen.
import { useEffect, useState } from 'react'

const post = (body) => fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json())
const idle = (fn) => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 10000 }) : setTimeout(fn, 200))
const done = new Set() // systems already prepared in this browser tab

/** Returns the address of a hidden frame to render while it warms, or null. */
export default function usePreloadPreview(system, previewing) {
  const [src, setSrc] = useState(null)
  const id = system?.repo && (system.components ?? []).length ? system.id : null
  useEffect(() => {
    if (!id || previewing || done.has(id)) return
    let live = true, timer, drop
    const step = async (tries) => {
      if (!live) return
      if (document.hidden && tries < 60) { timer = setTimeout(() => idle(() => step(tries + 1)), 15000); return } // not while the tab is in the background
      const p = await post({ action: 'coffee-page', id }).catch(() => null)
      if (!live || !p || p.state === 'failed' || (!p.state && p.error)) return
      if (p.state === 'writing') { if (tries < 100) timer = setTimeout(() => step(tries + 1), 6000); return }
      done.add(id)
      const run = await post({ action: 'run-status', id, coffee: true }).catch(() => null)
      if (!live || !run || run.state !== 'running' || !run.coffee) return
      setSrc(`http://127.0.0.1:${run.port}${run.coffee}`)
      drop = setTimeout(() => setSrc(null), 20000)
    }
    timer = setTimeout(() => idle(() => step(0)), 6000)
    return () => { live = false; clearTimeout(timer); clearTimeout(drop) }
  }, [id, previewing])
  return previewing ? null : src
}
