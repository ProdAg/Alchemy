// Builds the app, starts it on this Mac only with a new key, and opens it.
// `npm run dev` skips the build and runs a development server instead: changes show on a browser refresh, with no restart.
const DEV = process.argv.includes('--dev')
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:net'
import { PORT, ORIGIN } from '../lib/guard.mjs'

// Phone access: when Tailscale is running, the app also answers to this Mac's Tailscale name on one port (default 8443), served once with
// `tailscale serve --bg --https=8443 http://127.0.0.1:3441`. Only devices on your own tailnet can reach it, and the key is still needed.
let tailHost = ''
try {
  const t = JSON.parse(spawnSync('tailscale', ['status', '--json'], { encoding: 'utf8', timeout: 5000 }).stdout)
  if (t.BackendState === 'Running') tailHost = `${t.Self.DNSName.replace(/\.$/, '')}:${process.env.ALCHEMY_TAIL_PORT || 8443}`
} catch {}

const next = 'node_modules/.bin/next'
// Check the port first, so we never open a key link on someone else's server.
const free = await new Promise((r) => { const s = createServer().once('error', () => r(false)).listen(PORT, '127.0.0.1', () => s.close(() => r(true))) })
if (!free) { console.error(`Port ${PORT} is already in use. Stop the program using it (lsof -nP -iTCP:${PORT}), then run npm start again.`); process.exit(1) }
if (!DEV && spawnSync(next, ['build'], { stdio: 'inherit' }).status !== 0) process.exit(1)
const key = randomBytes(32).toString('hex')
const server = spawn(next, [DEV ? 'dev' : 'start', '-H', '127.0.0.1', '-p', String(PORT)], { stdio: 'inherit', env: { ...process.env, ALCHEMY_KEY: key, ALCHEMY_TAIL_HOST: tailHost, ...(DEV ? { ALCHEMY_DEV: '1' } : {}) } })
server.on('exit', (code) => process.exit(code ?? 0))
// Stopping this script must stop the app too.
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => server.kill(sig))
const url = `${ORIGIN}/?key=${key}`
for (let i = 0; i < 60; i++) {
  await new Promise((r) => setTimeout(r, 500))
  if (server.exitCode !== null) break
  if (await fetch(`${ORIGIN}/`).then(() => true, () => false)) {
    if (!process.env.ALCHEMY_NO_OPEN) spawn('open', [url])
    else console.log(url)
    if (tailHost) console.log(`On your phone (Tailscale on): https://${tailHost}/?key=${key}`)
    break
  }
}
