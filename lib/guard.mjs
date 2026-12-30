// Who may talk to the local server. Fails closed.
import { timingSafeEqual } from 'node:crypto'

// 3441 is the user's app. Test runs set another port, so they never have to stop it.
export const PORT = Number(process.env.ALCHEMY_PORT) || 3441
export const HOST = `127.0.0.1:${PORT}`
export const ORIGIN = `http://${HOST}`
export const COOKIE = 'alchemy_key'
// The one other name the app answers to: this Mac's Tailscale name and port, set by start.mjs when Tailscale serves the app (phone on the same tailnet only).
export const TAIL = process.env.ALCHEMY_TAIL_HOST || ''
/** The origin a request's Host belongs to (this Mac, or the Tailscale name), or null for any other host. */
export const ownOrigin = (host, tail = TAIL) => (host === HOST ? ORIGIN : tail && host === tail ? `https://${tail}` : null)

const same = (a, b) => {
  const x = Buffer.from(a ?? ''), y = Buffer.from(b ?? '')
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y)
}

/** { allow } | { setKey } | { deny: reason } */
export function check({ key, host, origin, fetchSite, method, cookie, queryKey, tail = TAIL }) {
  if (!key) return { deny: 'no key: start the app with npm start' }
  const own = ownOrigin(host, tail)
  if (!own) return { deny: 'wrong host' }
  if (origin && origin !== own) return { deny: 'wrong origin' }
  if (method !== 'GET' && method !== 'HEAD' && origin !== own) return { deny: 'missing origin' }
  // The start link carries the key, so it works however it was opened (typed, bookmarked, or tapped in another app such as a chat).
  // From another site it gets one bounce first (`bounce`): proxy.js answers with a page that loads the link again, and that second request counts as this site's own.
  if (method === 'GET' && queryKey && same(queryKey, key)) return { setKey: true, bounce: !!fetchSite && !['same-origin', 'none'].includes(fetchSite) }
  if (fetchSite && !['same-origin', 'none'].includes(fetchSite)) {
    // A bookmark or the start command arrives as "none". Anything sent by another site is refused.
    return { deny: 'request from another site' }
  }
  if (same(cookie, key)) return { allow: true }
  return { deny: 'missing or old key' }
}
