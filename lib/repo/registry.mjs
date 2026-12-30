// Publish a system as a shadcn-style registry (Change 28). Built from a clean copy of a pushed commit, never the working folder,
// then deployed with the user's own Vercel sign-in. The app stores no token. Nothing runs from the repository.
import { execFile } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, lstatSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { git } from './git.mjs'
import { clean } from '../import/secrets.mjs'
import { closure } from './own-imports.mjs'
import { EditError } from '../edits.mjs'

const fail = (m) => { throw new EditError(m) }
const kebab = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase()
const isStyle = (f) => /\.(css|scss|sass|less)$/i.test(f)
const isExtra = (f) => /\.(stories|story|test|spec)\.[^/]+$/i.test(f) || /(^|\/)(__tests__|\.storybook)\//.test(f)
const SCHEMA = 'https://ui.shadcn.com'

/**
 * The registry for one system: { 'registry.json': text, '<item>.json': text, ... }.
 * `system` is the app's record (tokens' source files, components and their files); `read(path)` returns a file's text from the clean copy, or null.
 * `list` is every file in the commit: style files that no component or token source owns go in one "styles" item.
 * Only files that exist in that copy are listed; an item with none is left out.
 */
export function buildRegistry({ system, read, meta, list = [], baseUrl = '', report = {} }) {
  // shadcn looks a bare dependency name up in its own registry, so a dependency is the item's full address.
  const dep = (n) => (baseUrl ? `${baseUrl.replace(/\/+$/, '')}/${n}.json` : n)
  // Every file keeps its folder under design-system/ in the consumer's project (shadcn would otherwise sort files into its own folders and break relative imports).
  const entry = (p, content) => ({ path: p, type: 'registry:file', target: `~/design-system/${p}`, content })
  const take = (paths) => [...new Set(paths)].filter((p) => !isExtra(p)).flatMap((p) => { const content = read(p); return content == null ? [] : [entry(p, content)] })
  // The system's own packages, found from package.json files in the commit; their imports are followed and made relative (Change 29).
  const packages = packagesIn(list, read)
  const ctx = { packages, files: new Set(list), read }
  report.skipped = []; report.unresolved = []
  const items = []
  const tokenFiles = take((system.sources ?? []).map((s) => s.file))
  if (tokenFiles.length) items.push({ name: 'tokens', type: 'registry:item', title: 'Tokens', description: `${system.name}: the design tokens.`, files: tokenFiles })
  const names = new Set(items.map((i) => i.name))
  const parts = []
  for (const c of system.components ?? []) {
    let name = kebab(c.name || c.id) || 'component'
    while (names.has(name)) name += '-2'
    // A style file from outside the component's own folder (a shared stylesheet) belongs to "styles", not to this component.
    const own = (c.files ?? []).find((f) => !isStyle(f)) ?? (c.files ?? [])[0] ?? ''
    const folder = own.includes('/') ? own.slice(0, own.lastIndexOf('/') + 1) : ''
    const roots = (c.files ?? []).filter((f) => (!isStyle(f) || f.startsWith(folder)) && !isExtra(f) && read(f) != null)
    if (!roots.length) { report.skipped.push({ name: c.name ?? name, reason: 'its files are not in this commit (not pushed yet, or on another branch)' }); continue }
    names.add(name)
    parts.push({ c, name, roots })
  }
  const rootOwner = new Map(parts.flatMap((p) => p.roots.map((f) => [f, p.name])))
  for (const p of parts) p.run = closure(ctx, p.roots, { stop: (f) => rootOwner.has(f) && rootOwner.get(f) !== p.name })
  // A file two or more items need (not a component's own file) goes in one shared item, so it is installed once.
  const uses = new Map()
  for (const p of parts) for (const f of p.run.files.keys()) if (!p.roots.includes(f)) uses.set(f, [...(uses.get(f) ?? []), p.name])
  const shared = [...uses].filter(([f, who]) => who.length > 1 && !rootOwner.has(f)).map(([f]) => f)
  const sharedSet = new Set(shared)
  for (const p of parts) {
    const files = [...p.run.files].filter(([f]) => !sharedSet.has(f)).map(([f, text]) => entry(f, text))
    const deps = [...new Set(p.run.stopped.map((f) => rootOwner.get(f)))].map(dep)
    if ([...p.run.files.keys()].some((f) => sharedSet.has(f))) deps.push(dep('shared'))
    const need = [...(tokenFiles.length ? [dep('tokens')] : []), ...deps]
    items.push({ name: p.name, type: 'registry:item', title: p.c.name ?? p.name, ...(p.c.purpose ? { description: p.c.purpose } : {}), ...(need.length ? { registryDependencies: need } : {}), files })
    report.unresolved.push(...p.run.unresolved.map((u) => ({ ...u, component: p.c.name ?? p.name })))
  }
  if (shared.length) {
    const text = new Map(); for (const p of parts) for (const [f, t] of p.run.files) if (sharedSet.has(f)) text.set(f, t)
    items.push({ name: 'shared', type: 'registry:item', title: 'Shared files', description: `${system.name}: files used by more than one component.`, files: [...text].map(([f, t]) => entry(f, t)) })
  }
  const owned = new Set(items.flatMap((i) => i.files.map((f) => f.path)))
  const loose = list.filter((f) => isStyle(f) && !owned.has(f) && !isExtra(f) && !/(^|\/)(node_modules|dist|build|public|storybook-static|\.next)\//.test(f)).slice(0, 40)
  const styleFiles = take(loose)
  if (styleFiles.length && !names.has('styles')) items.push({ name: 'styles', type: 'registry:item', title: 'Styles', description: `${system.name}: the other style files.`, ...(tokenFiles.length ? { registryDependencies: [dep('tokens')] } : {}), files: styleFiles })
  if (!items.length) fail('Nothing to publish: this system has no token files or components in that commit.')
  const ownNames = new Set(packages.map((p) => p.name))
  for (const it of items) { const d = npmDependencies(it.files, read, packages, ownNames); if (d.length) it.dependencies = d }
  const out = {}
  for (const it of items) out[`${it.name}.json`] = JSON.stringify({ $schema: `${SCHEMA}/schema/registry-item.json`, ...it }, null, 1)
  out['registry.json'] = JSON.stringify({ $schema: `${SCHEMA}/schema/registry.json`, name: kebab(system.id || system.name), homepage: '', meta, items: items.map(({ files, ...rest }) => ({ ...rest, files: files.map(({ path, type, target }) => ({ path, type, target })) })) }, null, 1)
  return out
}

/** The packages of the repository (every package.json with a name), from the files of one commit. */
export function packagesIn(list, read) {
  return list.filter((f) => /(^|\/)package\.json$/.test(f) && !/(^|\/)node_modules\//.test(f)).flatMap((f) => {
    try { const j = JSON.parse(read(f) ?? '{}'); return typeof j.name === 'string' && j.name ? [{ name: j.name, dir: f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '.', main: j.module ?? j.main ?? null, exports: j.exports ?? null }] : [] } catch { return [] }
  })
}

