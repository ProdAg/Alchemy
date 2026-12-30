// The services the app works with, and whether the user is signed in to each (Change 32). Everything goes through each service's own
// command on this Mac: its "who am I" command gives the status and its own login command signs in (it opens the service's page in the
// browser and the user approves there). The tool keeps the sign-in; the app never sees or stores a password, token or code.
import { execFile, spawn } from 'node:child_process'

const ANSI = /\u001b\[[0-9;]*m/g
const clean = (s) => String(s ?? '').replace(ANSI, '').trim()
const first = (s) => clean(s).split('\n').map((l) => l.trim()).filter(Boolean).pop() ?? ''

/** `parse(out)` returns the account name, or null when not signed in. `login` is the command that signs in. `install`: how to get the tool. */
export const SERVICES = [
  { id: 'claude', group: 'ai', label: 'Claude Code', bin: 'claude', status: ['auth', 'status'], login: ['auth', 'login'],
    parse: (o) => { try { const j = JSON.parse(o); return j.loggedIn ? (j.email || j.authMethod || 'signed in') : null } catch { return null } },
    install: { command: 'curl -fsSL https://claude.ai/install.sh | bash' } },
  { id: 'codex', group: 'ai', label: 'Codex CLI', bin: 'codex', status: ['login', 'status'], login: ['login'], parse: (o) => (/logged in/i.test(o) ? first(o).slice(0, 80) : null), install: { npm: '@openai/codex' } },
  { id: 'github', group: 'github', label: 'GitHub', bin: 'gh', status: ['auth', 'status'], login: ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web', '--scopes', 'repo,read:org,gist,workflow'], scopeLogin: ['auth', 'refresh', '--hostname', 'github.com', '--scopes', 'workflow'], needScope: 'workflow', parse: (o) => /Logged in to github\.com/i.test(o) ? (/account (\S+)/.exec(o)?.[1] ?? 'signed in') : null, install: { command: 'brew install gh' } },
  { id: 'vercel', group: 'hosting', label: 'Vercel', bin: 'vercel', status: ['whoami'], login: ['login'], parse: (o) => first(o).slice(0, 100) || null, install: { npm: 'vercel' } },
  { id: 'netlify', group: 'hosting', label: 'Netlify', bin: 'netlify', status: ['status'], login: ['login'], parse: (o) => /Email:\s*(\S+)/.exec(o)?.[1] ?? null, install: { npm: 'netlify-cli' } },
  { id: 'npm', group: 'npm', label: 'npm', bin: 'npm', status: ['whoami'], login: ['login', '--auth-type=web'], parse: (o) => first(o).slice(0, 100) || null, install: { docs: 'https://nodejs.org' } },
]
export const serviceOf = (id) => SERVICES.find((s) => s.id === id) ?? null

const run = (cmd, args, timeout = 20000) => new Promise((resolve) => execFile(cmd, args, { timeout, maxBuffer: 5e6, env: { ...process.env, CI: '1', NO_COLOR: '1' } }, (e, out, err) => resolve({ code: e ? (typeof e.code === 'number' ? e.code : 1) : 0, missing: e?.code === 'ENOENT', out: clean(out), err: clean(err) })))

/** { id, state: 'connected' | 'out' | 'missing' | 'unchecked', user }. `exec` is replaceable for tests. */
export async function statusOf(id, { exec = run } = {}) {
  const s = serviceOf(id)
  if (!s) return { id, state: 'missing', user: null }
  const r = await exec(s.bin, s.status ?? ['--version'])
  if (r.missing) return { id, state: 'missing', user: null }
  if (!s.status) return r.code === 0 ? { id, state: 'unchecked', user: null } : { id, state: 'missing', user: null }
  const user = r.code === 0 || s.id === 'netlify' ? s.parse(`${r.out}\n${r.err}`.trim()) : (s.id === 'github' ? s.parse(`${r.out}\n${r.err}`) : null)
  if (!user) return { id, state: 'out', user: null }
  // GitHub refuses a push that adds or changes a workflow file unless the sign-in has the workflow permission. An older sign-in may lack it.
  const scopes = s.needScope && /Token scopes:/i.test(`${r.out}\n${r.err}`) ? [...(/Token scopes:\s*(.*)/i.exec(`${r.out}\n${r.err}`)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]) : null
  return { id, state: 'connected', user, ...(scopes && scopes.length && !scopes.includes(s.needScope) ? { scopeMissing: s.needScope } : {}) }
}
export const allStatus = (opts) => Promise.all(SERVICES.map((s) => statusOf(s.id, opts)))

// ---- Sign in ----
const HOSTS = /^https:\/\/([a-z0-9-]+\.)*(vercel\.com|github\.com|netlify\.com|npmjs\.com|claude\.ai|claude\.com|anthropic\.com|openai\.com|chatgpt\.com|google\.com|googleusercontent\.com)(\/|$)/i
const URL_AT = /https:\/\/[^\s"'<>]+/g
const logins = (globalThis.__alchemyLogins ??= new Map())

export function cancelLogin(id) { try { logins.get(id)?.kill() } catch {} logins.delete(id) }

/** Start the service's own login. Resolves with the page and code it shows (only pages of known hosts are offered), or { started } when it opens the browser quietly, or { error }. */
export function startLogin(id, { spawnFn = spawn, wait = 6000, scope = false } = {}) {
  const s = serviceOf(id)
  if (!s) return Promise.resolve({ error: 'Unknown service.' })
  cancelLogin(id)
  return new Promise((resolve) => {
    let child, text = '', done = false
    const end = (v) => { if (!done) { done = true; clearTimeout(timer); resolve(v) } }
    const offer = () => { const url = [...clean(text).matchAll(URL_AT)].map((m) => m[0].replace(/[).,]+$/, '')).find((u) => HOSTS.test(u)); return { url: url ?? null, code: /\b([A-Z0-9]{4}-[A-Z0-9]{4,5})\b/.exec(text)?.[1] ?? null } }
    try { child = spawnFn(s.bin, scope && s.scopeLogin ? s.scopeLogin : s.login, { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, NO_COLOR: '1' } }) } catch { return resolve({ error: `${s.label} isn’t installed.` }) }
    logins.set(id, child)
    const take = (b) => { text = (text + b).slice(-4000); const o = offer(); if (o.url && (o.code || !/code/i.test(text))) end({ started: true, ...o }) }
    child.stdout?.on('data', take); child.stderr?.on('data', take)
    child.stdin?.on('error', () => {})
    child.on('error', (e) => end({ error: e.code === 'ENOENT' ? `${s.label} isn’t installed.` : 'Couldn’t start the sign-in.' }))
    child.on('exit', (code) => { if (logins.get(id) === child) logins.delete(id); end(code === 0 ? { started: true, url: null, code: null, done: true } : { error: `${s.label} stopped: ${clean(text).split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 200) || `exit ${code}`}. In Terminal run: ${s.bin} ${s.login.join(' ')}` }) })
    const timer = setTimeout(() => end({ started: true, ...offer() }), wait) // some tools open the browser and print nothing
  })
}

export async function installService(id, { exec = run } = {}) {
  const s = serviceOf(id)
  if (!s?.install?.npm) return { ok: false, error: 'This one is installed from its own page or command.' }
  const r = await exec('npm', ['install', '-g', s.install.npm], 300000)
  return r.code === 0 ? { ok: true } : { ok: false, error: r.err.split('\n').find((l) => /err/i.test(l))?.slice(0, 200) || `The install failed. In Terminal run: npm install -g ${s.install.npm}` }
}

/** Make git use GitHub's sign-in from `gh` for pushes. This changes git's settings on this Mac (the user's global config). */
export async function setupGit({ exec = run } = {}) {
  const r = await exec('gh', ['auth', 'setup-git'])
  return r.code === 0 ? { ok: true } : { ok: false, error: (r.err || r.out || 'It failed.').slice(0, 200) }
}

// ---- Disconnect: the app stops using a service. The user's sign-in in the tool itself is left as it is. ----
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const rootDir = () => process.env.ALCHEMY_STORE || /*turbopackIgnore: true*/ process.cwd()
const offFile = (root) => join(root, 'raw', 'disconnected.json')
export const disconnectedIds = (root = rootDir()) => { try { const l = JSON.parse(readFileSync(offFile(root), 'utf8')); return Array.isArray(l) ? l.filter((x) => serviceOf(x)) : [] } catch { return [] } }
export function setDisconnected(id, on, root = rootDir()) {
  if (!serviceOf(id)) throw new Error('Unknown service.')
  const next = new Set(disconnectedIds(root)); on ? next.add(id) : next.delete(id)
  mkdirSync(join(root, 'raw'), { recursive: true }); writeFileSync(offFile(root), JSON.stringify([...next]))
}
/** Throws (with a message the sign-in window recognises) when the user disconnected this service from the app. */
export function assertConnected(id, root = rootDir()) {
  if (disconnectedIds(root).includes(id)) throw new Error(`Disconnected from the app: ${id}. Connect it in Settings.`)
}

// ---- GitHub for pushes: git itself holds this setting, so it is remembered across sessions without the app storing anything. ----
const ghHelper = /gh auth git-credential/
export async function gitUsesGh({ exec = run } = {}) {
  const r = await exec('git', ['config', '--global', '--get-all', 'credential.https://github.com.helper'])
  return r.code === 0 && ghHelper.test(r.out)
}
/** On: `gh auth setup-git`. Off: take out only the entries that point at `gh`, leaving any other helper the user has. */
export async function setGitUse(on, { exec = run } = {}) {
  if (on) return setupGit({ exec })
  for (const host of ['github.com', 'gist.github.com']) await exec('git', ['config', '--global', '--unset-all', `credential.https://${host}.helper`, '^$|gh auth git-credential'])
  return { ok: !(await gitUsesGh({ exec })) }
}
