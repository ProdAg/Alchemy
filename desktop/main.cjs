// The installed Mac app (Change 37): a window around the same local server `npm start` runs. It picks a free port and a new key each start, keeps all
// data in the user's Application Support folder, and gives the server the same PATH a Terminal has (an app opened from Finder does not).
const { app, BrowserWindow, Menu, shell, session, dialog } = require('electron')
const { spawn, execFileSync } = require('node:child_process')
const { createServer } = require('node:net')
const { randomBytes } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const appDir = app.getAppPath()
let server = null, win = null, origin = '', openUrl = ''

// A Finder-launched app gets a short PATH: ask the login shell for the real one (Homebrew, nvm, the Claude and Codex commands live there).
function fixPath() {
  const extra = ['/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin', path.join(process.env.HOME || '', '.local/bin'), path.join(process.env.HOME || '', '.npm-global/bin')]
  let shellPath = ''
  try { shellPath = execFileSync(process.env.SHELL || '/bin/zsh', ['-ilc', 'printf "__ALCHEMY_PATH__%s" "$PATH"'], { timeout: 8000, encoding: 'utf8', cwd: require('node:os').tmpdir() }).split('__ALCHEMY_PATH__').pop().trim() } catch {}
  // A PATH entry that is the home folder or one of macOS's protected folders makes every command lookup touch it, and macOS then asks the user for access. Those entries are dropped.
  const home = process.env.HOME || '', guarded = ['Desktop', 'Documents', 'Downloads', 'Music', 'Movies', 'Pictures', 'Library/CloudStorage', 'Library/Mobile Documents'].map((d) => path.join(home, d))
  const safe = (p) => p.toLowerCase() !== home.toLowerCase() && !guarded.some((d) => p.toLowerCase() === d.toLowerCase() || p.toLowerCase().startsWith(d.toLowerCase() + '/'))
  process.env.PATH = [...new Set([...shellPath.split(':'), ...(process.env.PATH || '').split(':'), ...extra].filter(Boolean))].filter(safe).join(':')
  // The home folder is a git repository on some Macs. A git command run anywhere under it (the app's data folder, Claude Code's start-up check) would find it and read every folder in it, which asks for Music, Photos and the rest. Git stops looking before the home folder; a working copy with its own .git below it is unaffected.
  if (home) process.env.GIT_CEILING_DIRECTORIES = home
}

const freePort = () => new Promise((ok, fail) => { const s = createServer(); s.once('error', fail); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)) }) })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

async function startServer() {
  const port = await freePort(), key = randomBytes(32).toString('hex')
  const store = path.join(app.getPath('userData'), 'store'); fs.mkdirSync(store, { recursive: true })
  const logs = path.join(app.getPath('userData'), 'logs'); fs.mkdirSync(logs, { recursive: true })
  const log = fs.openSync(path.join(logs, 'server.log'), 'a')
  const next = path.join(appDir, 'node_modules/next/dist/bin/next')
  server = spawn(process.execPath, [next, 'start', '-H', '127.0.0.1', '-p', String(port)], {
    cwd: appDir, stdio: ['ignore', log, log],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_ENV: 'production', ALCHEMY_KEY: key, ALCHEMY_PORT: String(port), ALCHEMY_DIST: '.next-desktop', ALCHEMY_STORE: store, ALCHEMY_DESKTOP: '1' },
  })
  server.on('exit', (code) => { server = null; if (!app.isQuitting) { dialog.showErrorBox('Alchemy stopped', `The local server stopped (code ${code}). The log is in ${logs}.`); app.quit() } })
  origin = `http://127.0.0.1:${port}`
  for (let i = 0; i < 120; i++) { if (!server) throw new Error('The server did not start.'); if (await fetch(origin).then(() => true, () => false)) return `${origin}/?key=${key}`; await wait(500) }
  throw new Error('The server took too long to start.')
}

function lock(w) {
  const own = (u) => { try { return new URL(u).origin === origin } catch { return false } }
  const web = (u) => { try { return ['https:', 'http:'].includes(new URL(u).protocol) } catch { return false } }
  w.webContents.setWindowOpenHandler(({ url }) => { if (web(url) && !own(url)) shell.openExternal(url); return { action: 'deny' } })
  w.webContents.on('will-navigate', (e, url) => { if (!own(url)) { e.preventDefault(); if (web(url)) shell.openExternal(url) } })
}

async function open() {
  win = new BrowserWindow({ width: 1500, height: 950, minWidth: 900, minHeight: 600, title: 'Alchemy', backgroundColor: '#ffffff', show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false } })
  win.once('ready-to-show', () => { win.maximize(); win.show() }) // fills the screen (not macOS full-screen mode: the menu bar and Dock stay)
  win.on('closed', () => { win = null })
  // The loading page is only a courtesy: if it can't load (the window was closed while another copy of the app was still shutting down), carry on instead of failing.
  await win.loadURL('data:text/html,'+encodeURIComponent('<style>body{display:grid;place-items:center;height:100vh;margin:0;background:#f7f7f5}i{width:28px;height:28px;border:3px solid #ddd;border-top-color:#555;border-radius:50%;animation:s .8s linear infinite}@keyframes s{to{transform:rotate(360deg)}}</style><body><i role="status" aria-label="Loading"></i></body>')).catch(() => {})
  const url = openUrl = await startServer()
  if (!win) return // closed while starting
  lock(win)
  await win.loadURL(url)
}

function menu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' }, { role: 'editMenu' },
    { label: 'View', submenu: [{ label: 'Open in Browser', accelerator: 'CmdOrCtrl+Shift+B', click: () => openUrl && shell.openExternal(openUrl) }, { type: 'separator' }, { role: 'reload' }, { role: 'togglefullscreen' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }])] },
    { role: 'windowMenu' },
  ]))
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus() } })
  app.whenReady().then(async () => {
    fixPath(); menu()
    session.defaultSession.setPermissionRequestHandler((_w, _p, cb) => cb(false))
    try { await open() } catch (e) { dialog.showErrorBox('Alchemy could not start', String(e?.message ?? e)); app.quit(); return }
    if (app.isPackaged) { try { require('electron-updater').autoUpdater.checkForUpdatesAndNotify() } catch {} }
  })
  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', () => { app.isQuitting = true; try { server?.kill('SIGTERM') } catch {} })
  app.on('activate', () => { if (!win && server) open().catch(() => {}) })
}
