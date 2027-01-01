// Runs a working copy's own Storybook on this Mac, after the user approved a risk screen (Change 16, stage 2).
// Only the app runs it, never the AI. Install scripts are off. It listens on 127.0.0.1 only.
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createServer } from 'node:net'
import { statfsSync, existsSync, readFileSync, writeFileSync, mkdirSync, appendFileSync, statSync, openSync, readSync, closeSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { shellHtml } from './shell.mjs'
import { snapshotOf, overridesCss, keepEdits, keptEdits, cssOfEdits, reapplyKept, basesOf } from './overrides.mjs'
import { buildsNeeded, importedPackages, ownPackages, inputsOf, signature, writtenSince, sourceOf } from './builds.mjs'

const LIFECYCLE = ['preinstall', 'install', 'postinstall', 'prepare']
const WAIT_START = 240000
const json = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null } }
const tracked = (dir, glob) => execFileSync('git', ['-C', dir, 'ls-files', '-z', '--', glob], { maxBuffer: 5e7 }).toString().split('\0').filter(Boolean)

/** The package that has the Storybook. Several packages may depend on it; the one holding the configuration (.storybook/main.*) is the one to run. */
export function findStorybook(dir) {
  const files = tracked(dir, '*package.json').filter((f) => !/node_modules/.test(f) && /(^|\/)package\.json$/.test(f)).sort((a, b) => a.split('/').length - b.split('/').length).slice(0, 60)
  const configured = new Set(tracked(dir, '*.storybook/main.*').filter((f) => /(^|\/)\.storybook\/main\.[cm]?[jt]s$/.test(f)).map((f) => f.replace(/\.storybook\/.*$/, '').replace(/\/$/, '')))
  const ordered = [...files.filter((f) => configured.has(dirname(f) === '.' ? '' : dirname(f))), ...files.filter((f) => !configured.has(dirname(f) === '.' ? '' : dirname(f)))]
  for (const f of ordered) {
    const pkg = json(join(dir, f))
    const deps = { ...pkg?.dependencies, ...pkg?.devDependencies }
    const script = Object.values(pkg?.scripts ?? {}).find((s) => /storybook\s+dev|start-storybook/.test(String(s)))
    if (script || Object.keys(deps).some((d) => d === 'storybook' || d === '@storybook/react' || d === '@storybook/core-server')) return { pkgDir: dirname(f) === '.' ? '' : dirname(f), pkgFile: f }
  }
  return null
}

function manager(dir) {
  const root = json(join(dir, 'package.json'))
  const named = String(root?.packageManager ?? '').match(/^(yarn|pnpm|npm)@(\d+)/)
  const lock = existsSync(join(dir, 'pnpm-lock.yaml')) ? 'pnpm' : existsSync(join(dir, 'yarn.lock')) ? 'yarn' : existsSync(join(dir, 'package-lock.json')) ? 'npm' : null
  const name = lock ?? named?.[1] ?? 'npm'
  const berry = name === 'yarn' && (existsSync(join(dir, '.yarnrc.yml')) || Number(named?.[2] ?? 1) >= 2)
  return { name, berry, locked: !!lock }
}

/** The install command as a list (never a shell string). Scripts are off by flag and by environment. */
export function installCommand(pm) {
  if (pm.name === 'npm') return pm.locked ? ['npm', 'ci', '--ignore-scripts'] : ['npm', 'install', '--ignore-scripts']
  if (pm.name === 'pnpm') return ['pnpm', 'install', ...(pm.locked ? ['--frozen-lockfile'] : []), '--ignore-scripts']
  return pm.berry ? ['yarn', 'install', ...(pm.locked ? ['--immutable'] : [])] : ['yarn', 'install', ...(pm.locked ? ['--frozen-lockfile'] : []), '--ignore-scripts']
}
/** The same install without the "lockfile must match" rule, for a lockfile that no longer matches package.json (a renamed scope, an edited package). */
export const looseCommand = (pm) => installCommand({ ...pm, locked: false })
export const staleLock = (log) => /ERR_PNPM_OUTDATED_LOCKFILE|lockfile needs to be updated|YN0028|npm ci can only install packages when your package\.json and package-lock\.json/i.test(log)
/**
 * pnpm and yarn are often not installed on a Mac. Node ships Corepack, which fetches the package manager the first time it is used,
 * so a missing one is run as `corepack pnpm ...` instead of failing with "spawn pnpm ENOENT". npm always comes with Node.
 */
