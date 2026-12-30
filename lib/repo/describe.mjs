// A plain-language starting message for a commit, worked out from what changed (the user edits it).
const VAR = /^([+-])\s*--([\w-]+)\s*:\s*(.+?);?\s*$/
const MAX = 72
const base = (p) => String(p).split('/').pop()
const short = (v) => v.length > 24 ? `${v.slice(0, 23)}…` : v

export function describeChanges(files, diff) {
  const added = new Map(), removed = new Map(), withTokens = new Set()
  let file = ''
  for (const line of String(diff ?? '').split('\n')) {
    if (line.startsWith('+++ ')) { file = line.slice(4).replace(/^b\//, ''); continue }
    if (line.startsWith('--- ')) continue
    const m = VAR.exec(line)
    if (!m) continue
    ;(m[1] === '+' ? added : removed).set(m[2], m[3].trim())
    withTokens.add(file)
  }
  const changed = [], renamed = []
  for (const [name, value] of added) if (removed.has(name)) { if (removed.get(name) !== value) changed.push([name, value]); added.delete(name); removed.delete(name) }
  // A removed and an added name with the same value is a rename.
  for (const [from, value] of [...removed]) {
    const to = [...added].find(([, v]) => v === value)
    if (to) { renamed.push([from, to[0]]); removed.delete(from); added.delete(to[0]) }
  }
  const other = (files ?? []).filter((f) => !withTokens.has(f.path) && !/(^|\/)\.alchemy\//.test(f.path))
  const names = (list) => list.map((x) => (Array.isArray(x) ? x[0] : x))
  const make = (compact) => {
    const parts = []
    const verb = (v, list, one) => { if (!list.length) return; parts.push(list.length === 1 ? one : compact || list.length > 3 ? `${v} ${list.length} tokens` : `${v} ${names(list).join(', ')}`) }
    verb('Rename', renamed, `Rename ${renamed[0]?.[0]} to ${renamed[0]?.[1]}`)
    verb('Change', changed, `Change ${changed[0]?.[0]} to ${short(changed[0]?.[1] ?? '')}`)
    verb('Add', [...added], `Add ${[...added.keys()][0]}`)
    verb('Remove', [...removed], `Remove ${[...removed.keys()][0]}`)
    if (other.length === 1) { const f = other[0]; parts.push(`${/D/.test(f.state) ? 'Delete' : /[?A]/.test(f.state) ? 'Add' : 'Update'} ${base(f.path)}`) }
    else if (other.length > 1) parts.push(`Update ${other.length} files`)
    const text = parts.map((x, i) => i ? x.charAt(0).toLowerCase() + x.slice(1) : x).join('; ')
    return text.charAt(0).toUpperCase() + text.slice(1)
  }
  const full = make(false)
  return full.length <= MAX ? full : make(true)
}
