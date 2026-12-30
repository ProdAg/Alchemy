'use client'
import { useCallback, useEffect, useState } from 'react'

/**
 * The width of a drawer on the right, changed by dragging its left edge (or with the arrow keys on the handle) and remembered on this Mac.
 * `width` is null until it has been changed: the stylesheet's default applies. `handle(current)` gives the props for the handle element,
 * `now(handleElement)` reads the drawer's width in pixels when a drag starts.
 */
export function useResize(key, { min = 280, max = () => window.innerWidth - 700 } = {}) {
  const [width, setWidth] = useState(null)
  useEffect(() => { const v = Number(localStorage.getItem(key)); if (v >= min) setWidth(v) }, [key, min])
  const fit = useCallback((n) => Math.round(Math.max(min, Math.min(Math.max(min, max()), n))), [min, max])
  const save = (n) => { setWidth(n); try { localStorage.setItem(key, String(n)) } catch {} }
  const handle = (now, fallback = 400) => ({
    role: 'separator', 'aria-orientation': 'vertical', 'aria-label': 'Resize', tabIndex: 0, 'aria-valuenow': Math.round(width ?? fallback), 'aria-valuemin': min,
    onPointerDown: (e) => {
      e.preventDefault()
      const el = e.currentTarget, x0 = e.clientX, w0 = now(el) || fallback
      el.setPointerCapture?.(e.pointerId)
      document.body.style.userSelect = 'none'
      const move = (ev) => setWidth(fit(w0 + (x0 - ev.clientX)))
      const up = (ev) => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); document.body.style.userSelect = ''; save(fit(w0 + (x0 - ev.clientX))) }
      el.addEventListener('pointermove', move); el.addEventListener('pointerup', up)
    },
    onKeyDown: (e) => { const d = { ArrowLeft: 30, ArrowRight: -30 }[e.key]; if (d) { e.preventDefault(); save(fit((width ?? fallback) + d)) } },
  })
  return { width, handle }
}
