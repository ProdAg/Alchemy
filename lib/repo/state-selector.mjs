// Change 36 (E12): how a prop value or a state like Disabled shows on the component's own element. The preview is asked for the element's classes and attributes
// with nothing held, and again with the state held; what was added is the selector that style rules for that state use (`.button.primary`, `[disabled]`).

const OK_VALUE = /^[\w .:#%/-]{0,60}$/

/** { suffix } such as '.primary[disabled]', or { error }. `def` and `cur` are { classes: [], attrs: {} } read from the element. */
export function stateSuffix(def, cur) {
  if (!def || !cur) return { error: 'The preview did not say how this state looks in the code.' }
  const out = []
  for (const c of cur.classes ?? []) if (!(def.classes ?? []).includes(c)) { if (!/^[A-Za-z_][\w-]*$/.test(c)) return { error: 'A class this state adds has a name that cannot be used here.' }; out.push(`.${c}`) }
  for (const [k, v] of Object.entries(cur.attrs ?? {})) {
    if ((def.attrs ?? {})[k] === v) continue
    if (!/^[A-Za-z][\w-]*$/.test(k)) continue
    if (v === '' || v === 'true' && /^(disabled|checked|selected|hidden|open|required|readonly)$/i.test(k)) { out.push(`[${k}]`); continue }
    if (!OK_VALUE.test(v)) return { error: 'An attribute this state sets has a value that cannot be used here.' }
    out.push(`[${k}="${v}"]`)
  }
  return out.length ? { suffix: out.join('') } : { error: 'This state changes nothing on the component’s own element, so it cannot be written as a style rule.' }
}

export const SUFFIX = /^(\.[A-Za-z_][\w-]*|\[[A-Za-z][\w-]*(="[\w .:#%/-]*")?\])+$/
