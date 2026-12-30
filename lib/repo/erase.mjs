// Erasing a system's working copy when the system is deleted. The folder is the user's, outside the vault, so it is only erased when
// every check says nothing would be lost: it is the root of its own git repository, has a remote, and everything in it is on GitHub.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, lstatSync, realpathSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolve, sep } from 'node:path'

const run = promisify(execFile)
const git = async (dir, args) => (await run('git', ['-C', dir, ...args], { maxBuffer: 5e7, timeout: 30000 })).stdout

/** { dir, exists, canErase, why, kb }. `why` says in plain words what stops the erase. Nothing is changed. */
export async function folderPlan(dir, { root, sizeOf = defaultSize } = {}) {
  const out = { dir: dir ?? null, exists: false, canErase: false, why: '', kb: 0 }
  if (typeof dir !== 'string' || !dir) return { ...out, why: 'It has no working copy.' }
  if (!existsSync(dir)) return { ...out, why: 'The folder is already gone.' }
  out.exists = true
  let real
  try {
    const s = lstatSync(dir)
    if (s.isSymbolicLink() || !s.isDirectory()) return { ...out, why: 'It is a shortcut, not a folder, so it is kept.' }
    real = realpathSync(dir)
  } catch { return { ...out, why: 'The folder can’t be read, so it is kept.' } }
  const real0 = (p) => { try { return realpathSync(p) } catch { return resolve(p) } }
  const home = real0(homedir()), app = root ? real0(root) : null
  const inside = (a, b) => a === b || a.startsWith(b + sep)
  if (real.split(sep).filter(Boolean).length < 3 || real === home || inside(home, real)) return { ...out, why: 'That folder is too broad to erase, so it is kept.' }
  if (app && (inside(real, app) || inside(app, real))) return { ...out, why: 'It sits inside or around the app’s own folder, so it is kept.' }
  if (!lstatOk(real + `${sep}.git`)) return { ...out, why: 'It is not a git repository, so it is kept.' }
  try {
    if (realpathSync((await git(real, ['rev-parse', '--show-toplevel'])).trim()) !== real) return { ...out, why: 'It is a folder inside a larger repository, so it is kept.' }
    if (!(await git(real, ['remote'])).trim()) return { ...out, why: 'It was never pushed to GitHub, so it is the only copy and is kept.' }
    const dirty = (await git(real, ['status', '--porcelain'])).split('\n').filter(Boolean)
    if (dirty.length) return { ...out, why: `It has ${dirty.length} change${dirty.length === 1 ? '' : 's'} that are not committed, so it is kept.` }
    const ahead = Number((await git(real, ['rev-list', '--count', '--branches', '--not', '--remotes'])).trim())
    if (ahead) return { ...out, why: `It has ${ahead} commit${ahead === 1 ? '' : 's'} that are not on GitHub, so it is kept.` }
    if ((await git(real, ['stash', 'list'])).trim()) return { ...out, why: 'It has stashed changes, so it is kept.' }
  } catch (e) { return { ...out, why: `It could not be checked (${String(e.message ?? e).split('\n')[0].slice(0, 80)}), so it is kept.` } }
  return { ...out, dir: real, canErase: true, kb: await sizeOf(real) }
}

const lstatOk = (p) => { try { return lstatSync(p).isDirectory() } catch { return false } }
async function defaultSize(dir) { try { return Number((await run('du', ['-sk', dir], { timeout: 15000 })).stdout.split(/\s/)[0]) || 0 } catch { return 0 } }

/** Erase the folder. Only a plan that said `canErase` is accepted; the check is run again here. */
export async function eraseFolder(dir, opts) {
  const plan = await folderPlan(dir, opts)
  if (!plan.canErase) return plan
  rmSync(plan.dir, { recursive: true, force: true })
  return { ...plan, erased: true }
}
