// Chat state kept in this browser.
const KEY = 'alchemy-2'

/** Add one server event to a chat's last reply. Returns a new chat. */
/** What was said so far, as plain turns the app sends with every message. The conversation lives in the app, not in a tool's own session, so switching AI tool loses nothing. */
export function historyOf(messages, { each = 4000, total = 16000 } = {}) {
  const turns = []
  for (const m of messages ?? []) {
    const text = m.role === 'user' ? String(m.text ?? '') : (m.parts ?? []).filter((p) => p.type === 'text').map((p) => p.text).join('')
    if (text.trim()) turns.push({ role: m.role === 'user' ? 'user' : 'assistant', text: text.length > each ? `${text.slice(0, each)}…` : text })
  }
  let size = 0; const keep = []
  for (const t of turns.reverse()) { size += t.text.length; if (size > total) break; keep.push(t) }
  return keep.reverse()
}

export function apply(chat, e) {
  if (e.type === 'session') return { ...chat, sessionId: e.id }
  const messages = [...chat.messages]
  const last = messages.at(-1)
  const reply = { ...last, parts: [...last.parts] }
  const tail = reply.parts.at(-1)
  if (e.type === 'text') {
    if (tail?.type === 'text') reply.parts[reply.parts.length - 1] = { type: 'text', text: tail.text + e.text }
    else reply.parts.push({ type: 'text', text: e.text })
  } else if (e.type === 'block') {
    if (tail?.type === 'text') reply.parts[reply.parts.length - 1] = { type: 'text', text: tail.text + '\n\n' }
  } else if (e.type === 'tool') reply.parts.push({ type: 'tool', name: e.name, detail: e.detail })
  else if (e.type === 'error') reply.error = e.message
  else if (e.type === 'stopped') reply.stopped = true
  messages[messages.length - 1] = reply
  return { ...chat, messages }
}

const validChat = (c) => c && typeof c.id === 'string' && typeof c.title === 'string' && Array.isArray(c.messages) &&
  c.messages.every((m) => (m?.role === 'user' ? typeof m.text === 'string' : m?.role === 'assistant' && Array.isArray(m.parts)))

export function readSaved(storage) {
  let s = {}
  try { s = JSON.parse(storage.getItem(KEY) ?? '{}') ?? {} } catch {}
  return {
    chats: Array.isArray(s.chats) ? s.chats.filter(validChat) : [],
    model: ['sonnet', 'opus', 'haiku'].includes(s.model) ? s.model : 'sonnet',
  }
}

export function save(storage, { chats, model }) {
  try { storage.setItem(KEY, JSON.stringify({ chats: chats.slice(0, 30), model })) } catch {} // ponytail: full storage drops the save silently; add a warning if long histories matter
}