export const onPath = (cmd, path = process.env.PATH ?? '') => path.split(':').some((d) => d && existsSync(join(d, cmd)))
export const viaCorepack = (cmd, args, has = onPath) => (cmd !== 'npm' && !has(cmd) && has('corepack') ? ['corepack', cmd, ...args] : [cmd, ...args])
const SCRIPTS_OFF = { npm_config_ignore_scripts: 'true', YARN_ENABLE_SCRIPTS: 'false', YARN_IGNORE_SCRIPTS: 'true', npm_config_fund: 'false', npm_config_audit: 'false' }
const baseEnv = () => ({ ...Object.fromEntries(['HOME', 'PATH', 'USER', 'TMPDIR', 'LANG'].filter((k) => process.env[k]).map((k) => [k, process.env[k]])), COREPACK_ENABLE_DOWNLOAD_PROMPT: '0' })

/** A folder holding real `pnpm`/`yarn` commands made by Corepack, put first on PATH, so build scripts that call `pnpm ...` themselves work when it was never installed. */
function shimEnv(folder, name) {
  if (name === 'npm' || onPath(name) || !onPath('corepack')) return {}
  try {
    const bin = join(folder, 'bin'); mkdirSync(bin, { recursive: true })
    if (!existsSync(join(bin, name))) execFileSync('corepack', ['enable', '--install-directory', bin, name], { timeout: 20000, env: { ...baseEnv() } })
    return { PATH: `${bin}:${process.env.PATH ?? ''}` }
  } catch { return {} }
}
const binOf = (dir, pkgDir) => [join(dir, pkgDir, 'node_modules/.bin/storybook'), join(dir, 'node_modules/.bin/storybook')].find(existsSync) ?? null

const NEED = 3 * 1e9 // an install of a large monorepo plus its build
const freeBytes = (dir) => { try { const s = statfsSync(dir); return s.bavail * s.bsize } catch { return null } }
const gb = (n) => `${(n / 1e9).toFixed(1)} GB`
/** The reason a command failed, from the end of its output: the last line that names an error. */
export const reasonFrom = (log) => {
  if (/ENOSPC|No space left/i.test(log)) return 'The disk is full.'
  const line = log.split('\n').reverse().find((l) => /^\s*(\S*error\S*\s|npm ERR!|Error:|.*ETIMEDOUT|.*EACCES)/i.test(l.replace(/\u001b\[[0-9;]*m/g, '')))
  return line ? line.replace(/\u001b\[[0-9;]*m/g, '').trim().slice(0, 200) : null
}

/** Folders where installs and builds often fail: a space in the path, or a folder a cloud service may sync (Desktop and Documents are iCloud's on many Macs). */
export const placeOf = (dir) => /Google ?Drive|Dropbox|OneDrive|Mobile Documents|iCloud|\/(Desktop|Documents)(\/|$)/i.test(dir) ? 'synced' : /\s/.test(dir) ? 'space' : null

export { buildsNeeded }

/** What will run, from the files alone. `hash` identifies this exact screen, so approval can't cover a different one. */
export function screen(dir) {
  const found = findStorybook(dir)
  if (!found) return { found: false }
  const pm = manager(dir)
  const installed = !!binOf(dir, found.pkgDir)
  const pkgs = new Set(['package.json', found.pkgFile])
  const lifecycle = []
  for (const f of [...pkgs, ...tracked(dir, '*package.json').filter((x) => !/node_modules/.test(x)).slice(0, 80)]) {
    const p = json(join(dir, f))
    for (const k of LIFECYCLE) if (p?.scripts?.[k] && !lifecycle.some((l) => l.file === f && l.script === k)) lifecycle.push({ file: f, script: k, command: String(p.scripts[k]).slice(0, 200) })
  }
  const lock = ['yarn.lock', 'package-lock.json', 'pnpm-lock.yaml'].map((f) => join(dir, f)).find(existsSync)
  const lockText = lock ? readFileSync(lock, 'utf8') : ''
  const packages = !lock ? null : lock.endsWith('package-lock.json') ? Object.keys(json(lock)?.packages ?? {}).length : (lockText.match(/^["']?[@\w][^\n]*:\s*$/gm) ?? []).length
  const config = tracked(dir, '.storybook/*').concat(found.pkgDir ? tracked(dir, `${found.pkgDir}/.storybook/*`) : []).slice(0, 20)
  const body = {
    found: true, pm: pm.name, place: placeOf(dir), setup: lifecycle.filter((l) => l.file === 'package.json').map(({ script, command }) => ({ script, command })), package: found.pkgDir || '.', installed, locked: pm.locked,
    install: installed ? null : viaCorepack(...[installCommand(pm)[0], installCommand(pm).slice(1)]).join(' '),
    builds: buildsNeeded(dir, found.pkgDir), start: `node lib/repo/own-server.mjs <Storybook folder> <free port> (the app’s preview server, 127.0.0.1 only, using the repository’s own Vite and Storybook settings); the repository’s own storybook dev is used instead if that cannot start`, packages, lifecycle, config,
  }
  // Free space changes by the minute, so it is shown but is not part of what is approved.
  return { ...body, free: freeBytes(dir), need: installed ? 0 : NEED, hash: createHash('sha1').update(JSON.stringify(body)).digest('hex') }
}

const OWN_SERVER = join(process.cwd(), 'lib/repo/own-server.mjs') // the app always runs from its own folder
const freePort = () => new Promise((ok, no) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)) }); s.on('error', no) })
/** A recorded process number can be reused by something else after a restart: only a process that is still Storybook is ever stopped for being left over. */
const isStorybook = (pid) => { try { return /storybook|own-server\.mjs/i.test(execFileSync('ps', ['-p', String(pid), '-o', 'command='], { timeout: 3000 }).toString()) } catch { return false } }
const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
// One list for the whole server process, even if this file is loaded twice (development reloads).
const procs = (globalThis.__alchemyRuns ??= new Map()) // id -> { child, stopping }
if (!globalThis.__alchemyRunsExit) {
  globalThis.__alchemyRunsExit = true
  // Closing the app stops what it started.
  process.on('exit', () => { for (const { child } of procs.values()) if (child?.pid) try { process.kill(-child.pid, 'SIGTERM') } catch {} })
}

