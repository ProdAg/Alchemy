import { NextResponse } from 'next/server'
import { check, COOKIE, ownOrigin } from './lib/guard.mjs'

export function proxy(req) {
  const h = req.headers
  const result = check({
    key: process.env.ALCHEMY_KEY, host: h.get('host'), origin: h.get('origin'), fetchSite: h.get('sec-fetch-site'),
    method: req.method, cookie: req.cookies.get(COOKIE)?.value, queryKey: req.nextUrl.searchParams.get('key'),
  })
  if (result.allow) return NextResponse.next()
  if (result.setKey) {
    // A link tapped in another app: a redirect would still count as that app's request, so answer with a page that loads the link again. That request is this site's own.
    if (result.bounce) return new NextResponse(`<!doctype html><meta http-equiv="refresh" content="0;url=/?key=${process.env.ALCHEMY_KEY}"><title>Opening</title>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })
    const res = NextResponse.redirect(new URL('/', ownOrigin(h.get('host'))))
    res.cookies.set(COOKIE, process.env.ALCHEMY_KEY, { httpOnly: true, sameSite: 'strict', path: '/' })
    return res
  }
  return new NextResponse(`Not allowed (${result.deny}). In Terminal, run "npm start" in projects/alchemy-2; it opens the app with a new key.`, {
    status: 403, headers: { 'content-type': 'text/plain; charset=utf-8' },
  })
}
