import { storeAt } from '../../../lib/store.mjs'
import { EditError } from '../../../lib/edits.mjs'

export const dynamic = 'force-dynamic'

/** Without `confirm`, only describes what a push would do. Nothing is written until the user confirms that summary. */
export async function POST(req) {
  if (!req.headers.get('content-type')?.startsWith('application/json')) return Response.json({ error: 'JSON only' }, { status: 415 })
  const text = await req.text()
  if (text.length > 1000) return Response.json({ error: 'The request is too large.' }, { status: 413 })
  let body
  try { body = JSON.parse(text) } catch { return Response.json({ error: 'The request could not be read.' }, { status: 400 }) }
  if (typeof body?.systemId !== 'string' || (body.confirm === true && typeof body.fingerprint !== 'string')) return Response.json({ error: 'The request is missing something.' }, { status: 400 })
  try {
    const store = storeAt(process.env.ALCHEMY_STORE || /*turbopackIgnore: true*/ process.cwd())
    const summary = body.confirm === true ? store.push(body.systemId, body.fingerprint, body.options) : store.preview(body.systemId, body.options)
    return Response.json({ summary, pushed: body.confirm === true }, { headers: { 'cache-control': 'no-store' } })
  } catch (e) {
    if (e instanceof EditError) return Response.json({ error: e.message }, { status: 400 })
    console.error(e)
    return Response.json({ error: `Nothing was pushed. ${e.message}` }, { status: 500 })
  }
}
