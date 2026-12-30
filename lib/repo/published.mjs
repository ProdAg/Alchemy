// "Published" is the last commit pushed to the system's GitHub repository (Change 22): the remote-tracking branch the last push
// left in the working copy, read locally. A copy of the folder is checked out at that commit, so it can be read and previewed
// like the working copy without touching it. Cloned with the filesystem's copy-on-write where it has one, so it costs no space.
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { git } from './git.mjs'

/** The pushed commit for the branch the working copy is on, or null before any push. */
export async function pushedRef(dir) {
  let branch
  try { branch = (await git(dir, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim() } catch { return null }
  if (!branch || branch === 'HEAD') return null
  for (const ref of [`refs/remotes/origin/${branch}`]) {
    try { const sha = (await git(dir, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])).trim(); if (sha) return { branch, ref, sha } } catch {}
  }
  return null
}

const copy = (from, to) => new Promise((resolve, reject) => {
  // -c clones files on APFS (instant, no space); elsewhere it fails and a normal copy follows.
  execFile('cp', ['-cR', from, to], (e) => {
    if (!e) return resolve()
    rmSync(to, { recursive: true, force: true }) // the clone may have left a half-made folder; copying into it would nest the repository one level down
    execFile('cp', ['-R', from, to], (e2) => (e2 ? reject(new Error('The published copy couldn’t be made. Check the free disk space.')) : resolve()))
  })
})

/**
 * The working copy's folder cloned and checked out at the pushed commit: tracked files as pushed, everything installed or built
 * kept as it is. Made again only when a newer push exists. Never touches `dir`.
 */
const making = new Map() // a tree being made: the preview polls every few seconds, and a second call must wait for the first, not start another copy into the same folder
export function publishedTree(args) {
  const k = `${args.root}|${args.id}`
  if (!making.has(k)) making.set(k, makeTree(args).finally(() => making.delete(k)))
  return making.get(k)
}

async function makeTree({ root, id, dir }) {
  const pushed = await pushedRef(dir)
  if (!pushed) return null
  const tree = join(root, 'raw/repos', id, 'published-tree'), marker = join(root, 'raw/repos', id, 'published-tree.json')
  if (!tree.startsWith(join(root, 'raw/repos') + sep)) throw new Error('Bad folder.')
  let made = null
  try { made = JSON.parse(readFileSync(marker, 'utf8')) } catch {}
  if (made?.sha === pushed.sha && existsSync(join(tree, '.git'))) return { ...pushed, dir: tree }
  rmSync(tree, { recursive: true, force: true })
  mkdirSync(join(root, 'raw/repos', id), { recursive: true })
  await copy(dir, tree)
  // The copy's own history; the working copy is never involved from here on. Edits it held are dropped by the forced checkout.
  await git(tree, ['checkout', '-q', '-f', '--detach', pushed.sha], { timeout: 300000 })
  writeFileSync(marker, JSON.stringify({ sha: pushed.sha, at: new Date().toISOString() }))
  return { ...pushed, dir: tree }
}
