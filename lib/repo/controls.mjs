// The controls for a story, built from what Storybook says about it (its `storyPrepared` message), the same description
// Storybook's own Controls panel uses. Storybook's serialiser shortens repeated parts to "_duplicate_[path]" and undefined
// to "_undefined_"; both are resolved here. Everything is treated as untrusted data: only a few plain kinds come out.

const MAX_OPTIONS = 3000
const text = (v, n = 80) => String(v).slice(0, n)

/** Follows "_duplicate_[...]" references (paths from the message root) and turns "_undefined_" into undefined. */
export function deref(root, v, depth = 0) {
  if (typeof v !== 'string' || depth > 6) return v
  if (v === '_undefined_') return undefined
  if (!v.startsWith('_duplicate_')) return v
  let path
  try { path = JSON.parse(v.slice('_duplicate_'.length)) } catch { return undefined }
  if (!Array.isArray(path) || path.length > 20) return undefined
  let at = root
  for (const key of path) { at = at !== null && typeof at === 'object' ? at[key] : undefined; at = deref(root, at, depth + 1); if (at === undefined) return undefined }
  return at
}

const scalar = (x) => typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean'

function optionsOf(root, a, control) {
  let list = deref(root, a.options)
  if (!Array.isArray(list)) { const m = deref(root, a.mapping); list = m && typeof m === 'object' ? Object.keys(m) : null }
  if (!Array.isArray(list)) { const t = deref(root, a.type); const v = t && typeof t === 'object' ? deref(root, t.value) : null; list = t?.name === 'enum' && Array.isArray(v) ? v.map((x) => deref(root, x)) : null }
  if (!Array.isArray(list)) return null
  const labels = control && typeof control === 'object' ? deref(root, control.labels) : null
  const out = list.map((x) => deref(root, x)).filter(scalar).slice(0, MAX_OPTIONS).map((value) => ({ value, label: text(labels && typeof labels === 'object' && labels[value] !== undefined ? labels[value] : value) }))
  return out.length ? out : null
}

/**
 * @param message the parsed Storybook channel message (`{ event: { type: 'storyPrepared', args: [{ id, argTypes, ... }] } }`)
 * @returns { id, argsDriven, controls: [{ name, kind: 'select'|'boolean'|'text'|'number', options?, description }] } or null
 */
export function controlsFromStory(message) {
  const ev = message?.event
  if (ev?.type !== 'storyPrepared') return null
  const prepared = ev.args?.[0]
  if (!prepared || typeof prepared.id !== 'string' || !prepared.argTypes || typeof prepared.argTypes !== 'object') return null
  const sort = deref(message, prepared.parameters?.controls)?.sort
  const out = []
  for (const [name, raw] of Object.entries(prepared.argTypes).slice(0, 400)) {
    const a = deref(message, raw)
    if (!a || typeof a !== 'object' || !/^[\w-]{1,60}$/.test(name)) continue
    const control = deref(message, a.control), table = deref(message, a.table), type = deref(message, a.type)
    if (control === false || (control && typeof control === 'object' && control.disable) || (table && typeof table === 'object' && table.disable)) continue
    const tname = type && typeof type === 'object' ? type.name : typeof type === 'string' ? type : ''
    if (tname === 'function' || /^on[A-Z]/.test(name)) continue
    const ctype = control && typeof control === 'object' ? control.type : ''
    const options = optionsOf(message, a, control)
    const description = typeof deref(message, a.description) === 'string' ? text(deref(message, a.description), 200) : ''
    let kind = null
    if (options && (!ctype || ['select', 'radio', 'inline-radio', 'multi-select', 'check', 'inline-check'].includes(ctype))) kind = 'select'
    else if (ctype === 'boolean' || tname === 'boolean') kind = 'boolean'
    else if (ctype === 'number' || ctype === 'range' || tname === 'number') kind = 'number'
    else if (ctype === 'text' || ctype === 'color' || tname === 'string') kind = 'text'
    if (!kind) continue
    out.push({ name, kind, ...(kind === 'select' ? { options } : {}), description })
  }
  // Properties for the page's own plumbing (aria-*, data-*) go last; the rest keep Storybook's order (or alphabetical if it sorts so).
  const plumbing = (c) => /^(aria|data)-/.test(c.name)
  if (sort === 'alpha') out.sort((x, y) => x.name.localeCompare(y.name))
  // Storybook marks a story that draws fixed examples, ignoring its args (Vibe's Icons story): controls can't change it.
  const argsDriven = deref(message, deref(message, prepared.parameters)?.__isArgsStory) !== false
  return { id: prepared.id, argsDriven, controls: [...out.filter((c) => !plumbing(c)), ...out.filter(plumbing)] }
}

/** The value to send for what the user chose (always the typed value, never text that only looks like one). */
export function valueFor(control, raw) {
  if (raw === '' || raw === undefined) return ''
  if (control.kind === 'boolean') return raw === 'on' ? true : raw === 'off' ? false : ''
  if (control.kind === 'number') { const n = Number(raw); return Number.isFinite(n) ? n : '' }
  if (control.kind === 'select') return control.options.find((o) => String(o.value) === String(raw))?.value ?? ''
  return text(raw, 200).replace(/[\u0000-\u001f]/g, '')
}
