// What Alchemy may do on GitHub and npm for a working copy, and bringing developers' pushes in (Change 25).
// Nothing here stores a credential: GitHub uses the Mac's own git sign-in and npm the user's own `npm login`.
import { execFile } from 'node:child_process'
import { git } from './git.mjs'
import { packagesOf } from './independent.mjs'
import { EditError } from '../edits.mjs'

// Words git and GitHub use when the answer is a definite "no". Anything else (a dropped connection) is "unknown", never "no".
const DENIED = /permission|denied|403|repository not found|not signed in|authentication|could not read|unauthori[sz]ed/i

/** Can this Mac push to the repository? `{ ok: true | false | null, reason? }`; null means it could not be checked. */
export async function githubRights(dir, { run = git } = {}) {
  try { await run(dir, ['remote', 'get-url', 'origin']) } catch { return { ok: false, none: true, reason: 'No repository is connected yet.' } }
  try { await run(dir, ['push', '--dry-run', 'origin', 'HEAD:refs/heads/alchemy-rights-check'], { timeout: 30000 }); return { ok: true } } catch (e) {
    return DENIED.test(e.message) ? { ok: false, reason: 'You can’t push to this repository with the GitHub sign-in on this Mac. Ask the owner for write access, or fork it.' } : { ok: null, reason: 'GitHub couldn’t be reached to check.' }
  }
}

const npm = (args, opts = {}) => new Promise((resolve, reject) => execFile('npm', args, { timeout: 20000, maxBuffer: 1e6, env: { ...process.env, NODE_ENV: 'development' }, ...opts }, (err, out, errOut) => err ? reject(Object.assign(err, { stderr: String(errOut) })) : resolve(String(out))))

/** Can the signed-in npm user publish the packages? Per package: owner, not-owner, unpublished (new) or unknown. */
export async function npmRights(dir, { run = npm, max = 80 } = {}) {
  let user
  try { user = (await run(['whoami'])).trim() } catch (e) { return /E40[13]|ENEEDAUTH|not logged in|need auth/i.test(`${e.stderr} ${e.message}`) ? { ok: false, reason: 'Not signed in to npm. Run `npm login` in Terminal, then check again.' } : { ok: null, reason: 'npm couldn’t be reached to check.' } }
  const pkgs = packagesOf(dir).filter((p) => !p.private && p.version).slice(0, max)
  if (!pkgs.length) return { ok: false, user, reason: 'This system has no packages to publish.' }
  const out = { owner: [], notOwner: [], unpublished: [], unknown: [] }
  const one = async (p) => {
    try { const names = (await run(['owner', 'ls', p.name])).split('\n').map((l) => l.trim().split(/\s+/)[0]).filter(Boolean); (names.includes(user) ? out.owner : out.notOwner).push(p.name) } catch (e) { (/E404|404/.test(`${e.stderr} ${e.message}`) ? out.unpublished : out.unknown).push(p.name) }
  }
  const queue = [...pkgs]
  await Promise.all(Array.from({ length: 6 }, async () => { for (let p; (p = queue.shift());) await one(p) }))
  const ok = out.notOwner.length ? false : out.unknown.length === pkgs.length ? null : true
  return { ok, user, ...out, reason: out.notOwner.length ? `${user} isn’t an owner of ${out.notOwner.length} of the ${pkgs.length} packages, for example ${out.notOwner[0]}.` : out.unpublished.length ? `${out.unpublished.length} packages aren’t published yet. Their scope has to be yours on npm.` : undefined }
}

const lines = (s) => String(s).split('\n').map((l) => l.trim()).filter(Boolean)

/** Fetch, then how this copy stands against its branch on GitHub. Never changes any file. */
export async function remoteState(dir, { run = git } = {}) {
  try { await run(dir, ['remote', 'get-url', 'origin']) } catch { return { connected: false } }
  await run(dir, ['fetch', '--prune', 'origin'], { timeout: 60000 })
  const branch = (await run(dir, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim()
  let up = ''
  try { up = (await run(dir, ['rev-parse', '--abbrev-ref', '@{u}'])).trim() } catch { try { await run(dir, ['rev-parse', '--verify', `origin/${branch}`]); up = `origin/${branch}` } catch {} }
  if (!up) return { connected: true, branch, upstream: null, behind: 0, ahead: 0, incoming: [] }
  const [ahead, behind] = (await run(dir, ['rev-list', '--left-right', '--count', `HEAD...${up}`])).trim().split(/\s+/).map(Number)
  const incoming = behind ? lines(await run(dir, ['diff', '--name-only', `HEAD...${up}`])) : []
  return { connected: true, branch, upstream: up, ahead, behind, incoming }
}

/** Bring in what developers pushed. Fast-forward only: nothing is merged, overwritten or forced. */
export async function updateFromGitHub(dir, { run = git } = {}) {
  const s = await remoteState(dir, { run })
  if (!s.connected) throw new EditError('No repository is connected yet.')
  if (!s.upstream) throw new EditError(`GitHub has no branch called ${s.branch} yet.`)
  if (!s.behind) return { ...s, updated: 0 }
  if (s.ahead) throw new EditError(`Both sides changed ${s.branch}: ${s.ahead} commit${s.ahead === 1 ? ' here' : 's here'} and ${s.behind} on GitHub. Push yours to a new branch and merge them there with a pull request.`)
  const dirty = new Set(lines(await run(dir, ['status', '--porcelain'])).map((l) => l.slice(3).replace(/^"|"$/g, '')))
  const clash = s.incoming.filter((f) => dirty.has(f))
  if (clash.length) throw new EditError(`Your unsaved changes touch ${clash.length === 1 ? 'a file' : 'files'} that changed on GitHub: ${clash.slice(0, 4).join(', ')}${clash.length > 4 ? ' and more' : ''}. Commit and push them first.`)
  await run(dir, ['merge', '--ff-only', s.upstream])
  return { ...s, updated: s.behind, behind: 0 }
}
