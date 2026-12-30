// Reads a published registry's index so the Publish tab can show what is live. Runs on the server: the browser may not read other sites.
// Only public https addresses: a name that points at this Mac or a private network is refused, and redirects are not followed.
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { EditError } from '../edits.mjs'

const privateIp = (ip) => /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|::1$|::$|f[cd][0-9a-f]{2}:|fe80:)/i.test(ip) || /^::ffff:(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(ip)

export async function checkRegistry(address, { fetcher = fetch, resolve = (h) => lookup(h, { all: true }) } = {}) {
  let url
  try { url = new URL(String(address).trim().replace(/\/+$/, '') + '/registry.json') } catch { throw new EditError('Enter the registry address, starting with https://') }
  if (url.protocol !== 'https:' || url.username || url.password) throw new EditError('The address must start with https:// and have no sign-in details.')
  const addrs = isIP(url.hostname) ? [{ address: url.hostname }] : await Promise.resolve(resolve(url.hostname)).catch(() => { throw new EditError('That address could not be found. Check the spelling.') })
  if (!addrs.length || addrs.some((a) => privateIp(a.address))) throw new EditError('Only public addresses can be checked.')
  let r
  try { r = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(8000), headers: { accept: 'application/json' }, cache: 'no-store' }) } catch { throw new EditError('The address did not answer. Check it, and that the project has deployed.') }
  if (!r.ok) throw new EditError(`The address answered ${r.status}. It should end in /r and serve registry.json.`)
  const text = await r.text()
  if (text.length > 2_000_000) throw new EditError('That file is too large to be a registry index.')
  let j
  try { j = JSON.parse(text) } catch { throw new EditError('The address answered, but not with a registry index.') }
  if (!Array.isArray(j?.items)) throw new EditError('The address answered, but not with a registry index.')
  return { items: j.items.length, version: typeof j.meta?.version === 'string' ? j.meta.version.slice(0, 40) : null, builtAt: typeof j.meta?.builtAt === 'string' ? j.meta.builtAt : null }
}
