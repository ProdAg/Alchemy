// What goes in a system's log (log/<id>.json): one entry per saved change or push. Entries are only ever added.
const KIND = { regroup: 'move', delete: 'delete', deletegroup: 'delete', resolve: 'resolve', value: 'edit', name: 'rename', group: 'rename', section: 'rename', move: 'move', add: 'create' }

/** Problems that this change turned from open to fixed. */
export function newlyFixed(before, after) {
  const was = new Set(before.problems.filter((p) => p.fixed).map((p) => p.text))
  return after.problems.filter((p) => p.fixed && !was.has(p.text)).map(({ text, tokens }) => ({ text, tokens }))
}

const words = {
  value: ({ token, theme }) => `Changed ${token}${theme ? ` (${theme})` : ''}`,
  name: ({ token, to }) => `Renamed ${token} to ${to}`,
  group: ({ token, to }) => `Renamed group ${token} to ${to}`,
  section: ({ token, to }) => `Renamed section ${token} to ${to}`,
  move: ({ token, to }) => `Moved ${token} to ${to}`,
  regroup: ({ token, to }) => `Moved ${token} to ${to ? `group ${to}` : 'no group'}`,
  add: ({ token }) => `Created ${token}`,
  resolve: () => 'Marked a problem as fixed',
  delete: ({ token }) => `Deleted ${token}`,
  deletegroup: ({ token }) => `Deleted group ${token}`,
}

/** One line saying what an edit did, for the log and for Undo. */
export const describe = (edit) => (words[edit.field] ?? words.value)({ token: edit.token, to: edit.to, theme: edit.theme })

/** `n` is how many edits exist after this one, so a later "restore to here" can cut the edits list at it. */
export function changeEntry({ edit, from, id, before, after, n, auto }) {
  return {
    at: edit.at, kind: KIND[edit.field] ?? 'edit', n,
    text: `${auto ? 'Fixed automatically: ' : ''}${describe(edit)}`,
    ...(edit.id ? { head: edit.id } : {}),
    ...(auto ? { auto: true } : {}),
    tokens: edit.field === 'group' || edit.field === 'section' || edit.field === 'resolve' || edit.field === 'deletegroup' || edit.field === 'delete' ? [] : [id ?? edit.token],
    ...(edit.field === 'add' ? { to: edit.to } : edit.field === 'group' || edit.field === 'section' || edit.field === 'name' || edit.field === 'resolve' || edit.field === 'deletegroup' ? {} : edit.field === 'delete' ? { from }  : { from, to: edit.to }),
    fixed: newlyFixed(before, after),
  }
}

/** Undo, redo or restore: where the history stands afterwards is `head`. */
export const travelEntry = ({ kind, text, head, n, before, after, at }) => ({ at, kind, n, head, text, tokens: [], fixed: newlyFixed(before, after) })

export const pushEntry = (version, at) => ({ at, kind: 'push', text: `Pushed version ${version}`, tokens: [], fixed: [] })
