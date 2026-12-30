// Signing in to Vercel from the app, through the Vercel command (`vercel login`). The command opens Vercel's own sign-in page; the person approves there.
// The command keeps the sign-in on this Mac. The app never sees or stores a token.
import { execFile, spawn } from 'node:child_process'

const run = (cmd, args, timeout = 30000) => new Promise((resolve, reject) => execFile(cmd, args, { timeout, maxBuffer: 5e6, env: { ...process.env, CI: '1' } }, (e, out, err) => e ? reject(Object.assign(e, { stdout: out, stderr: err })) : resolve(String(out))))

/** { installed, user }: the Vercel command is installed, and who it is signed in as (null when nobody). */
export async function vercelStatus({ exec = run } = {}) {
  try { return { installed: true, user: String(await exec('vercel', ['whoami'])).trim().split('\n').pop().slice(0, 100) || null } }
  catch (e) { return { installed: e.code !== 'ENOENT', user: null } }
}

export async function installVercel({ exec = run } = {}) {
  try { await exec('npm', ['install', '-g', 'vercel'], 300000); return { ok: true } } catch (e) { return { ok: false, error: String(e.stderr || e.message).split('\n').find((l) => /err/i.test(l))?.slice(0, 200) || 'The install failed. In Terminal run: npm install -g vercel' } }
}

const URL_AT = /https:\/\/vercel\.com\/[^\s"'<>]+/
const login = (globalThis.__alchemyVercelLogin ??= { child: null })

/** Start `vercel login`; resolves with the page to open and the code to confirm there. */
export function startLogin({ spawnFn = spawn, wait = 15000 } = {}) {
  cancelLogin()
  return new Promise((resolve) => {
    let child, text = '', done = false
    const end = (v) => { if (!done) { done = true; clearTimeout(timer); resolve(v) } }
    try { child = spawnFn('vercel', ['login'], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, BROWSER: 'none' } }) } catch { return resolve({ error: 'The Vercel command isn’t installed.' }) }
    login.child = child
    const take = (b) => { text = (text + b).slice(-4000); const m = URL_AT.exec(text); if (m) end({ url: m[0].replace(/[).,]+$/, ''), code: /\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/.exec(text)?.[1] ?? null }) }
    child.stdout?.on('data', take); child.stderr?.on('data', take)
    child.on('error', (e) => end({ error: e.code === 'ENOENT' ? 'The Vercel command isn’t installed.' : 'Couldn’t start the sign-in.' }))
    child.on('exit', () => { if (login.child === child) login.child = null; end({ error: 'Vercel didn’t offer a sign-in page. In Terminal run: vercel login' }) })
    const timer = setTimeout(() => { cancelLogin(); end({ error: 'Vercel didn’t offer a sign-in page. In Terminal run: vercel login' }) }, wait)
  })
}
export function cancelLogin() { try { login.child?.kill() } catch {} login.child = null }

const NAME = /^[a-z0-9][a-z0-9-]{0,98}$/
/** Whether <name>.vercel.app is free: Vercel answers an unused address with a "deployment not found" page. */
export async function nameFree(name, { fetchFn = fetch } = {}) {
  if (!NAME.test(name ?? '')) return { free: false, reason: 'Use lower-case letters, digits and dashes.' }
  try {
    const r = await fetchFn(`https://${name}.vercel.app/`, { redirect: 'manual', signal: AbortSignal.timeout(8000) })
    const free = r.status === 404 && r.headers.get('x-vercel-error') === 'DEPLOYMENT_NOT_FOUND'
    return free ? { free: true } : { free: false, reason: 'That address is taken, unless it is yours from an earlier publish.' }
  } catch { return { free: null, reason: 'Couldn’t check the address.' } }
}

/** A project name to start from: the system's name, plus -registry. */
export const suggestName = (system) => `${String(system ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'design-system'}-registry`
