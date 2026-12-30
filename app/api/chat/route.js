import { join } from 'node:path'
import { run, prompt } from '../../../lib/chat.mjs'
import { storeAt } from '../../../lib/store.mjs'

export const dynamic = 'force-dynamic'
const MAX = 20000
let busy = 0

export async function POST(req) {
  if (!req.headers.get('content-type')?.startsWith('application/json')) return new Response('JSON only', { status: 415 })
  const body = await req.json().catch(() => null)
  const message = typeof body?.message === 'string' ? body.message.trim() : ''
  if (!message || message.length > MAX) return new Response(`Message must be 1 to ${MAX} characters`, { status: 400 })
  if (busy >= 2) return new Response('Two replies are already running. Stop one or wait.', { status: 429 })

  const enc = new TextEncoder()
  // A working copy's component files are copied (secrets removed) into chat's folder, so chat can read the code it proposes to change.
  const store = storeAt(process.env.ALCHEMY_STORE || /*turbopackIgnore: true*/ process.cwd())
  try { if (typeof body.system === 'string' && store.isRepo(body.system)) store.repo.snapshot(body.system) } catch { /* chat still works from system.json */ }
  let cancel = () => {}
  let open = true
  let running = true
  busy++
  const release = () => { if (running) { running = false; busy-- } }
  const stream = new ReadableStream({
    start(controller) {
      const send = (e) => open && controller.enqueue(enc.encode(JSON.stringify(e) + '\n'))
      const close = () => { if (open) { open = false; controller.close() } }
      try {
        cancel = run({
          cwd: join(process.env.ALCHEMY_STORE || /*turbopackIgnore: true*/ process.cwd(), 'data'), model: body.model, // no tool-side session: the conversation is sent with each message, so any AI tool continues it
          
          text: prompt({ message, system: body.system, token: body.token, design: body.design, a11y: body.a11y, history: body.history }),
          onEvent: (e) => { if (e === null) { release(); close() } else send(e) },
        })
      } catch (e) {
        send({ type: 'error', message: e.message })
        release()
        close()
      }
    },
    cancel() { open = false; cancel(); release() },
  })
  return new Response(stream, { headers: { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' } })
}
