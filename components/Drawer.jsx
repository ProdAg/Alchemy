'use client'
import { useState } from 'react'
import { createPortal } from 'react-dom'

// Right-hand drawers hang from the right edge of the screen, not of the pane they were opened from, and the one opened last is on top.
// They are drawn in the page body: a pane is a size container, which would otherwise hold a fixed drawer inside the pane.
let top = 40
export const nextLayer = () => ++top

export default function Drawer({ width, nav, children }) {
  const [z] = useState(nextLayer)
  if (typeof document === 'undefined') return null
  return createPortal(<div className={`drawer-layer${nav ? ' has-nav' : ''}`} style={{ zIndex: z, ...(width ? { '--drawer': `${width}px` } : {}) }}>{children}</div>, document.body)
}
