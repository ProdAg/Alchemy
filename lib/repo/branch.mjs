// A branch name from the commit message: what the work is, not when it was done.
export function branchName(message) {
  const slug = String(message ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50).replace(/-+$/, '')
  return slug ? `alchemy/${slug}` : ''
}

/** GitHub's page for opening a pull request from a branch, or null when the branch is the main line or the link isn't GitHub. */
export function pullRequestLink(link, branch) {
  if (!/^https:\/\/github\.com\/[^/]+\/[^/]+$/.test(link ?? '') || !branch || /^(main|master)$/.test(branch)) return null
  return `${link}/pull/new/${branch.split('/').map(encodeURIComponent).join('/')}`
}

/** A link safe to print: no sign-in details in it. */
export function publicUrl(remote) {
  const s = String(remote ?? '').trim()
  const scp = /^[\w.-]+@([\w.-]+):(.+?)(?:\.git)?$/.exec(s)
  if (scp) return `https://${scp[1]}/${scp[2]}`
  try { const u = new URL(s); u.username = ''; u.password = ''; u.search = ''; u.hash = ''; return u.toString().replace(/\.git$/, '').replace(/\/$/, '') } catch { return '' }
}
