// The only commands the app runs on a working copy: clone, status, commit and push, with your own git sign-in.
// Nothing from the repository is run: no hooks, no submodules, no shortcuts.
import { pullRequestLink, publicUrl } from './branch.mjs'
import { execFile } from 'node:child_process'
import { existsSync, appendFileSync, mkdirSync, rmSync, realpathSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { homedir } from 'node:os'
import { EditError } from '../edits.mjs'
import { parseRepo } from '../import/repo.mjs'
import { placeOf } from './run.mjs'

const fail = (m) => { throw new EditError(m) }
const SAFE = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.symlinks=false', '-c', 'core.fsmonitor=false']

export function git(dir, args, { timeout = 60000, signal } = {}) {
  return new Promise((resolve, reject) => {
    // No password prompt: it would wait for a window that doesn't exist.
    execFile('git', [...(dir ? ['-C', dir] : []), ...SAFE, ...args], { timeout, signal, maxBuffer: 5e7, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (err, stdout, stderr) => {
      if (!err) return resolve(stdout)
      const said = String(stderr || err.message).trim()
      if (/could not read Username|Authentication failed|Permission denied \(publickey\)/i.test(said)) return reject(new EditError('Git isn’t signed in to GitHub. Sign in from Terminal, then try again.'))
      reject(new EditError(said.split('\n').filter((l) => !l.startsWith('hint:')).slice(-3).join(' ').slice(0, 400)))
    })
  })
}

/** The folder the clone will go in: new, and outside the vault, whose auto-save would otherwise commit it. */
export function destination(parent, url, { vault = join(homedir(), 'Github/Vault') } = {}) {
  const name = parseRepo(url)?.name ?? url.replace(/\/+$/, '').split('/').at(-1).replace(/\.git$/, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')
  if (!/^[A-Za-z0-9._-]+$/.test(name) || /^\.+$/.test(name)) fail('That repository’s name can’t be a folder name.')
  const real = realpathSync(parent)
  let inside = vault
  try { inside = realpathSync(vault) } catch {}
  if ((real + sep).toLowerCase().startsWith((inside + sep).toLowerCase())) fail('Choose a folder outside your Vault.')
  // Sync tools (iCloud on Desktop and Documents, Google Drive, Dropbox) copy files back and forth while a repository is written to,
  // leaving duplicates such as "Add 2.tsx" beside the real files. A working copy never goes there.
  if (placeOf(real) === 'synced') fail('That folder is synced (iCloud, Google Drive or similar), which creates duplicate files such as “Add 2.tsx”. Choose a plain folder, such as ~/Projects.')
  const dir = join(real, name)
  if (existsSync(dir)) fail(`There is already a folder called ${name} there. Choose another place.`)
  return dir
}

/** `local` lets tests clone from a folder; the app only ever clones public GitHub links. */
export async function clone(url, dir, { local = false } = {}) {
  const repo = parseRepo(url)
  if (!repo && !local) fail('Enter a GitHub repository link, such as https://github.com/owner/name.')
  if (repo?.ref) fail('Link to the repository itself, not to a branch.')
  const from = local ? url : `https://github.com/${repo.owner}/${repo.name}.git`
  try {
    await git(null, ['clone', '--no-recurse-submodules', ...(local ? [] : ['--no-local']), '--', from, dir], { timeout: 600000 })
  } catch (e) {
    rmSync(dir, { recursive: true, force: true })
    throw e
  }
  // The app's own notes stay out of commits unless the user ticks them.
  mkdirSync(join(dir, '.git/info'), { recursive: true })
  appendFileSync(join(dir, '.git/info/exclude'), '\n.alchemy/\n*.alchemy-tmp\n')
}

const NOTES = '.alchemy/system.json'
/** What a commit would hold. */
export async function status(dir) {
  const branch = (await git(dir, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim()
  const files = (await git(dir, ['status', '--porcelain', '-z', '--untracked-files=no'])).split('\0').filter(Boolean).map((l) => ({ state: l.slice(0, 2).trim(), path: l.slice(3) })).filter((f) => f.path !== NOTES)
  const diff = files.length ? (await git(dir, ['diff', '--no-ext-diff', '--no-textconv', 'HEAD', '--', ...files.map((f) => f.path)])).slice(0, 200000) : ''
  let unpushed = 0
  try { unpushed = Number((await git(dir, ['rev-list', '--count', '@{upstream}..HEAD'])).trim()) } catch {
    // A new branch has no upstream yet: what no remote-tracking branch holds has not been pushed.
    try { unpushed = Number((await git(dir, ['rev-list', '--count', 'HEAD', '--not', '--remotes=origin'])).trim()) } catch {}
  }
  let remote = null
  try { remote = (await git(dir, ['remote', 'get-url', 'origin'])).trim() } catch {}
  return { branch, files, diff, unpushed, remote, hasNotes: existsSync(join(dir, NOTES)) }
}

/** Big pushes (a long history, a built Storybook) are cut off with HTTP 400 or "hung up" under git's small default buffer. */
export const BIG = ['-c', 'http.postBuffer=1073741824', '-c', 'http.version=HTTP/1.1']
const DROPPED = /hung up|sideband|RPC failed|unexpected disconnect|timed out|HTTP 5\d\d/i

/** `count` commits along the branch, oldest first, evenly spaced and ending at HEAD: pushing them in turn sends a long history in pieces. */
export const stepsOf = (commits, count) => {
  if (commits.length <= count) return commits.length ? [commits.at(-1)] : []
  return Array.from({ length: count }, (_, i) => commits[Math.ceil(((i + 1) * commits.length) / count) - 1])
}

/**
 * Push. A large history sent in one go is often cut off by GitHub ("hung up unexpectedly"): the first try uses a big buffer
 * and HTTP/1.1; if the connection is still dropped, the history goes up in pieces, each a normal push that adds to the last.
 */
async function pushWithFallback(dir, branch, { pieces = 10, signal } = {}) {
  const push = (ref, extra = []) => git(dir, [...BIG, 'push', ...extra, 'origin', ref], { timeout: 900000, signal })
  try { return await push(branch, ['-u']) } catch (e) {
    if (signal?.aborted || !DROPPED.test(e.message)) throw e
  }
  const commits = (await git(dir, ['rev-list', '--first-parent', '--reverse', 'HEAD', '--not', '--remotes=origin'])).split('\n').filter(Boolean)
  for (const sha of stepsOf(commits, pieces).slice(0, -1)) await push(`${sha}:refs/heads/${branch}`)
  await push(branch, ['-u'])
}

/** Commit what changed, then push. A refused push keeps the commit and says why. Never forces or merges. */
/** `onCommitted` runs once the commit is made and the push is about to start; `signal` cancels the push. */
export async function commitAndPush(dir, { message, newBranch, branchName, freshHistory = false, notes = false, remote, signal, onCommitted }, now = new Date()) {
  const text = String(message ?? '').trim()
  if (!text) fail('Write a message.')
  const before = await status(dir)
  if (!freshHistory && !before.files.length && !before.unpushed && !(notes && before.hasNotes)) fail('Nothing has changed since the last commit.')
  if (!before.remote) {
    const repo = parseRepo(remote ?? '')
    if (!repo || repo.ref) fail('Enter the link of an empty repository on GitHub, such as https://github.com/owner/name.')
    await git(dir, ['remote', 'add', 'origin', `https://github.com/${repo.owner}/${repo.name}.git`])
  }
  let branch = before.branch
  if (branch === 'HEAD') fail('The working copy isn’t on a branch. Switch to one in your git tool.')
  if (newBranch) {
    const stamp = now.toISOString().slice(0, 19).replace(/[T:]/g, '-')
    let name = String(branchName ?? '').trim() || `alchemy/${stamp}`
    try { await git(dir, ['check-ref-format', '--branch', name]) } catch { fail('That branch name isn’t valid. Use letters, numbers, - and /.') }
    // A name already taken here gets the time added, so a second push of the same kind of change never lands on the old branch.
    if (await git(dir, ['rev-parse', '--verify', '--quiet', `refs/heads/${name}`]).then(() => true, () => false)) name = `${name}-${stamp}`
    branch = name
    // A fresh history starts the branch with no parent (below); otherwise it continues from where this one is.
    if (!freshHistory) await git(dir, ['switch', '-c', branch])
  }
  if (freshHistory) {
    // One commit holding the current files and none of the earlier history. The earlier commits stay in this folder on the old
    // branch (renamed if the new one takes its name), so nothing is lost here; only what is pushed changes.
    const stamp = now.toISOString().slice(0, 19).replace(/[T:]/g, '-')
    if (!newBranch) { await git(dir, ['branch', '-m', branch, `${branch}-previous-${stamp}`]) }
    await git(dir, ['checkout', '--orphan', branch])
  }
  await git(dir, ['add', '-u'])
  if (notes && before.hasNotes) await git(dir, ['add', '-f', '--', NOTES])
  const staged = (await git(dir, ['diff', '--cached', '--name-only'])).trim()
  if (staged) await git(dir, ['commit', '-m', text])
  onCommitted?.({ committed: !!staged, branch })
  try {
    await pushWithFallback(dir, branch, { signal })
  } catch (e) {
    if (signal?.aborted) return { committed: !!staged, pushed: false, cancelled: true, branch, error: 'Push cancelled. The commit is kept.' }
    const why = /without [`'"]?workflow[`'"]? scope|workflow.{0,40}scope/i.test(e.message) ? 'GitHub needs one more permission on your sign-in to upload workflow files (.github/workflows). Add the workflow permission, then push again.' : /403|denied|not permitted|protected/i.test(e.message) ? 'You can’t push to this repository. Fork it on GitHub and import your fork.' : /fetch first|non-fast-forward|tip of your current branch is behind|stale info/i.test(e.message) ? 'GitHub has newer changes. Pull them with your git tool, then try again.' : (String(e.message).split('\n').map((l) => l.replace(/^remote: /, '').trim()).filter((l) => /rejected|refusing|error|fatal/i.test(l)).slice(0, 2).join(' ') || e.message).slice(0, 300)
    return { committed: !!staged, pushed: false, branch, error: why }
  }
  return { committed: !!staged, pushed: true, branch, pullRequest: pullRequestLink(publicUrl(before.remote ?? `https://github.com/${parseRepo(remote ?? '')?.owner}/${parseRepo(remote ?? '')?.name}`), branch) }
}

/**
 * Point the working copy at the GitHub repository it will be pushed to. Checks the link answers first (read access only:
 * a push is only tried at Commit and push). `local` lets tests use a folder; the app only accepts GitHub links.
 */
export async function setRemote(dir, link, { local = false } = {}) {
  const repo = parseRepo(String(link ?? '').trim())
  let url
  if (repo && !repo.ref) url = `https://github.com/${repo.owner}/${repo.name}.git`
  else if (local && existsSync(String(link))) url = String(link)
  else fail('Enter the link of a repository on GitHub, such as https://github.com/owner/name.')
  try { await git(null, ['ls-remote', '--heads', url], { timeout: 30000 }) } catch (e) { fail(/signed in/.test(e.message) ? e.message : 'Can’t reach that repository. Check the link, and that it exists and git is signed in to GitHub.') }
  let had = true
  try { await git(dir, ['remote', 'get-url', 'origin']) } catch { had = false }
  await git(dir, ['remote', had ? 'set-url' : 'add', 'origin', url])
  // The old branch tracking and the remote-tracking branches belonged to the previous repository.
  try { await git(dir, ['branch', '--unset-upstream']) } catch {}
  const stale = (await git(dir, ['for-each-ref', '--format=%(refname)', 'refs/remotes/origin'])).split('\n').filter(Boolean)
  for (const ref of stale) await git(dir, ['update-ref', '--no-deref', '-d', ref])
  return status(dir)
}

/** A new design system: a folder with one empty CSS file, its own git history and a first commit. */
export async function scaffold(dir) {
  await init(dir)
  mkdirSync(join(dir, 'src'), { recursive: true })
  writeFileSync(join(dir, 'src/tokens.css'), '/* Design tokens. Edit them here or in the app. */\n:root {\n}\n')
  await git(dir, ['add', '-A'])
  try { await git(dir, ['commit', '-q', '-m', 'Start the design system']) } catch (e) {
    rmSync(dir, { recursive: true, force: true })
    throw new EditError('Git needs your name and email first. In Terminal: git config --global user.name "Your name", then git config --global user.email "you@example.com".')
  }
}

/** A new, empty history for tests and for systems with no repository yet. */
export const init = async (dir) => { mkdirSync(dir, { recursive: true }); await git(null, ['init', '-q', '-b', 'main', dir]); writeFileSync(join(dir, '.git/info/exclude'), '.alchemy/\n*.alchemy-tmp\n') }
