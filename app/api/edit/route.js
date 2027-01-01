import { storeAt } from '../../../lib/store.mjs'
import { EditError } from '../../../lib/edits.mjs'
import { MAX_CHANGES } from '../../../lib/proposals.mjs'

export const dynamic = 'force-dynamic'

export async function POST(req) {
  if (!req.headers.get('content-type')?.startsWith('application/json')) return Response.json({ error: 'JSON only' }, { status: 415 })
  const text = await req.text()
  // Moving a group sends the ids of every token in it, so those two kinds of change may be larger.
  if (text.length > 600000) return Response.json({ error: 'That request is too large.' }, { status: 413 })
  let body
  try { body = JSON.parse(text) } catch { return Response.json({ error: 'The request could not be read.' }, { status: 400 }) }
  const bulk = ['groupmove', 'sectionorder'].includes(body?.field)
  if (text.length > 100000 && !bulk) return Response.json({ error: 'That request is too large.' }, { status: 413 })
  const store = storeAt(process.env.ALCHEMY_STORE || /*turbopackIgnore: true*/ process.cwd())
  // `check` only describes what changes would do. It writes nothing.
  if (body && body.check !== undefined) {
    const ok = typeof body.systemId === 'string' && Array.isArray(body.check) && body.check.length <= MAX_CHANGES && body.check.every((c) => ['tokenId', 'field', 'value'].every((k) => typeof c?.[k] === 'string' && c[k].length <= 500))
    if (!ok) return Response.json({ error: 'The request is missing something.' }, { status: 400 })
    try { return Response.json({ rows: store.check(body.systemId, body.check) }, { headers: { 'cache-control': 'no-store' } }) } catch (e) {
      if (e instanceof EditError) return Response.json({ error: e.message }, { status: 400 })
      console.error(e)
      return Response.json({ error: 'These changes could not be checked. See Terminal.' }, { status: 500 })
    }
  }
  if (typeof body?.value === 'string' && body.value.length > (bulk ? 500000 : 500)) return Response.json({ error: 'That value is too long.' }, { status: 413 })
  const strings = ['systemId', 'tokenId', 'field', 'value'].every((k) => typeof body?.[k] === 'string')
  // A token or group name is short; a sections order names no token at all.
  if (strings && body.tokenId.length > 500) return Response.json({ error: 'That name is too long.' }, { status: 413 })
  if (strings && body.field === 'sectionorder') body.tokenId = ''
  if (!strings || (body.theme != null && typeof body.theme !== 'string')) return Response.json({ error: 'The request is missing something.' }, { status: 400 })
  try {
    const { system, tokenId } = store.save(body)
    return Response.json({ system, tokenId }, { headers: { 'cache-control': 'no-store' } })
  } catch (e) {
    if (e instanceof EditError) return Response.json({ error: e.message }, { status: 400 })
    console.error(e)
    return Response.json({ error: 'Not saved: the edits file could not be read or written. See Terminal.' }, { status: 500 })
  }
}