/** The npm packages an item's code imports (not relative paths, not Node's own), as shadcn's list, with the version the repository asks for when it says. */
export function npmDependencies(files, read, packages = [], ownNames = new Set()) {
  const found = new Set()
  const dirs = new Set(['package.json'])
  for (const f of files) {
    if (!/\.(tsx?|jsx?|mjs|cjs)$/.test(f.path)) continue
    const pkg = packages.filter((p) => p.dir !== '.' && f.path.startsWith(`${p.dir}/`)).sort((a, b) => b.dir.length - a.dir.length)[0]
    if (pkg) dirs.add(`${pkg.dir}/package.json`)
    for (const m of f.content.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
      const spec = m[1]
      if (spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('node:') || spec.startsWith('~')) continue
      const parts = spec.split('/'); const name = spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
      if (!ownNames.has(name)) found.add(name)
    }
  }
  // The version the repository asks for: the nearest package's own list first, then the root's.
  const asked = {}
  for (const p of [...dirs].reverse()) { try { const j = JSON.parse(read(p) ?? '{}'); for (const [k, v] of Object.entries({ ...j.peerDependencies, ...j.devDependencies, ...j.dependencies })) asked[k] ??= v } catch {} }
  // shadcn's format: a list of "name" or "name@version".
  return [...found].sort().map((n) => (asked[n] && !/^(workspace|file|link):/.test(asked[n]) ? `${n}@${asked[n]}` : n))
}

