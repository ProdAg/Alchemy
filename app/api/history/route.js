import { storeAt } from '../../../lib/store.mjs'
import { EditError } from '../../../lib/edits.mjs'

export const dynamic = 'force-dynamic'

/** Undo, redo, or restore to a log entry (by its place in the log). Only moves where the history stands; nothing is erased. */
export async function POST(req) {
  if (!req.headers.get('content-type')?.startsWith('application/json')) return Response.json({ error: 'JSON only' }, { status: 415 })
  const text = await req.text()
  if (text.length > 1000) return Response.json({ error: 'The request is too large.' }, { status: 413 })
  let body
  try { body = JSON.parse(text) } catch { return Response.json({ error: 'The request could not be read.' }, { status: 400 }) }
  const { systemId, action, index } = body ?? {}
  if (typeof systemId !== 'string' || !['undo', 'redo', 'restore'].includes(action) || (action === 'restore' && !Number.isInteger(index))) return Response.json({ error: 'The request is missing something.' }, { status: 400 })
  try {
    const store = storeAt(process.env.ALCHEMY_STORE || /*turbopackIgnore: true*/ process.cwd())
    const { system } = action === 'restore' ? store.restore(systemId, index) : store[action](systemId)
    return Response.json({ system }, { headers: { 'cache-control': 'no-store' } })
  } catch (e) {
    if (e instanceof EditError) return Response.json({ error: e.message }, { status: 400 })
    console.error(e)
    return Response.json({ error: 'Not changed: the edits file could not be read or written. See Terminal.' }, { status: 500 })
  }
}