export function runs({ root, minFree = NEED }) {
  const dirOf = (id) => join(root, 'raw/repos', id)
  const stateFile = (id) => join(dirOf(id), 'run.json')
  const logFile = (id) => join(dirOf(id), 'run.log')
  /** Which server draws the stories: the app's own (default) or the repository's Storybook (chosen, or after the own one failed). */
  const engineOf = (id) => (json(join(dirOf(id), 'engine.json'))?.engine === 'storybook' ? 'storybook' : 'own')
  const save = (id, s) => { mkdirSync(dirOf(id), { recursive: true }); writeFileSync(stateFile(id), JSON.stringify({ ...s, at: new Date().toISOString() })) }
  const tail = (id, n = 1500) => {
    try { const size = statSync(logFile(id)).size, fd = openSync(logFile(id), 'r'), b = Buffer.alloc(Math.min(n, size)); readSync(fd, b, 0, b.length, size - b.length); closeSync(fd); return b.toString() } catch { return '' }
  }
  function status(id) {
    const s = json(stateFile(id))
    if (!s) return { state: 'off' }
    // A Storybook this app didn't start (the app was restarted or killed since) is never adopted: it keeps the packages, links and
    // settings it saw when it started, so after a rename or an install it serves nothing, and the preview would say "no stories".
    if (['installing', 'starting', 'running'].includes(s.state) && !procs.has(id)) {
      const mine = s.pid && alive(s.pid) && isStorybook(s.pid)
      if (mine) for (const sig of ['SIGTERM', 'SIGKILL']) try { process.kill(-s.pid, sig) } catch { try { process.kill(s.pid, sig) } catch {} }
      save(id, { state: 'stopped' })
      return { state: 'stopped', note: mine ? 'A preview left running by an earlier session was stopped. Set it up again to start a fresh one.' : 'It ended before it finished (the app may have restarted, or the process crashed).', log: mine ? '' : tail(id) }
    }
    // A preview started by an older app version has an older helper page: bring it up to date (the page reloads once).
    if (s.state === 'running' && typeof s.shell === 'string' && s.shell.startsWith('/@fs/')) {
      try { const file = decodeURI(s.shell.slice(4)), html = shellHtml(); if (file.endsWith('/.alchemy/preview/index.html') && readFileSync(file, 'utf8') !== html) writeFileSync(file, html) } catch {}
    }
    return { rebuilding: rebuilding.get(id)?.name ?? null, rebuildError: rebuilding.get(id)?.error ?? null, building: s.building, state: s.state, step: s.step, port: s.port, shell: s.shell, error: s.error, log: ['installing', 'starting', 'failed'].includes(s.state) ? tidyLog(tail(id, 30000)).slice(-1500) : '' }
  }
  // What each own package was built from (the signature of its style and data files) and which of those files the build writes itself.
  const builtFile = (id) => join(dirOf(id), 'built.json')
  const recordBuild = (id, dir, p, startedAt, error = null) => {
    try {
      const built = json(builtFile(id)) ?? {}, files = inputsOf(dir, p.dir)
      const generated = writtenSince(dir, files, startedAt).map((file) => ({ file, source: sourceOf(dir, p, file) }))
      // Files the build writes itself are left out of the signature: an edit to one is lost on the next build, so it must not cause one.
      built[p.name] = { sig: signature(dir, files.filter((x) => !generated.some((g) => g.file === x))), at: Date.now(), command: p.build, dir: p.dir, generated: generated.map((g) => ({ ...g, vars: snapshotOf(dir, g.file) })), ...(error ? { error } : {}) }
      mkdirSync(dirOf(id), { recursive: true }); writeFileSync(builtFile(id), JSON.stringify(built))
    } catch {}
  }
  const generatedOf = (id) => Object.values(json(builtFile(id)) ?? {}).flatMap((b) => (b.generated ?? []).map((g) => ({ ...g, pkg: b.dir })))
  const rebuilding = (globalThis.__alchemyRebuilds ??= new Map()) // id -> { name, error }
  /**
   * While the preview runs: a package built from style or data files (the tokens) whose files changed since it was built is built again,
   * so the preview shows the edit. Only builds the user already approved for this preview (the same package scripts). A package seen for the
   * first time is taken as up to date. A failed build is not retried until the files change again.
   */
  const scanCache = new Map(), lastCheck = new Map()
  async function refresh({ id, dir, every = 10000 }) {
    if (rebuilding.get(id)?.name || !json(join(dirOf(id), 'approved.json')) || json(stateFile(id))?.state !== 'running') return
    // Checking every package's files takes about a second on a big system; polls arrive every 1.5 s from each open page, so at most one check per 10 s.
    if (Date.now() - (lastCheck.get(id) ?? 0) < every) return
    lastCheck.set(id, Date.now())
    const found = findStorybook(dir)
    if (!found) return
    const pm = manager(dir), built = json(builtFile(id)) ?? {}
    // Only packages the preview imports by name are read from their build; one nobody imports (its source is read by relative path) needs no rebuild after an edit.
    const all = ownPackages(dir, found.pkgDir)
    // The import scan reads every file the preview reaches: too slow for each 1.5 s status poll, and imports rarely change; kept for a minute.
    const hit = scanCache.get(dir), used = hit && Date.now() - hit.at < 60000 ? hit.used : importedPackages(dir, found.pkgDir, all)
    if (!hit || hit.used !== used) scanCache.set(dir, { at: Date.now(), used })
    const pkgs = all.filter((p) => p.build && used.has(p.name))
    const stale = []
    for (const p of pkgs) {
      const gen = new Set((built[p.name]?.generated ?? []).map((g) => g.file))
      const sig = signature(dir, inputsOf(dir, p.dir).filter((x) => !gen.has(x)))
      if (!built[p.name]) recordBuild(id, dir, p, Date.now() + 1e9) // first sight: up to date, nothing written by us
      else if (built[p.name].sig !== sig) stale.push(p)
    }
    if (!stale.length) return
    const shim = shimEnv(dirOf(id), pm.name)
    keepEdits(dir, generatedOf(id)) // edits to generated files are remembered first: the build writes those files anew
    building.add(dir)
    try {
    for (const p of stale) {
      rebuilding.set(id, { name: p.name })
      const t0 = Date.now(), handle = {}
      const [cmd, ...args] = viaCorepack(pm.name, ['run', 'build'])
      const r = await exec(id, handle, cmd, args, join(dir, p.dir), { ...baseEnv(), ...shim })
      recordBuild(id, dir, p, t0, r.code === 0 ? null : (reasonFrom(tail(id, 6000)) || `The build failed (exit ${r.code}).`).slice(0, 200))
      reapplyKept(dir) // and put back after it
      if (r.code !== 0) { rebuilding.set(id, { name: null, error: `${p.name}: ${(json(builtFile(id))?.[p.name]?.error) ?? 'build failed'}` }); return }
    }
    rebuilding.delete(id)
    } finally { building.delete(dir) }
  }
  const busy = () => [...procs.keys()][0] ?? null
  /** Writes the inspector's page into the working copy (again each time, so a newer app version is always used) and returns its address on Storybook's server. */
  function shellFor(dir) {
    mkdirSync(join(dir, '.alchemy/preview'), { recursive: true })
    // Not when unchanged: Storybook's server reloads every open page on any write to a watched file.
    const file = join(dir, '.alchemy/preview/index.html'), html = shellHtml()
    try { if (readFileSync(file, 'utf8') === html) return `/@fs${encodeURI(file)}` } catch {}
    writeFileSync(file, html)
    return `/@fs${encodeURI(join(dir, '.alchemy/preview/index.html'))}`
  }

  async function stop(id, { user = true } = {}) {
    const entry = procs.get(id), s = json(stateFile(id))
    const pid = entry?.child.pid ?? (s?.pid && alive(s.pid) ? s.pid : null)
    entry && (entry.stopping = true)
    if (pid) { try { process.kill(-pid, 'SIGTERM') } catch { try { process.kill(pid, 'SIGTERM') } catch {} } setTimeout(() => { try { process.kill(-pid, 'SIGKILL') } catch {} }, 3000).unref() }
    procs.delete(id)
    save(id, user ? { state: 'stopped', user: true } : { state: 'stopped' })
  }

  /** Runs one command, writing its output to the log. Resolves with the exit code. */
  const exec = (id, mine, cmd, args, cwd, env, hold) => new Promise((ok) => {
    appendFileSync(logFile(id), `\n$ ${[cmd, ...args].join(' ')}\n`)
    const out = openSync(logFile(id), 'a')
    const child = spawn(cmd, args, { cwd, env, detached: true, stdio: ['ignore', out, out] })
    closeSync(out)
    mine.child = child
    child.on('error', (e) => { appendFileSync(logFile(id), `${e.message}\n`); ok({ code: 127 }) })
    child.on('exit', (code) => ok({ code, child }))
    hold?.(child)
  })

  /** Approved: install if needed, then start Storybook and wait until it answers. Runs in the background. */
  async function start({ id, dir, hash }) {
    // One system at a time. A system's published copy (id~published, Change 22) may run beside its working copy.
    const base = (k) => String(k).replace(/~published$/, '')
    if (procs.has(id)) throw new Error('It is already running.')
    // One system at a time: starting this one stops the other (not marked as the user's own stop, so it can start again when it is opened).
    for (const k of [...procs.keys()].filter((k) => base(k) !== base(id))) await stop(k, { user: false })
    const shown = screen(dir)
    if (!shown.found) throw new Error('This repository has no Storybook.')
    if (shown.hash !== hash) throw new Error('The files changed since the screen was shown. Review it again.')
    mkdirSync(dirOf(id), { recursive: true }); writeFileSync(join(dirOf(id), 'approved.json'), JSON.stringify({ hash }))
    const free = freeBytes(dir)
    if (shown.install && free !== null && free < minFree) throw new Error(`Not enough free disk space: ${gb(free)} free, about ${gb(minFree)} needed to install. Free some space and try again.`)
    mkdirSync(dirOf(id), { recursive: true }); writeFileSync(logFile(id), '')
    // The install must not make the repository look changed.
    const ex = join(dir, '.git/info/exclude')
    const excluded = readFileSync(ex, 'utf8')
    if (!excluded.includes('node_modules')) appendFileSync(ex, '\nnode_modules/\n')
    if (!excluded.includes('.alchemy/')) appendFileSync(ex, '\n.alchemy/\n')
    // Each run has its own handle, so a run that was stopped can never act on a newer one.
    const mine = {}
    procs.set(id, mine)
    const live = () => procs.get(id) === mine && !mine.stopping
    const found = findStorybook(dir), pm = manager(dir)
    const shim = shimEnv(dirOf(id), pm.name)
    ;(async () => {
      try {
        if (shown.install) {
          save(id, { state: 'installing', step: 'Installing packages' })
          const [cmd, ...args] = viaCorepack(installCommand(pm)[0], installCommand(pm).slice(1))
          let r = await exec(id, mine, cmd, args, dir, { ...baseEnv(), ...SCRIPTS_OFF })
          if (!live()) return
          if (r.code !== 0 && pm.locked && staleLock(tail(id, 6000))) {
            save(id, { state: 'installing', step: 'Installing packages (the lockfile was out of date)' })
            const [lcmd, ...largs] = viaCorepack(looseCommand(pm)[0], looseCommand(pm).slice(1))
            r = await exec(id, mine, lcmd, largs, dir, { ...baseEnv(), ...SCRIPTS_OFF })
            if (!live()) return
          }
          if (r.code !== 0) throw new Error(`The install failed (${cmd} exited with ${r.code}). ${reasonFrom(tail(id, 6000)) ?? ''}`.trim())
        }
        // The root package's own setup scripts (often what builds the packages Storybook imports), listed on the approved screen.
        // Once per system: after an install, or when the scripts are new or changed. Never other packages' install scripts.
        const marker = join(dirOf(id), 'setup.json'), done = json(marker)?.hash
        const want = createHash('sha1').update(JSON.stringify(shown.setup)).digest('hex')
        if (shown.setup.length && (shown.install || done !== want)) for (const { script } of shown.setup) {
          save(id, { state: 'installing', step: `Running the project’s ${script} script` })
          const [scmd, ...sargs] = viaCorepack(pm.name, ['run', script]); const r = await exec(id, mine, scmd, sargs, dir, { ...baseEnv(), ...shim })
          if (!live()) return
          if (r.code !== 0) throw new Error(`The ${script} script failed (exit ${r.code}). ${reasonFrom(tail(id, 6000)) ?? ''}`.trim())
        }
        if (shown.setup.length) writeFileSync(marker, JSON.stringify({ hash: want }))
        // The repository's own packages that Storybook imports and that are not built yet (listed on the approved screen).
        if (shown.builds?.length) keepEdits(dir, generatedOf(id)) // edits are remembered before a build writes the files anew
        for (const b of shown.builds ?? []) {
          save(id, { state: 'installing', step: 'Building packages', building: b.name })
          const t0 = Date.now(); const [bcmd, ...bargs] = viaCorepack(pm.name, ['run', 'build']); const r = await exec(id, mine, bcmd, bargs, join(dir, b.dir), { ...baseEnv(), ...shim })
          if (!live()) return
          if (r.code !== 0) throw new Error(`Building ${b.name} failed (exit ${r.code}). ${reasonFrom(tail(id, 6000)) ?? ''}`.trim())
          const own = ownPackages(dir, found.pkgDir).find((p) => p.name === b.name); if (own) { recordBuild(id, dir, own, t0); reapplyKept(dir) }
        }
        const bin = binOf(dir, found.pkgDir)
        if (!bin) throw new Error('Storybook is not in the installed packages.')
        const cwd = join(dir, found.pkgDir)
        // The hover inspector's page (Change 17): the preview server serves it from here, at the same address as the story.
        const shell = shellFor(dir)
        // The app's own preview server first (Change 35, N5: no manager, starts in seconds); the repository's Storybook when the own one can't start it or when chosen.
        let engine = engineOf(id), port, first
        for (;;) {
          port = await freePort(); lastStories.delete(port)
          save(id, { state: 'starting', step: engine === 'own' ? 'Starting preview' : 'Starting Storybook', port, engine })
          const cmd = engine === 'own' ? [process.execPath, [OWN_SERVER, cwd, String(port)]] : [bin, ['dev', '--host', '127.0.0.1', '--port', String(port), '--no-open', '--ci', '--disable-telemetry']]
          const run = exec(id, mine, cmd[0], cmd[1], cwd, { ...baseEnv(), ...shim, STORYBOOK_DISABLE_TELEMETRY: '1', ...(engine === 'own' && process.env.ELECTRON_RUN_AS_NODE ? { ELECTRON_RUN_AS_NODE: '1' } : {}) }, (child) => save(id, { state: 'starting', port, pid: child.pid, engine }))
          const ready = waitFor(port, () => !live(), [shell])
          first = await Promise.race([ready.then((ok) => ({ ok })), run.then((r) => ({ exited: r.code, run }))])
          first.run = run
          if (!live()) return
          if (engine === 'own' && (first.exited !== undefined || !first.ok)) { // fall back to Storybook, and remember it for this system
            if (mine.child?.pid) try { process.kill(-mine.child.pid, 'SIGTERM') } catch {}
            appendFileSync(logFile(id), '\nThe app’s own preview could not start this repository; starting its Storybook instead.\n')
            writeFileSync(join(dirOf(id), 'engine.json'), JSON.stringify({ engine: 'storybook', reason: 'The own preview did not start.' })); engine = 'storybook'; continue
          }
          break
        }
        const run = first.run
        if (first.exited !== undefined) { throw new Error(`${engine === 'own' ? 'The preview' : 'Storybook'} stopped (exit ${first.exited}).`) }
        if (!first.ok) throw new Error(`${engine === 'own' ? 'The preview' : 'Storybook'} did not start in time.`)
        if (!live()) return
        save(id, { state: 'running', port, pid: mine.child?.pid, shell, engine })
        const r = await run
        if (live()) { procs.delete(id); save(id, { state: 'stopped' }) }
        void r
      } catch (e) {
        if (mine.child?.pid) try { process.kill(-mine.child.pid, 'SIGTERM') } catch {}
        if (!live()) return
        procs.delete(id)
        save(id, { state: 'failed', error: String(e.message).split('\n')[0].slice(0, 300) })
      }
    })()
  }
  /**
   * Start the preview without being asked, but only what the user already approved: the screen they saw has not changed (same hash),
   * nothing needs installing, and they didn't press Stop. Anything else is left for the button. Returns whether it started.
   */
  async function auto({ id, dir }) {
    const s = json(stateFile(id)), approved = json(join(dirOf(id), 'approved.json'))?.hash
    if (!approved || procs.has(id) || (s && (s.user || ['failed', 'installing', 'starting', 'running'].includes(s.state)))) return false
    const shown = screen(dir)
    if (!shown.found || shown.hash !== approved || shown.install) return false
    try { await start({ id, dir, hash: approved }); return true } catch { return false }
  }
  /** Starts a running preview again (not a stop by the user): Storybook lists its story files only when it starts, so a story file added since fails to load. */
  async function restart({ id, dir }) {
    if (json(stateFile(id))?.state !== 'running') return false
    await stop(id)
    save(id, { state: 'stopped' })
    return auto({ id, dir })
  }
  return { screen, status, start, stop, busy, stories, shellFor, auto, refresh, restart }
}

