'use client'
// Snackbars show above everything, including an open modal window. A modal makes the rest of the page unclickable, so a snackbar outside it
// would be seen but dead: it is placed inside the open modal instead (it is position: fixed, so it looks the same), and in the page when none is open.
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

const topModal = () => { const all = document.querySelectorAll('dialog[open]:modal'); return all.length ? all[all.length - 1] : document.body }

export default function TopLayer({ children }) {
  const [host, setHost] = useState(null)
  useEffect(() => {
    const look = () => setHost((h) => { const t = topModal(); return t === h ? h : t })
    look()
    const mo = new MutationObserver(look)
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] })
    return () => mo.disconnect()
  }, [])
  return host ? createPortal(children, host) : null
}
