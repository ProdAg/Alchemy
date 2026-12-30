// Runs a script the AI wrote, where it can reach nothing: an empty page in a throwaway browser.
// It gets copies of the captures as `input` and can only hand back data. Proof: sandbox.test.mjs.
// A page, not Node's `vm`: `vm` is not a security boundary.
import { launchChromium } from '../browser.mjs'

export class ScriptError extends Error {}

// Several layers, so one failing doesn't open the network.
export const LAUNCH = {
  // Everything, including this Mac's own addresses, goes to a proxy that isn't there.
  proxy: { server: 'http://127.0.0.1:9', bypass: '<-loopback>' },
  args: [
    '--host-resolver-rules=MAP * ~NOTFOUND',
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
    '--webrtc-ip-handling-policy=disable_non_proxied_udp',
    '--dns-prefetch-disable',
    '--js-flags=--max-old-space-size=512',
  ],
}
const PAGE = '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' \'unsafe-eval\'; webrtc \'block\'"><title>sandbox</title>'

/** `code` is the body of an async function with one argument, `input`, and must return JSON data. */
export async function runScript(code, input, { timeoutMs = 60000, maxOutput = 4e6 } = {}) {
  const browser = await launchChromium(LAUNCH)
  let timer
  try {
    const context = await browser.newContext({ offline: true, acceptDownloads: false, serviceWorkers: 'block' })
    await context.route('**/*', (r) => r.abort())
    await context.routeWebSocket(/.*/, (ws) => ws.close())
    // No script may open more pages.
    const page = await context.newPage()
    context.on('page', (p) => p.close().catch(() => {}))
    await page.setContent(PAGE)
    const work = page.evaluate(async ({ code, input, maxOutput }) => {
      try {
        const fn = new (Object.getPrototypeOf(async () => {}).constructor)('input', code)
        const text = JSON.stringify(await fn(input))
        if (text === undefined) return { error: 'The script returned nothing.' }
        return text.length > maxOutput ? { error: 'The script returned too much data.' } : { text }
      } catch (e) { return { error: String(e?.stack || e).slice(0, 2000) } }
    }, { code, input, maxOutput })
    work.catch(() => {})
    // A timeout inside the page can't stop an endless loop, so the whole browser is closed.
    const late = new Promise((_, no) => { timer = setTimeout(() => no(new ScriptError('The script took too long and was stopped.')), timeoutMs) })
    const out = await Promise.race([work, late])
    // The script shares the page with the code above, so what comes back is checked again here.
    if (typeof out?.error === 'string') throw new ScriptError(out.error.slice(0, 2000))
    if (typeof out?.text !== 'string' || out.text.length > maxOutput) throw new ScriptError('The script returned too much data, or nothing readable.')
    try { return JSON.parse(out.text) } catch { throw new ScriptError('The script returned unreadable data.') }
  } catch (e) {
    if (e instanceof ScriptError) throw e
    throw new ScriptError(`The script stopped the page: ${String(e.message).split('\n')[0]}`)
  } finally {
    clearTimeout(timer)
    await browser.close().catch(() => {})
  }
}
