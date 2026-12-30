'use client'
// Live edits (Change 33): in the Build tab of a saved component a style change is written to the code as soon as it is checked, with no Apply step.
import { useEffect, useState } from 'react'
let on = false
export const setLive = (v) => { on = !!v; if (typeof window !== 'undefined') window.dispatchEvent(new Event('alchemy-live')) }
export function useLive() {
  const [v, setV] = useState(on)
  useEffect(() => { const f = () => setV(on); window.addEventListener('alchemy-live', f); f(); return () => window.removeEventListener('alchemy-live', f) }, [])
  return v
}
