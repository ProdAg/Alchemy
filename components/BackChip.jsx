'use client'
import { Undo2, X } from 'lucide-react'

/** Floating chip after a link moved the view: Back returns to where the link was followed, the cross just removes it. */
export default function BackChip({ onBack, onDismiss }) {
  return (
    <div className="back-chip" role="group" aria-label="Return to where you were">
      <button type="button" className="back-go" onClick={onBack}><Undo2 size={16} aria-hidden="true" /><span>Back</span></button>
      <button type="button" className="back-x" onClick={onDismiss} aria-label="Dismiss"><X size={16} /></button>
    </div>
  )
}
