'use client'
import { useEffect, useState } from 'react'

// The accessibility problems found in each component's preview, kept in this browser so the Problems view can list them all.
const key = (id) => `alchemy-a11y:${id}`
export const readA11y = (id) => { try { return JSON.parse(localStorage.getItem(key(id)) || '{}') } catch { return {} } }
/** Records what the last check of a component found; an empty list clears it. */
export function saveA11y(id, name, list) {
  const all = readA11y(id)
  const issues = (list ?? []).slice(0, 20).map((v) => ({ id: String(v.id).slice(0, 60), impact: v.impact ?? 'moderate', help: String(v.help ?? v.id).slice(0, 200), count: v.count ?? v.nodes?.length ?? 1 }))
  if (issues.length) all[name] = { at: Date.now(), issues }; else if (!(name in all)) return; else delete all[name]
  try { localStorage.setItem(key(id), JSON.stringify(all)) } catch {}
  window.dispatchEvent(new Event('alchemy-a11y'))
}
/** { Component: { issues: [{ id, impact, help, count }] } }, kept up to date. */
export function useA11y(id) {
  const [all, setAll] = useState({})
  useEffect(() => { const f = () => setAll(readA11y(id)); f(); window.addEventListener('alchemy-a11y', f); window.addEventListener('storage', f); return () => { window.removeEventListener('alchemy-a11y', f); window.removeEventListener('storage', f) } }, [id])
  return all
}
