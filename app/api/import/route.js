import * as jobs from '../../../lib/import/jobs.mjs'

export const dynamic = 'force-dynamic'
const root = () => process.env.ALCHEMY_STORE || /*turbopackIgnore: true*/ process.cwd()
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

function failure(e) {
  if (e instanceof jobs.ImportError) return reply({ error: e.message, field: e.field }, 400)
  console.error(e)
  return reply({ error: 'The import could not do that. See Terminal.' }, 500)
}

/** The list of imports, or with `id` one import with its draft. */
export async function GET(req) {
  try {
    const id = new URL(req.url).searchParams.get('id')
    return reply(id ? jobs.view(root(), id) : { jobs: jobs.list(root()) })
  } catch (e) { return failure(e) }
}

export async function POST(req) {
  if (!req.headers.get('content-type')?.startsWith('application/json')) return reply({ error: 'JSON only' }, 415)
  const text = await req.text()
  if (text.length > 20000) return reply({ error: 'The request is too large.' }, 413)
  let body
  try { body = JSON.parse(text) } catch { return reply({ error: 'The request could not be read.' }, 400) }
  try {
    const { action, id } = body ?? {}
    if (action === 'create') return reply({ job: await jobs.create(root(), body) })
    if (typeof id !== 'string') return reply({ error: 'The request is missing something.' }, 400)
    if (action === 'confirm') return reply({ job: jobs.confirm(root(), id, body.kinds) })
    if (action === 'decide') return reply({ job: jobs.decide(root(), id, body.decision) })
    if (action === 'cancel') return reply({ job: jobs.cancel(root(), id) })
    if (action === 'retry') return reply({ job: jobs.retry(root(), id) })
    if (action === 'discard') { jobs.discard(root(), id); return reply({ discarded: true }) }
    if (action === 'createSystem') return reply(jobs.createSystem(root(), id))
    return reply({ error: 'The request is missing something.' }, 400)
  } catch (e) { return failure(e) }
}