async function waitFor(port, cancelled, also = []) {
  const end = Date.now() + WAIT_START
  while (Date.now() < end && !cancelled()) {
    // The story list is answered by Storybook itself, a little before its page server (Vite) is ready; the pages the app loads must answer too.
    try { const ok = async (path) => (await fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(2000) })).ok; if ((await ok('/index.json')) && (await Promise.all(['/iframe.html', ...also].map(ok))).every(Boolean)) return true } catch {}
    await new Promise((r) => setTimeout(r, 1000))
  }
  return false
}

/** The stories Storybook lists (index.json, or stories.json on older versions), checked before use. */
const lastStories = new Map() // port -> the last list Storybook gave: a busy Storybook that answers late must not read as "no stories"
export async function stories(port) {
  const got = await fetchStories(port)
  if (got.length) { lastStories.set(port, got); return got }
  return lastStories.get(port) ?? got
}
async function fetchStories(port) {
  for (const path of ['index.json', 'stories.json']) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/${path}`, { signal: AbortSignal.timeout(8000) })
      if (!r.ok) continue
      const data = await r.json()
      const list = Object.values(data?.entries ?? data?.stories ?? {})
      return list.filter((e) => e && typeof e.id === 'string' && typeof e.title === 'string' && typeof e.name === 'string' && (e.type === undefined || e.type === 'story')).slice(0, 2000)
        .map((e) => ({ id: e.id.slice(0, 200), title: e.title.slice(0, 200), name: e.name.slice(0, 200), importPath: typeof e.importPath === 'string' ? e.importPath.slice(0, 300) : '' }))
    } catch { /* try the next */ }
  }
  return []
}

/** The install log as shown in the app: noise that doesn't matter dropped, a line repeated one after another shown once with its count. The saved log is untouched. */
export function tidyLog(text) {
  const out = []
  for (const line of String(text).split('\n')) {
    if (/^warning Workspaces can only be enabled in private projects\.?$/.test(line.trim())) continue // third-party packages' own manifests
    const last = out.at(-1)
    if (line.trim() && last && last.line === line) last.n += 1; else out.push({ line, n: 1 })
  }
  return out.map((o) => (o.n > 1 ? `${o.line}  (×${o.n})` : o.line)).join('\n')
}

/** Why Storybook lists no stories: when its index isn't a story list, the first lines of what it says instead (a story or docs file that fails to load). */
export async function indexProblem(port) {
  for (const path of ['index.json', 'stories.json']) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/${path}`, { signal: AbortSignal.timeout(3000) })
      if (r.status === 404) continue // an older Storybook names its list stories.json
      const text = await r.text()
      try { JSON.parse(text); return '' } catch { if (text.trim()) return text.trim().split('\n').filter(Boolean).slice(0, 2).join(' ').slice(0, 300) }
    } catch { /* try the next */ }
  }
  return ''
}