/** A file holding a credential must not go on the web. Returns the paths that do. */
export const secretsIn = (out) => Object.entries(out).flatMap(([name, text]) => {
  if (name === 'registry.json') return []
  const item = JSON.parse(text)
  return item.files.filter((f) => clean(f.content, f.path).removed).map((f) => f.path)
})

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
/** The registry's home page, for people: what it is, how to install, and every item with what it is for. `items`: [{ name, title, description, kind }]. */
export function registryPage({ system, base, items, built }) {
  const name = esc(system?.name ?? 'Design system'), root = base.replace(/\/+$/, '')
  const kind = (k) => items.filter((i) => i.kind === k)
  const card = (i) => `<li><div><strong>${esc(i.title || i.name)}</strong>${i.description ? `<span>${esc(i.description)}</span>` : ''}</div><code>npx alchemy-ds add ${esc(root)} ${esc(i.name)}</code></li>`
  const group = (title, list) => list.length ? `<h2>${title}</h2><ul class="items">${list.map(card).join('')}</ul>` : ''
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name}</title>
<style>:root{color-scheme:light dark}body{font:16px/1.55 system-ui,-apple-system,sans-serif;max-width:760px;margin:0 auto;padding:56px 20px;color:#1d1d1f;background:#fff}@media(prefers-color-scheme:dark){body{background:#161616;color:#eee}code,.items li{background:#222!important;border-color:#333!important}}
h1{font-size:34px;margin:0 0 4px}h2{font-size:20px;margin:36px 0 10px}p{margin:8px 0}.lead{color:#666;font-size:18px}code{font:13px ui-monospace,Menlo,monospace;background:#f3f3f3;padding:3px 7px;border-radius:6px;word-break:break-all}
.items{list-style:none;padding:0;margin:0;display:grid;gap:10px}.items li{border:1px solid #e3e3e3;border-radius:10px;padding:12px 14px;display:flex;flex-direction:column;gap:8px}.items span{display:block;color:#666;font-size:14px}.items code{align-self:flex-start}
.step{display:flex;gap:10px;margin:8px 0}.step b{flex:none;width:24px;height:24px;border-radius:50%;background:#1d1d1f;color:#fff;text-align:center;font-size:13px;line-height:24px}footer{margin-top:44px;color:#888;font-size:13px}a{color:inherit}</style>
<h1>${name}</h1><p class="lead">The components and design tokens of ${name}, ready to add to your own project.</p>
<h2>How to use it</h2>
<div class="step"><b>1</b><div>Open a terminal in your project.</div></div>
<div class="step"><b>2</b><div>Add the whole system:<br><code>npx alchemy-ds add ${esc(root)}</code></div></div>
<div class="step"><b>3</b><div>Or add one part, such as a single component. Each one below has its own command.</div></div>
<h2>Keeping it up to date</h2>
<p>The address is remembered in your project (<code>alchemy.json</code>), so you can leave it out. Run these in the same project.</p>
<div class="step"><b>1</b><div>See if there is a newer version:<br><code>npx alchemy-ds check</code></div></div>
<div class="step"><b>2</b><div>Preview what would change, without changing anything:<br><code>npx alchemy-ds update --diff</code></div></div>
<div class="step"><b>3</b><div>Update everything you installed, or only some items:<br><code>npx alchemy-ds update</code><br><code>npx alchemy-ds update button</code></div></div>
<p>Files you changed yourself are left alone, and anything that would be replaced is shown first.</p>
${group('Tokens', kind('tokens'))}${group('Components', kind('component'))}${group('Shared and styles', kind('other'))}
<footer>${built ? `Published ${esc(built)}. ` : ''}For tools and AI agents: <a href="${esc(`${root}/registry.json`)}">registry.json</a>.</footer></html>`
}

const run = (cmd, args, { cwd, timeout = 180000 } = {}) => new Promise((resolve, reject) => {
  execFile(cmd, args, { cwd, timeout, maxBuffer: 5e7, env: { ...process.env, VERCEL_ORG_ID: undefined, VERCEL_PROJECT_ID: undefined, CI: '1' } }, (err, stdout, stderr) => err ? reject(Object.assign(err, { stdout, stderr })) : resolve(String(stdout)))
})

/** The Netlify site called `project` (made when it does not exist yet): its id. */
export async function netlifySite(project, cwd, exec = run) {
  try { await exec('netlify', ['status'], { cwd, timeout: 30000 }) } catch (e) {
    fail(e.code === 'ENOENT' ? 'The Netlify command isn’t installed. In Terminal run: npm install -g netlify-cli' : 'Not signed in to Netlify on this Mac. In Terminal run: netlify login')
  }
  const list = await exec('netlify', ['api', 'listSites', '--data', JSON.stringify({ filter: 'all' })], { cwd, timeout: 60000 }).catch(() => '[]')
  try { const hit = JSON.parse(String(list)).find((s) => s.name === project); if (hit?.id) return hit.id } catch {}
  try {
    const made = String(await exec('netlify', ['sites:create', '--name', project, '--disable-linking'], { cwd, timeout: 60000 }))
    const id = /Site ID:\s*([0-9a-f-]{8,})/i.exec(made)?.[1]
    if (!id) fail('Netlify made the site but did not say its id. Open it in Netlify and publish again.')
    return id
  } catch (e) { if (e.name === 'EditError') throw e; fail(`Netlify could not make “${project}”: ${String(e.stderr || e.message).split('\n').filter((l) => /error|taken|exist/i.test(l)).slice(0, 2).join(' ').slice(0, 250) || 'try another name.'}`) }
}

/** Remote branches this Mac knows about, `main` first. */
export async function branches(dir) {
  const list = (await git(dir, ['branch', '-r', '--format=%(refname:short)']).catch(() => '')).split('\n').map((s) => s.trim()).filter((s) => s.startsWith('origin/') && !s.endsWith('/HEAD')).map((s) => s.slice(7))
  return [...new Set(['main', ...list.filter((b) => b !== 'main')])].filter((b) => b === 'main' || list.includes(b))
}

const NAME = /^[a-z0-9][a-z0-9-]{0,98}$/
const BRANCH = /^[A-Za-z0-9._/-]{1,100}$/

/**
 * Publish `branch` as the registry in Vercel project `project`. `exec` is replaceable for tests.
 * Returns { commit, message, branch, address, items, newer } where `newer` says the working copy has work that is not in the published commit.
 */
/** Files a component imports (nested components, shared styles) that the commit does not hold: publishing would give consumers a broken component. */
export const missingNested = (report) => [...new Set((report.unresolved ?? []).filter((u) => u.reason === 'file not readable' || u.reason === 'file not in the commit').map((u) => u.target ?? u.file))]

export async function publishRegistry({ dir, system, branch = 'main', project, baseUrl, host = 'vercel' }, { exec = run, gitFn = git, keep } = {}) {
  if (!['vercel', 'netlify'].includes(host)) fail('Choose Vercel or Netlify.')
  if (!NAME.test(project ?? '')) fail('Enter a Vercel project name: lower-case letters, digits and dashes.')
  if (!BRANCH.test(branch) || branch.startsWith('-') || branch.includes('..')) fail('That branch name can’t be used.')
  try { await gitFn(dir, ['fetch', '--quiet', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`], { timeout: 120000 }) } catch (e) {
    fail(`Could not read ${branch} on GitHub: ${e.message} Push it first, or pick another branch.`)
  }
  const ref = `refs/remotes/origin/${branch}`
  const commit = (await gitFn(dir, ['rev-parse', ref])).trim()
  const message = (await gitFn(dir, ['log', '-1', '--format=%s', commit])).trim().slice(0, 200)
  const head = (await gitFn(dir, ['rev-parse', 'HEAD']).catch(() => '')).trim()
  const dirty = (await gitFn(dir, ['status', '--porcelain']).catch(() => '')).trim().length > 0
  const newer = dirty || (head && head !== commit)
  const scratch = mkdtempSync(join(tmpdir(), 'alchemy-registry-'))
  try {
    const src = join(scratch, 'src'), site = join(scratch, 'site')
    mkdirSync(src); mkdirSync(join(site, 'r'), { recursive: true })
    // A clean copy of that commit: git writes the archive, tar unpacks it here. Shortcuts are skipped by the reader below.
    await new Promise((resolve, reject) => execFile('sh', ['-c', 'git -C "$1" -c core.hooksPath=/dev/null archive --format=tar "$2" | tar -x -C "$3"', 'sh', dir, commit, src], { timeout: 120000 }, (e) => e ? reject(e) : resolve()))
    const read = (p) => { if (!p || p.startsWith('/') || p.split('/').includes('..')) return null; try { const f = join(src, p); const s = lstatSync(f); return s.isFile() && s.size <= 1e6 ? readFileSync(f, 'utf8') : null } catch { return null } }
    const list = (await gitFn(dir, ['ls-tree', '-r', '--name-only', commit], { timeout: 60000 })).split('\n').filter(Boolean)
    const base = baseUrl ?? `https://${project}.${host === 'netlify' ? 'netlify' : 'vercel'}.app/r`
    const report = {}
    const out = buildRegistry({ system, list, baseUrl: base, report, read, meta: { version: commit.slice(0, 7), message, builtAt: new Date().toISOString() } })
    const missing = missingNested(report)
    if (missing.length) fail(`Not published: ${missing.length} component file${missing.length > 1 ? 's' : ''} a published component uses ${missing.length > 1 ? 'are' : 'is'} not in this commit (${missing.slice(0, 5).join(', ')}). Push them first.`)
    const bad = secretsIn(out)
    if (bad.length) fail(`Not published: ${bad.slice(0, 3).join(', ')} looks like it holds a password or key.`)
    for (const [name, text] of Object.entries(out)) writeFileSync(join(site, 'r', name), text)
    // The address people are given (…/r) must show something: a plain page that says what this is and how to install from it.
    const page = registryPage({ system, base, built: new Date().toISOString().slice(0, 10), items: Object.entries(out).filter(([n]) => n !== 'registry.json').map(([n, text]) => { const j = JSON.parse(text), name = n.replace(/\.json$/, ''); return { name, title: j.title, description: j.description, kind: name === 'tokens' ? 'tokens' : name === 'shared' || name === 'styles' ? 'other' : 'component' } }) })
    writeFileSync(join(site, 'index.html'), page); writeFileSync(join(site, 'r', 'index.html'), page)
    writeFileSync(join(site, 'vercel.json'), JSON.stringify({ buildCommand: null, installCommand: null, framework: null, outputDirectory: '.', headers: [{ source: '/r/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' }, { key: 'Access-Control-Allow-Origin', value: '*' }] }] }))
    if (keep) { keep(site); return { commit: commit.slice(0, 7), message, branch, address: base, items: Object.keys(out).length - 1, newer, skipped: report.skipped, unresolved: report.unresolved } }
    if (host === 'netlify') {
      writeFileSync(join(site, '_headers'), '/r/*\n  Cache-Control: public, max-age=0, must-revalidate\n  Access-Control-Allow-Origin: *\n')
      const id = await netlifySite(project, site, exec)
      try { await exec('netlify', ['deploy', '--prod', '--dir', site, '--site', id, '--no-build'], { cwd: site, timeout: 300000 }) } catch (e) { fail(`Netlify stopped: ${String(e.stderr || e.message).split('\n').filter((l) => /error|fail/i.test(l)).slice(0, 2).join(' ').slice(0, 300) || 'the deploy failed.'}`) }
      return { commit: commit.slice(0, 7), message, branch, address: base, items: Object.keys(out).length - 1, newer, skipped: report.skipped, unresolved: report.unresolved }
    }
    try { await exec('vercel', ['whoami'], { cwd: site, timeout: 30000 }) } catch (e) {
      fail(e.code === 'ENOENT' ? 'The Vercel command isn’t installed. In Terminal run: npm install -g vercel' : 'Vercel isn’t signed in on this Mac. In Terminal run: vercel login')
    }
    try {
      await exec('vercel', ['link', '--yes', '--project', project], { cwd: site })
      await exec('vercel', ['deploy', '--prod', '--yes'], { cwd: site, timeout: 300000 })
    } catch (e) { fail(`Vercel stopped: ${String(e.stderr || e.message).split('\n').filter((l) => /error/i.test(l)).slice(0, 2).join(' ').slice(0, 300) || 'the deploy failed.'}`) }
    return { commit: commit.slice(0, 7), message, branch, address: base, items: Object.keys(out).length - 1, newer, skipped: report.skipped, unresolved: report.unresolved }
  } finally { rmSync(scratch, { recursive: true, force: true }) }
}
