// Make a new GitHub repository from the app, through the user's `gh` sign-in (Change 32). Nothing is stored; the repository is made only when the user presses the button.
import { execFile } from 'node:child_process'
import { EditError } from '../edits.mjs'

const fail = (m) => { throw new EditError(m) }
const run = (args, timeout = 60000) => new Promise((resolve, reject) => execFile('gh', args, { timeout, maxBuffer: 5e6, env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' } }, (e, out, err) => e ? reject(Object.assign(e, { stderr: err, stdout: out })) : resolve(String(out))))

const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/
const NAME = /^[A-Za-z0-9._-]{1,100}$/

/** Where a repository can be made: the user's account first, then their organisations. */
export async function owners({ exec = run } = {}) {
  let me, orgs = []
  try { me = String(await exec(['api', 'user', '--jq', '.login'])).trim() } catch (e) { fail(e.code === 'ENOENT' ? 'The GitHub command (gh) isn’t installed.' : 'Not signed in to GitHub. Connect it in Settings.') }
  try { orgs = String(await exec(['api', 'user/orgs', '--jq', '.[].login'])).split('\n').map((s) => s.trim()).filter(Boolean) } catch {}
  return { me, owners: [me, ...orgs.filter((o) => OWNER.test(o))] }
}

/** Create `owner/name` on GitHub, private unless told otherwise. Returns its link. */
export async function createRepo({ owner, name, visibility = 'private' }, { exec = run } = {}) {
  if (!OWNER.test(owner ?? '')) fail('Choose where to create it.')
  if (!NAME.test(name ?? '') || name === '.' || name === '..') fail('A repository name uses letters, digits, dots, dashes and underscores.')
  if (!['private', 'public'].includes(visibility)) fail('Choose private or public.')
  try { await exec(['repo', 'create', `${owner}/${name}`, `--${visibility}`]) } catch (e) {
    const text = `${e.stderr ?? ''} ${e.message}`
    if (/already exists|Name already exists/i.test(text)) fail(`${owner}/${name} already exists. Choose another name, or connect it with its link.`)
    if (/auth|login|HTTP 401/i.test(text)) fail('Not signed in to GitHub. Connect it in Settings.')
    fail(`GitHub could not create it: ${String(e.stderr || e.message).split('\n').find((l) => l.trim())?.slice(0, 200) ?? 'it failed.'}`)
  }
  return `https://github.com/${owner}/${name}`
}