/** Files the repository's own builds write themselves, from the record of each build: [{ file, package, command, source }]. An edit to one is lost on the next build. */
export function generatedFiles(root, id, dir = null) {
  const built = json(join(root, 'raw/repos', id, 'built.json')) ?? {}
  return Object.entries(built).flatMap(([name, b]) => (b.generated ?? []).map((g) => ({ file: g.file, package: name, command: b.command, source: g.source ?? null, bases: g.source && dir ? basesOf(dir, g.source) : [] })))
}

/** Run a package's own `build` script (publishing builds first, so what goes to npm is current). Scripts of other packages' installs stay off; this is the repository's own script. */
export async function buildPackage(dir, pkgRel) {
  const pm = manager(dir), shim = shimEnv(join(dir, '.alchemy'), pm.name)
  const [cmd, ...args] = viaCorepack(pm.name, ['run', 'build'])
  building.add(dir)
  await new Promise((ok, no) => {
    const child = spawn(cmd, args, { cwd: join(dir, pkgRel), env: { ...baseEnv(), ...shim }, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''; const keep = (b) => { out = (out + b).slice(-6000) }
    child.stdout.on('data', keep); child.stderr.on('data', keep)
    child.on('error', (e) => { building.delete(dir); no(new Error(e.message)) })
    child.on('exit', (code) => { building.delete(dir); return code === 0 ? (reapplyKept(dir), ok()) : no(new Error(`the build failed (exit ${code}). ${reasonFrom(out) ?? ''}`.trim())) })
  })
}

/** The edits made to generated files since they were built, as a stylesheet for the preview ('' when there are none). */
export function previewOverrides(root, id, dir) {
  const built = json(join(root, 'raw/repos', id, 'built.json')) ?? {}
  const generated = Object.values(built).flatMap((b) => (b.generated ?? []).map((g) => ({ ...g, pkg: b.dir })))
  // While a package is being built its generated files are being written anew, so they say nothing about what was edited:
  // the edits remembered before the build are what the preview shows, and nothing is remembered or written.
  if (building.has(dir)) return cssOfEdits(keptEdits(dir))
  try {
    const wrote = keepEdits(dir, generated)
    // The stylesheet that imports the overrides file was changed by the app itself: that is not an edit to build for.
    if (wrote.length) for (const [name, b] of Object.entries(built)) { const files = inputsOf(dir, b.dir); b.sig = signature(dir, files.filter((x) => !(b.generated ?? []).some((g) => g.file === x))); built[name] = b }
    if (wrote.length) writeFileSync(join(root, 'raw/repos', id, 'built.json'), JSON.stringify(built))
    return overridesCss(dir, generated)
  } catch { return '' }
}
const building = (globalThis.__alchemyBuildingDirs ??= new Set()) // working copies being built right now
