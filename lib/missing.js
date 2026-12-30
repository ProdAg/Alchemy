'use client'
import { useEffect, useState } from 'react'
import { missingParts } from './view.mjs'

/** What the system is missing (see missingParts), with its icon library read from the server. */
export function useMissing(system) {
  const [icons, setIcons] = useState(null)
  const id = system?.id
  useEffect(() => {
    if (!id) return
    let live = true
    fetch('/api/icons', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'list', id }) })
      .then((r) => r.json()).then((d) => { if (live) setIcons(Array.isArray(d.icons) ? d.icons : null) }, () => {})
    return () => { live = false }
  }, [id])
  return system ? missingParts(system, icons) : []
}
