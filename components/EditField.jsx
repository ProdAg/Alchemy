'use client'
import { useEffect, useRef, useState } from 'react'

/** Saves on Enter or on leaving the field. Escape puts the old text back. A refused edit keeps what was typed. */
export default function EditField({ label, value, error, failedText, onSave, multiline, placeholder }) {
  // Long values such as shadows wrap onto more lines; Enter still saves.
  const Tag = multiline ? 'textarea' : 'input'
  const [draft, setDraft] = useState(failedText ?? value)
  const [saving, setSaving] = useState(false)
  const cancelled = useRef(false)
  useEffect(() => { setDraft(failedText ?? value) }, [value, failedText])

  async function commit() {
    if (cancelled.current) { cancelled.current = false; return }
    // Unchanged text clears an earlier refusal without sending anything.
    if (draft.trim() === value) { setDraft(value); if (error) onSave(null); return }
    setSaving(true)
    await onSave(draft)
    setSaving(false)
  }
  return (
    <span className="edit">
      <Tag {...(multiline ? { rows: 1 } : {})} aria-label={label} placeholder={placeholder} value={draft} spellCheck={false} autoComplete="off" readOnly={saving} aria-invalid={!!error} aria-busy={saving}
        onChange={(e) => setDraft(e.target.value.replace(/[\r\n]+/g, ' '))} onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.blur() }
          if (e.key === 'Escape' && (draft !== value || error)) {
            // First Escape cancels the edit; the drawer stays open.
            e.preventDefault(); e.stopPropagation(); cancelled.current = true; setDraft(value); if (error) onSave(null); e.currentTarget.blur()
          }
        }} />
      {error && <span className="edit-error" role="alert">Not saved. {error}</span>}
    </span>
  )
}
