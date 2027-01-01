// Changes chat proposes. They are only data: nothing is saved until the user applies them, and each then goes through the same save as a drawer edit.
export const MAX_CHANGES = 100
const FIELDS = ['value', 'name', 'group', 'section', 'add', 'delete', 'deletegroup', 'move', 'regroup', 'order']
// What a token made here can be (the same list as the New token button).
export const ADD_TYPES = ['dimension', 'number', 'fontWeight', 'fontFamily', 'color', 'duration']
const NO_VALUE = ['delete', 'deletegroup']

/** The text of an `alchemy-edit` block as a list of changes, or why it can't be used. */
export function parseProposal(text) {
  let list
  try { list = JSON.parse(text) } catch { return { error: 'This list of changes could not be read.' } }
  if (!Array.isArray(list) || !list.length) return { error: 'This list of changes could not be read.' }
  if (list.length > MAX_CHANGES) return { error: `This holds ${list.length} changes; ${MAX_CHANGES} is the most for one card. Ask for them in smaller sets.` }
  const changes = []
  for (const c of list) {
    const text = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max
    const bare = c && NO_VALUE.includes(c.field)
    if (!c || !FIELDS.includes(c.field) || !text(c.target, 200) || (!bare && !text(c.value, 500)) || (bare && c.value != null && typeof c.value !== 'string')
      || (c.theme != null && !(c.field === 'value' && text(c.theme, 60))) || (c.field === 'add' ? !ADD_TYPES.includes(c.type) || [c.group, c.section].some((v) => v != null && !text(v, 100)) : c.type != null || c.group != null || c.section != null)) return { error: 'This list of changes could not be read.' }
    // Only these parts are kept: a change can't name a system or anything else.
    changes.push({ field: c.field, target: c.target, value: bare ? '' : c.value, ...(c.theme ? { theme: c.theme } : {}), ...(c.field === 'add' ? { type: c.type, ...(c.group ? { group: c.group } : {}), ...(c.section ? { section: c.section } : {}) } : {}) })
  }
  return { changes }
}

export const asEdit = (c) => ({ tokenId: c.target, field: c.field, value: c.value, theme: c.theme ?? null, ...(c.type ? { type: c.type } : {}), ...(c.field === 'add' ? { hand: true, ...(c.group ? { group: c.group } : {}), ...(c.section ? { section: c.section } : {}) } : {}) })

export const describe = (c) => ({ value: c.theme ? `Value in ${c.theme}` : 'Value', name: 'Token name', group: 'Group name', section: 'Section heading', add: `New ${c.type} token`, delete: 'Delete token', deletegroup: 'Delete group and its tokens', move: 'Move to section', regroup: 'Move to group', order: 'Place in its group' })[c.field]

/** Deletes have no value to show. */
export const hasValue = (c) => !NO_VALUE.includes(c.field)
