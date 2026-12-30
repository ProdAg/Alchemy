import { storeAt } from '../../../lib/store.mjs'
import { EditError } from '../../../lib/edits.mjs'
import { folderPlan, eraseFolder } from '../../../lib/repo/erase.mjs'
import { runs } from '../../../lib/repo/run.mjs'

export const dynamic = 'force-dynamic'

/** Without `confirm`, only says what deleting would erase. With it, erases the app's data and, when nothing would be lost, the working copy folder. */
export async function POST(req) {
  if (!req.headers.get('content-type')?.startsWith('application/json')) return Response.json({ error: 'JSON only' }, { status: 415 })
  const text = await req.text()
  if (text.length > 1000) return Response.json({ error: 'The request is too large.' }, { status: 413 })
  let body
  try { body = JSON.parse(text) } catch { return Response.json({ error: 'The request could not be read.' }, { status: 400 }) }
  if (typeof body?.systemId !== 'string') return Response.json({ error: 'The request is missing something.' }, { status: 400 })
  try {
    const root = process.env.ALCHEMY_STORE || /*turbopackIgnore: true*/ process.cwd()
    const store = storeAt(root)
    const about = store.deletion(body.systemId)
    const dir = store.readImport(body.systemId).repo?.dir ?? null
    if (body.confirm === true) {
      // A running preview holds files open and would write them back.
      for (const run of [body.systemId, `${body.systemId}~published`]) { try { await runs({ root }).stop(run) } catch {} }
      const folder = await eraseFolder(dir, { root })
      store.remove(body.systemId)
      return Response.json({ ...about, deleted: true, folder: { dir: folder.dir, erased: !!folder.erased, why: folder.why, kb: folder.kb } }, { headers: { 'cache-control': 'no-store' } })
    }
    const folder = await folderPlan(dir, { root })
    return Response.json({ ...about, deleted: false, folder: { dir: folder.dir, erased: false, canErase: folder.canErase, why: folder.why, kb: folder.kb } }, { headers: { 'cache-control': 'no-store' } })
  } catch (e) {
    if (e instanceof EditError) return Response.json({ error: e.message }, { status: 400 })
    console.error(e)
    return Response.json({ error: 'The system was not deleted. See Terminal.' }, { status: 500 })
  }
}
