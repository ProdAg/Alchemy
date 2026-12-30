import { planStyle, readStyle } from '../../../lib/repo/style-edit.mjs'
import { planJsx, toEdit, classOf } from '../../../lib/repo/jsx-edit.mjs'
import { layerCode, styleImport, rulesText, stateRule, selectorOf, stateSelector, removeDecls, setRule } from '../../../lib/repo/layer-code.mjs'
import { planVanillaSlot } from '../../../lib/repo/vanilla-edit.mjs'
import { hasAttr } from '../../../lib/repo/jsx-edit.mjs'
import { usesOf } from '../../../lib/repo/uses.mjs'
import { SUFFIX } from '../../../lib/repo/state-selector.mjs'
import { execFile, execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, rmSync, realpathSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, join, dirname, relative } from 'node:path'
import { storeAt } from '../../../lib/store.mjs'
import { EditError } from '../../../lib/edits.mjs'
import { PORT } from '../../../lib/guard.mjs'
import { owners as githubOwners, createRepo } from '../../../lib/repo/github-create.mjs'
import { clone, destination, scaffold, status, commitAndPush, setRemote } from '../../../lib/repo/git.mjs'
import { plan as publishPlan, applyVersions, runRest } from '../../../lib/repo/publish.mjs'
import { parseRepo } from '../../../lib/import/repo.mjs'
import { storyCode, storyPath } from '../../../lib/repo/story-code.mjs'
import { publicUrl } from '../../../lib/repo/branch.mjs'
import { githubRights, npmRights, remoteState, updateFromGitHub } from '../../../lib/repo/remote.mjs'
import { planIndependent, makeIndependent, independenceCheck, leftovers } from '../../../lib/repo/independent.mjs'
import { standardiseStyling } from '../../../lib/repo/standardise.mjs'
import { startConvert, readReport as readConvertReport } from '../../../lib/repo/convert-run.mjs'
import { captureStories } from '../../../lib/repo/story-capture.mjs'
import { writeModel } from '../../../lib/repo/model-file.mjs'

/** What the Files view and the import review show about the own-package import rewrite. */
/** Whether the package a file belongs to (or the repository) uses Tailwind v3 or later, which writes arbitrary-property classes. */
function tailwindIn(dir, file) {
  let d = dirname(file)
  for (let i = 0; i < 8; i++) {
    const base = d === '.' ? dir : join(dir, d)
    try { const j = JSON.parse(readFileSync(join(base, 'package.json'), 'utf8')); const v = { ...j.dependencies, ...j.devDependencies, ...j.peerDependencies }.tailwindcss; if (v) return Number((/\d+/.exec(String(v)) ?? [0])[0]) >= 3 || v === 'latest' || v === 'next' } catch { /* no package.json here */ }
    if (d === '.' || d === '/') break
    d = dirname(d)
  }
  return false
}
const importsSummary = (i) => (i ? { changed: i.changed.length, relaxed: i.relaxed.length, unresolved: i.unresolved.slice(0, 40).map(({ file, spec, reason }) => ({ file, spec, reason })), unresolvedCount: i.unresolved.length, broken: i.broken.slice(0, 40), brokenCount: i.broken.length } : null)
import { clean } from '../../../lib/import/secrets.mjs'
import { openInEditor } from '../../../lib/repo/open.mjs'
import { runs, stories, indexProblem, findStorybook, previewOverrides } from '../../../lib/repo/run.mjs'
import { publishedTree } from '../../../lib/repo/published.mjs'
import { ensurePage, placePage } from '../../../lib/repo/coffee-components.mjs'
import { cleanA11y, svgSignature, cssOf } from '../../../lib/component-spec.mjs'
import { verifyFiles } from '../../../lib/repo/component-verify.mjs'
import { lookCheck, writeRealPage } from '../../../lib/repo/component-look.mjs'
import { writeDraft, discardDraft, draftComponent, saveComponent, readSave, clearSave, readSpec, specNames } from '../../../lib/repo/component-draft.mjs'
import { normalise } from '../../../lib/component-spec.mjs'
import { isGenerated } from '../../../lib/repo/generate-component.mjs'
import { readText } from '../../../lib/repo/read.mjs'
import { canonicalTokens, writeTokens, TOKEN_FORMATS } from '../../../lib/repo/token-writers.mjs'
import { readIcons } from '../../../lib/icons.mjs'
import { branches as registryBranches, publishRegistry } from '../../../lib/repo/registry.mjs'
import { SERVICES, allStatus, statusOf, startLogin as startServiceLogin, cancelLogin as cancelServiceLogin, installService, setupGit, disconnectedIds, setDisconnected, assertConnected, gitUsesGh, setGitUse } from '../../../lib/connections.mjs'
import { selectedAi, selectAi } from '../../../lib/ai/choice.mjs'
import { OTHER_TOOLS } from '../../../lib/ai/others.mjs'
import { vercelStatus, installVercel, startLogin, cancelLogin, nameFree, suggestName } from '../../../lib/repo/vercel.mjs'
import { checkRegistry } from '../../../lib/repo/registry-check.mjs'

export const dynamic = 'force-dynamic'
// One background push per system, kept while the page is used for other things: { state, branch, result, abort }.
const pushes = (globalThis.__alchemyPushes ??= new Map())

const checks = (globalThis.__alchemyChecks ??= new Map()) // the independence check, one per system
const root = () => process.env.ALCHEMY_STORE || /*turbopackIgnore: true*/ process.cwd()
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
// A folder is chosen in the Mac's own window, so the page never sends a path.
const picks = (globalThis.__alchemyPicks ??= new Map())
// Test servers only (never the user's app on 3441).
const testFolder = PORT !== 3441 ? process.env.ALCHEMY_TEST_FOLDER : null
const testRepos = PORT !== 3441 && process.env.ALCHEMY_TEST_CLONES ? JSON.parse(process.env.ALCHEMY_TEST_CLONES) : {}

const chooseFolder = () => new Promise((resolve, reject) => {
  if (testFolder) return resolve(testFolder)
  execFile('osascript', ['-e', 'POSIX path of (choose folder with prompt "Choose where to put the working copy")'], { timeout: 300000 }, (err, out) => {
    if (err) return reject(new EditError(/-128/.test(String(err.message)) ? 'No folder chosen.' : 'The folder window couldn’t open.'))
    resolve(out.trim())
  })
})

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'system'

export async function POST(req) {
  if (!req.headers.get('content-type')?.startsWith('application/json')) return reply({ error: 'JSON only' }, 415)
  const text = await req.text()
  if (text.length > 20000) return reply({ error: 'The request is too large.' }, 413)
  let body
  try { body = JSON.parse(text) } catch { return reply({ error: 'The request could not be read.' }, 400) }
  const store = storeAt(root())
  let { action, id } = body ?? {}
  try {
    if (action === 'connections-status') return reply({ services: SERVICES.map(({ id, group, label, install, note, bin }) => ({ id, group, label, bin, note: note ?? null, installNpm: install?.npm ?? null, installCommand: install?.command ?? null, installDocs: install?.docs ?? null })), status: (await allStatus()).map((s) => (disconnectedIds().includes(s.id) ? { ...s, state: 'disconnected' } : s)), gitPushes: await gitUsesGh(), ai: selectedAi(), aiLimits: Object.fromEntries(Object.entries(OTHER_TOOLS).map(([k, v]) => [k, { verified: v.verified, limits: v.limits }])) })
    if (action === 'prereqs') { // what the app needs on this Mac besides itself: Git (clone, commit, push) and Node with npm (install and run a repository's preview)
      const has = (cmd, args) => new Promise((ok) => execFile(cmd, args, { timeout: 8000 }, (err, out) => ok(err ? null : String(out).trim().split('\n')[0])))
      const [git, node] = await Promise.all([has('git', ['--version']), has('node', ['--version'])])
      return reply({ git, node })
    }
    if (action === 'ai-status') { // is any AI tool connected? (the start-up window; AI steps stand in for it in tests, so it is not required there)
      const sts = await Promise.all(['claude', 'codex'].map((id) => statusOf(id).then((st) => (disconnectedIds().includes(st.id) ? { ...st, state: 'disconnected' } : st)).catch(() => ({ id, state: 'missing' }))))
      return reply({ required: !process.env.ALCHEMY_AI, ready: sts.some((x) => x.state === 'connected'), ai: selectedAi(), status: sts })
    }
    if (action === 'connection-status') { const st = await statusOf(String(body.service ?? '')); return reply(disconnectedIds().includes(st.id) ? { ...st, state: 'disconnected' } : st) }
    if (action === 'connection-login') return reply(await startServiceLogin(String(body.service ?? ''), { scope: body.scope === true }))
    if (action === 'connection-login-cancel') { cancelServiceLogin(String(body.service ?? '')); return reply({ cancelled: true }) }
    if (action === 'connection-disconnect') { try { setDisconnected(String(body.service ?? ''), true); cancelServiceLogin(String(body.service ?? '')) } catch (e) { return reply({ error: e.message }, 400) } return reply({ ok: true }) }
    if (action === 'connection-connect') { try { setDisconnected(String(body.service ?? ''), false) } catch (e) { return reply({ error: e.message }, 400) } return reply(await statusOf(String(body.service ?? ''))) }
    if (action === 'connection-git-use') return reply(await setGitUse(body.on === true))
    if (action === 'connection-install') return reply(await installService(String(body.service ?? '')))
    if (action === 'connection-setup-git') return reply(await setupGit())
    if (action === 'ai-select') { try { return reply({ ai: selectAi(String(body.tool ?? '')) }) } catch (e) { return reply({ error: e.message }, 400) } }
    if (action === 'vercel-status') return reply(await vercelStatus())
    if (action === 'vercel-install') return reply(await installVercel())
    if (action === 'vercel-login') return reply(await startLogin())
    if (action === 'vercel-login-cancel') { cancelLogin(); return reply({ cancelled: true }) }
    if (action === 'vercel-name') return reply({ ...(await nameFree(String(body.name ?? ''))), suggestion: suggestName(body.system) })
    if (action === 'registry-check') return reply(await checkRegistry(body.address))
    if (action === 'pick') {
      const path = realpathSync(await chooseFolder())
      const pick = randomBytes(12).toString('hex')
      picks.set(pick, path)
      return reply({ pick, label: basename(path) })
    }
    if (action === 'start') {
      const name = String(body.name ?? '').trim()
      if (!name || name.length > 60) return reply({ error: 'Enter a name.', field: 'name' }, 400)
      const parent = picks.get(body.pick)
      if (!parent) return reply({ error: 'Choose a folder first.', field: 'folder' }, 400)
      const dir = destination(parent, slug(name))
      let sid = slug(name), n = 1
      while (store.ids().includes(sid) || existsSync(join(root(), 'deleted', sid))) sid = `${slug(name)}-${++n}`
      await scaffold(dir)
      mkdirSync(join(root(), 'imports'), { recursive: true })
      store.writeImport(sid, { id: sid, name, repo: { dir, url: null } })
      const { system } = store.repo.sync(sid)
      picks.delete(body.pick)
      return reply({ systemId: sid, system: { ...system, id: sid, report: '' } })
    }
    if (action === 'create') {
      // mode "create": a new code base made from this one (renamed, unlinked, saved to a new repository). mode "keep": carry on with the
      // existing code base: same repository and names, nothing renamed, optionally an existing clone on this Mac (Change 25).
      const name = String(body.name ?? '').trim(), url = String(body.url ?? '').trim()
      const keep = body.mode === 'keep', scope = String(body.scope ?? '').slice(0, 60)
      if (!name || name.length > 60) return reply({ error: 'Enter a name.', field: 'name' }, 400)
      if (!parseRepo(url)) return reply({ error: 'Enter a GitHub repository link.', field: 'link0' }, 400)
      const parent = picks.get(body.pick)
      if (!parent) return reply({ error: keep && body.existing ? 'Choose the clone first.' : 'Choose a folder first.', field: 'folder' }, 400)
      if (!keep && !/[a-z0-9]/i.test(scope)) return reply({ error: 'Choose a scope for the new package names.', field: 'scope' }, 400)
      const own = keep && body.existing === true
      // Links that are not the repository are kept with the system for later features (documentation and guidance for AI agents). Nothing is fetched from them now.
      const extra = (Array.isArray(body.extra) ? body.extra : []).slice(0, 8).map((u) => { try { const x = new URL(String(u)); if (!/^https?:$/.test(x.protocol)) return null; x.username = ''; x.password = ''; return x.toString().slice(0, 300) } catch { return null } }).filter(Boolean)
      const dir = own ? parent : destination(parent, slug(name)) // the folder is named after the system, not the repository
      let sid = slug(name), n = 1
      while (store.ids().includes(sid) || existsSync(join(root(), 'deleted', sid))) sid = `${slug(name)}-${++n}`
      const source = testRepos[`${parseRepo(url).owner}/${parseRepo(url).name}`]
      if (own) {
        // A clone already on this Mac must be a clone of this repository, with nothing waiting to be pushed.
        const git = (...a) => execFileSync('git', ['-C', dir, ...a], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
        let remote = ''; try { remote = git('remote', 'get-url', 'origin') } catch { return reply({ error: 'That folder isn’t a git clone.', field: 'folder' }, 400) }
        if (publicUrl(remote).toLowerCase() !== publicUrl(url).toLowerCase()) return reply({ error: `That folder is a clone of ${publicUrl(remote).replace(/^https:\/\/github\.com\//, '')}, not of this repository.`, field: 'folder' }, 400)
        let ahead = 0; try { ahead = Number(git('rev-list', '--count', '@{u}..HEAD')) || 0 } catch {}
        if (ahead) return reply({ error: `That clone has ${ahead} commit${ahead === 1 ? '' : 's'} not pushed yet. Push them first.`, field: 'folder' }, 400)
      } else await clone(source ?? url, dir, { local: !!source })
      mkdirSync(join(root(), 'imports'), { recursive: true })
      store.writeImport(sid, { id: sid, name, repo: { dir, url, mode: keep ? 'kept' : 'created', ...(keep ? {} : { scope }), ...(extra.length ? { extra } : {}) } })
      let system
      try {
        system = store.repo.sync(sid).system
        if (!system.tokens.length) throw new EditError('No CSS variables found. Only CSS variables can be edited for now.')
      } catch (e) {
        rmSync(join(root(), 'imports', `${sid}.json`), { force: true })
        rmSync(store.dataDir(sid), { recursive: true, force: true })
        if (!own) rmSync(dir, { recursive: true, force: true })
        throw e
      }
      picks.delete(body.pick)
      if (!keep) {
        // Create: new names everywhere, and the link to the original's repository is cut, so the first Commit and push asks for a new one.
        // A failure is recorded, never swallowed: the review shows it and the Files view offers Make independent again.
        const f = join(root(), 'raw/repos', sid, 'independent.json'); mkdirSync(dirname(f), { recursive: true })
        try {
          const r = makeIndependent(dir, { scope })
          writeFileSync(f, JSON.stringify({ oldScope: r.oldScope, scope: r.scope, packages: r.packages, renames: r.map.length, examples: r.map.slice(0, 6), copies: r.copies.map((c) => ({ name: c.name, to: c.to, available: c.available, why: c.why })), files: r.touched.length, lockfiles: r.lockfiles, left: r.left, changed: r.changed.length, copied: r.copied, lockfileNote: r.lockfileNote, imports: importsSummary(r.imports), at: new Date().toISOString() }))
        } catch (e) { try { writeFileSync(f, JSON.stringify({ failed: String(e?.message ?? e).slice(0, 300), at: new Date().toISOString() })) } catch {} }
        // Change 35: a clone is ours to shape, so its styling moves to the standard method (CSS modules). A failure leaves the files as they were and is recorded.
        try { standardiseStyling({ root: root(), id: sid, dir }) } catch (e) { try { const sf = join(root(), 'raw/repos', sid, 'standardise.json'); writeFileSync(sf, JSON.stringify({ failed: String(e?.message ?? e).slice(0, 300), at: new Date().toISOString() })) } catch {} }
        try { execFileSync('git', ['-C', dir, 'remote', 'remove', 'origin'], { stdio: 'ignore' }) } catch {}
        system = store.repo.sync(sid).system
      }
      // Components are listed in the background; the screen shows tokens now and follows.
      // Create: then tidy up and write the system's own documentation. Keep: the files are the developers' own, so the documentation is only recorded as it is.
      // Broken links and imports are explained first (and, for a Create import, fixed), so the component list and the documentation see the repaired files.
      Promise.resolve(store.repo.repair(sid, body.model, { keep }).catch(() => {})).then(() => store.repo.findComponents(sid, body.model)).finally(() => { if (keep) { try { store.repo.adoptDocs(sid) } catch {} return } try { store.repo.tidy(sid) } catch {} return store.repo.rewriteDocs(sid, body.model) }).then(() => store.repo.writeGuidelines(sid, body.model)).catch(() => {})
      // The tick box on the import form is the approval for what the risk screen lists: install, the packages' own builds, Storybook.
      // It starts before the reply, so the preview already says "Building packages" when the first screen opens.
      if (body.setup === true) { try { const r = runs({ root: root() }); await r.start({ id: sid, dir, hash: r.screen(dir).hash }) } catch {} }
      return reply({ systemId: sid, system: { ...system, id: sid, report: '' } })
    }
    // The published copy of a system runs its own Storybook under the id `<id>~published` (Change 22); only the run actions take it.
    const published = typeof id === 'string' && id.endsWith('~published')
    const runId = id
    if (published && !String(action).startsWith('run-')) return reply({ error: 'That system isn’t a working copy.' }, 400)
    if (published) id = id.slice(0, -'~published'.length)
    if (typeof id !== 'string' || !store.isRepo(id)) return reply({ error: 'That system isn’t a working copy.' }, 400)
    const dir = store.repo.look(id).dir
    let runDir = dir
    if (published) {
      const t = await publishedTree({ root: root(), id, dir })
      if (!t) return reply({ error: 'Nothing is published yet.' }, 400)
      runDir = t.dir
    }
    if (action === 'style-now') return reply(readStyle({ dir, file: String(body.file ?? ''), prop: body.prop, selector: String(body.selector ?? '') }))
    if (action === 'style-plan') {
      const list = Array.isArray(body.changes) ? body.changes.slice(0, 6) : [body]
      const edits = []
      let selector = ''
      const port = runs({ root: root() }).status(runId).port
      for (const c of list) {
        // A vanilla-extract style comes from a generated sheet; its text (read from the preview server) tells which style a class number stands for.
        const vfile = String(c?.file ?? '')
        const sheet = port && /\.css\.(ts|js)\.vanilla\.css$/.test(vfile.split('?')[0]) && vfile.startsWith(`${dir}/`) ? await fetch(`http://127.0.0.1:${port}/@fs${vfile.split('?')[0].split('/').map(encodeURIComponent).join('/')}`).then((r) => r.text()).catch(() => '') : ''
        // From the Build tab's layers there is no rule yet, only the element's classes and the sheets that style it: try each vanilla-extract sheet for one of its classes.
        let found = null
        if (!vfile && port && Array.isArray(c?.classes) && Array.isArray(c?.files)) {
          for (const cls of [null]) { // one try per sheet: the writer picks the class (the one whose rule sets the property, else the base style), not the last class
            for (const f of c.files.map(String).filter((x) => /\.css\.(ts|js)\.vanilla\.css(\?|$)/.test(x) && x.startsWith(`${dir}/`))) {
              const text = await fetch(`http://127.0.0.1:${port}/@fs${f.split('?')[0].split('/').map(encodeURIComponent).join('/')}`).then((r) => r.text()).catch(() => '')
              const p = planStyle({ dir, sheet: text, file: f.split('?')[0], prop: c?.prop, value: c?.value, selector: '', classes: c.classes })
              if (p?.edit) { found = p; break }
            }
            if (found) break
          }
        }
        // A part with no class of its own (or none with a style of its own): its nearest classed ancestor's vanilla-extract style gets a rule for that tag (`& span`).
        if (!found && !vfile && port && Array.isArray(c?.trail)) {
          const sheets = (() => { try { return execFileSync('git', ['-C', dir, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '*.css.ts', '*.css.js']).toString().split('\0').filter((x) => x && !/node_modules/.test(x)) } catch { return [] } })()
          const tr = c.trail.slice(0, 7).map((t) => ({ tag: String(t?.tag ?? '').slice(0, 30), classes: Array.isArray(t?.classes) ? t.classes.filter((x) => typeof x === 'string' && /^[\w-]{1,120}$/.test(x)) : [] }))
          outer: for (let i = 1; i < tr.length; i++) {
            const tags = tr.slice(0, i).reverse().map((x) => x.tag).filter((x) => /^[a-z][a-z0-9-]*$/.test(x))
            if (!tags.length || !tr[i].classes.length) continue
            for (const cls of [...tr[i].classes].reverse()) for (const rel of sheets) {
              const abs = `${dir}/${rel}`, text = await fetch(`http://127.0.0.1:${port}/@fs${`${abs}.vanilla.css`.split('/').map(encodeURIComponent).join('/')}`).then((r) => r.ok ? r.text() : '').catch(() => '')
              if (!text.includes(`.${cls}`)) continue
              const p = planStyle({ dir, sheet: text, file: `${abs}.vanilla.css`, prop: c?.prop, value: c?.value, selector: `.${cls.replace(/[^\w-]/g, '')}`, classes: [cls], descend: tags.join(' ') })
              if (p?.edit) { found = p; break outer }
            }
          }
        }
        const planned = found ?? planStyle({ dir, sheet, file: String(c?.file ?? ''), prop: c?.prop, declared: c?.declared, value: c?.value, selector: String(c?.selector ?? ''), trail: Array.isArray(c?.trail) ? c.trail.slice(0, 7).map((t) => ({ tag: String(t?.tag ?? '').slice(0, 30), classes: Array.isArray(t?.classes) ? t.classes.filter((x) => typeof x === 'string' && /^[\w-]{1,120}$/.test(x)).slice(0, 8) : [] })) : [], files: Array.isArray(c?.files) ? c.files.filter((x) => typeof x === 'string').slice(0, 12) : [], classes: Array.isArray(c?.classes) ? c.classes.filter((x) => typeof x === 'string' && /^[\w-]{1,120}$/.test(x)).slice(0, 8) : [] })
        if (planned.error) return reply({ error: planned.error })
        edits.push(planned.edit); selector = planned.selector ?? selector
      }
      return reply({ edit: edits[0], edits, selector, rows: store.repo.checkCode(id, edits) })
    }
    // Change 36: one exact edit of one element of a component's JSX, found by the mark the preview put on it (data-src="file:line:col"). Returns an edit for code-check / code-apply.
    if (action === 'jsx-plan') {
      const file = String(body.file ?? '')
      if (!store.repo.codeFiles(id).has(file) || !/\.(jsx|tsx)$/.test(file)) return reply({ error: 'That file is not one of this component\u2019s files.' })
      let code; try { code = readFileSync(join(dir, file), 'utf8') } catch { return reply({ error: 'That file could not be read.' }) }
      const r = planJsx({ code, file, line: body.line, col: body.col, op: String(body.op ?? ''), args: body.args && typeof body.args === 'object' ? body.args : {} })
      if (r.error) return reply({ error: r.error })
      return reply({ edit: r.edit, rows: store.repo.checkCode(id, [r.edit]) })
    }
    // Change 36 (E11): the override pattern. An element drawn several times by the same code (items of a list, a nested component used in more than one place) gets a style for
    // one of them only: a rule in the open component's stylesheet that names the element's class and its position (`.root .item:nth-child(2)`), or a Tailwind variant. The shared code stays as it is.
    if (action === 'override-plan') {
      const t = body.target ?? {}, r0 = body.root ?? {}, file = String(t.file ?? ''), rootFile = String(r0.file ?? ''), allowed = store.repo.codeFiles(id), nth = body.nth == null ? 0 : Math.floor(Number(body.nth))
      if (!allowed.has(file) || !allowed.has(rootFile) || !/\.(jsx|tsx)$/.test(file) || !/\.(jsx|tsx)$/.test(rootFile) || !(nth >= 0 && nth <= 999)) return reply({ error: 'Claude writes this change for one item.' })
      const css = body.css && typeof body.css === 'object' ? Object.fromEntries(Object.entries(body.css).slice(0, 20).map(([k, v]) => [String(k), String(v)])) : {}
      if (!Object.keys(css).length || Object.entries(css).some(([k, v]) => !/^[a-z][a-z-]*$/.test(k) || !/^[\w\s.#%/(),:+*-]{1,80}$/.test(v))) return reply({ error: 'That value cannot be written for one item.' })
      let code, rootCode; try { code = readFileSync(join(dir, file), 'utf8'); rootCode = readFileSync(join(dir, rootFile), 'utf8') } catch { return reply({ error: 'That file could not be read.' }) }
      const cls = classOf(code, file, Number(t.line), Number(t.col))
      if (nth && tailwindIn(dir, file) && cls.plain && !styleImport(rootCode)) {
        const r = planJsx({ code, file, line: Number(t.line), col: Number(t.col), op: 'tailwind', args: { css, state: nth ? `[&:nth-child(${nth})]` : '' } })
        if (r.error) return reply({ error: r.error })
        return reply({ edits: [r.edit], rows: store.repo.checkCode(id, [r.edit]) })
      }
      const style = styleImport(rootCode); if (!style) return reply({ error: 'This component has no stylesheet of its own to put the override in.' })
      const cssFile = join(dirname(rootFile), style.file).split('\\').join('/')
      if (!allowed.has(cssFile)) return reply({ error: 'The stylesheet is not one of this component\u2019s files.' })
      let cssText; try { cssText = readFileSync(join(dir, cssFile), 'utf8') } catch { return reply({ error: 'The stylesheet could not be read.' }) }
      if (file !== rootFile && cls.module) return reply({ error: 'The item is styled by another component\u2019s own stylesheet, so Claude writes this.' })
      const rootSel = selectorOf(classOf(rootCode, rootFile, Number(r0.line), Number(r0.col)), style.name), itemSel = selectorOf(cls, style.name)
      if (!rootSel || !itemSel) return reply({ error: 'The item or the component has no class of its own, so Claude writes this.' })
      // The item's parent, when it has a class of its own in this stylesheet's code: the rule names it, so the same class at the same position in another parent is not touched.
      let parentSel = ''
      const pm = body.parent
      if (pm && String(pm.file ?? '') === rootFile) { const pc = classOf(rootCode, rootFile, Number(pm.line), Number(pm.col)), ps = selectorOf(pc, style.name); if (ps && ps !== rootSel) parentSel = `${ps} > ` }
      const edits = [toEdit(cssFile, cssText, setRule(cssText, `${rootSel} ${parentSel}${itemSel}${nth ? `:nth-child(${nth})` : ''}`, css))]
      return reply({ edits, rows: store.repo.checkCode(id, edits) })
    }
    // Change 36 (E5): how each marked element is styled when it is not a stylesheet rule: 'inline' (it has a style object) or 'tailwind' (a Tailwind repository, classes written in the JSX and no rule for them in the component's stylesheet). Those layers are written by the app at Save, never by the live stylesheet writer.
    if (action === 'style-methods') {
      const allowed = store.repo.codeFiles(id), out = {}, cache = new Map()
      for (const m of (Array.isArray(body.marks) ? body.marks : []).slice(0, 300)) {
        const file = String(m?.file ?? ''); if (!allowed.has(file) || !/\.(jsx|tsx)$/.test(file)) continue
        let t = cache.get(file); if (!t) { let code = null; try { code = readFileSync(join(dir, file), 'utf8') } catch { /* unreadable */ } const st = code && styleImport(code); let css = ''; if (st) { try { css = readFileSync(join(dir, dirname(file), st.file), 'utf8') } catch { /* no stylesheet */ } } t = { code, css, tw: tailwindIn(dir, file) }; cache.set(file, t) }
        if (!t.code) continue
        const [line, col] = [Number(m.line), Number(m.col)]
        if (hasAttr(t.code, file, line, col, 'style')) { out[String(m.id)] = 'inline'; continue }
        if (!t.tw) continue
        const c = classOf(t.code, file, line, col)
        if (c.plain && !c.plain.some((x) => new RegExp(`\\.${x.replace(/[^\w-]/g, '')}(?![\\w-])`).test(t.css))) out[String(m.id)] = 'tailwind'
      }
      return reply({ methods: out })
    }
    // Change 36 (E5): a style on one element when the component is not styled by a stylesheet rule: into its inline style object, or (Tailwind) as arbitrary-property classes. States only as Tailwind variants on the element itself.
    if (action === 'style-element-plan') {
      const file = String(body.file ?? ''), allowed = store.repo.codeFiles(id), state = ['hover', 'focus', 'active'].includes(body.state) ? body.state : ''
      if (!allowed.has(file) || !/\.(jsx|tsx)$/.test(file)) return reply({ error: 'That file is not one of this component\u2019s files.' })
      let code; try { code = readFileSync(join(dir, file), 'utf8') } catch { return reply({ error: 'That file could not be read.' }) }
      const css = body.css && typeof body.css === 'object' ? Object.fromEntries(Object.entries(body.css).slice(0, 20).map(([k, v]) => [String(k), String(v)])) : {}
      const unset = Array.isArray(body.unset) ? body.unset.slice(0, 20).map(String) : []
      const [line, col] = [Number(body.line), Number(body.col)]
      let op, args
      if (state || unset.length) { if (!tailwindIn(dir, file)) return reply({ error: 'This style cannot be written for a state here, so Claude writes it.' }); op = 'tailwind'; args = { css, state, unset } }
      else if (hasAttr(code, file, line, col, 'style')) { op = 'inline'; args = { css } }
      else if (tailwindIn(dir, file)) { op = 'tailwind'; args = { css, state: '' } }
      else return reply({ error: 'This element has no inline style and the component is not styled with Tailwind, so Claude writes it.' })
      const r = planJsx({ code, file, line, col, op, args })
      if (r.error) return reply({ error: r.error })
      return reply({ edit: r.edit, edits: [r.edit], rows: store.repo.checkCode(id, [r.edit]) })
    }
    // Change 36 (E13): how many places use the component whose code a nested layer comes from.
    if (action === 'component-uses') {
      const file = String(body.file ?? ''), allowed = store.repo.codeFiles(id)
      if (!allowed.has(file)) return reply({ error: 'That file is not one of this system\u2019s component files.' })
      const c = (store.repo.look(id).system.components ?? []).find((x) => (x.files ?? []).includes(file))
      const name = String(c?.name ?? '').replace(/\s+/g, '') || basename(file).replace(/\..*$/, '')
      const read = (p) => { if (!allowed.has(p)) return null; try { return readFileSync(join(dir, p), 'utf8') } catch { return null } }
      return reply({ name: c?.name ?? name, ...usesOf({ file, name, files: [...allowed], read }) })
    }
    // Change 36: a layer added in the Build tab (text or frame, with what is inside it) written as JSX next to the element it belongs to, plus a style rule in the component's stylesheet.
    if (action === 'layer-add-plan') {
      const file = String(body.file ?? ''), allowed = store.repo.codeFiles(id)
      if (!allowed.has(file) || !/\.(jsx|tsx)$/.test(file)) return reply({ error: 'That file is not one of this component\u2019s files.' })
      const count = (n) => 1 + (Array.isArray(n?.children) ? n.children.reduce((a, c) => a + count(c), 0) : 0)
      if (!body.node || typeof body.node !== 'object' || count(body.node) > 40) return reply({ error: 'That layer could not be read.' })
      let code; try { code = readFileSync(join(dir, file), 'utf8') } catch { return reply({ error: 'That file could not be read.' }) }
      const style = styleImport(code)
      let cssFile = null, cssText = ''
      if (style) { cssFile = join(dirname(file), style.file).split('\\').join('/'); if (!allowed.has(cssFile)) return reply({ error: 'The stylesheet is not one of this component\u2019s files.' }); try { cssText = readFileSync(join(dir, cssFile), 'utf8') } catch { return reply({ error: 'The stylesheet could not be read.' }) } }
      const taken = new Set([...cssText.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1]))
      // Icons are drawn as inline svg from the system's icon library; a nested component is a tag plus an import of its file.
      const useIcons = new Set(), useComps = new Set(); const scan = (n) => { if (n?.type === 'icon' && n.icon) useIcons.add(String(n.icon)); if (n?.type === 'component' && n.component) useComps.add(String(n.component)); (n?.children ?? []).forEach(scan) }; scan(body.node)
      const ctx = { icons: {}, components: {} }
      if (useIcons.size) for (const i of readIcons({ root: root(), id, repoDir: dir }).icons) if (useIcons.has(i.name)) ctx.icons[i.name] = i.svg
      for (const name of useComps) {
        const comp = (store.repo.look(id).system.components ?? []).find((c) => c.name === name), cf = comp?.files?.find((f) => /\.(tsx|jsx)$/.test(f) && !/\.(stories|test|spec)\./.test(f))
        if (!cf || cf === file) continue
        let ctext = ''; try { ctext = readFileSync(join(dir, cf), 'utf8') } catch { continue }
        const named = new RegExp(`export\\s+(?:function|const|class)\\s+${name}\\b`).test(ctext) || new RegExp(`export\\s*\\{[^}]*\\b${name}\\b`).test(ctext)
        if (!named && !/export\s+default/.test(ctext)) continue
        let rel = relative(dirname(file), cf.replace(/\.(tsx|jsx)$/, '')).split('\\').join('/'); if (!rel.startsWith('.')) rel = './' + rel
        ctx.components[name] = { from: rel, named }
      }
      // A layer made while a state was chosen needs the root element's class and how each state shows on it.
      if (body.states && typeof body.states === 'object' && body.root && String(body.root.file ?? '') === file) {
        const ok = {}
        for (const [sid, st] of Object.entries(body.states).slice(0, 12)) {
          if (!st || !['hover', 'focus', 'active', 'attr'].includes(st.kind)) continue
          if (st.kind === 'attr' && (!SUFFIX.test(String(st.suffix ?? '')) || [...String(st.suffix).matchAll(/\.([A-Za-z_][\w-]*)/g)].some((m) => !new RegExp(`\\.${m[1]}(?![\\w-])`).test(cssText)))) continue
          ok[sid] = { kind: st.kind, suffix: st.kind === 'attr' ? String(st.suffix) : null }
        }
        ctx.stateInfo = ok; ctx.rootSel = style ? selectorOf(classOf(code, file, Number(body.root.line), Number(body.root.col)), style.name) : null
      }
      const made = layerCode(body.node, style ?? { kind: 'plain' }, taken, basename(file).replace(/\.[jt]sx$/, '').replace(/[A-Z]/g, (c, i) => (i ? '-' : '') + c.toLowerCase()), ctx)
      if (made.error) return reply({ error: made.error })
      if (made.rules.length && !style) return reply({ error: 'This component has no stylesheet of its own to put the new styles in.' })
      const r = planJsx({ code, file, line: body.line, col: body.col, op: 'add', args: { snippet: made.jsx, where: body.where === 'before' ? 'before' : 'end' } })
      if (r.error) return reply({ error: r.error })
      const edits = [r.edit]
      const lines = code.split('\n'), lastImport = lines.map((l, i) => [l, i]).filter(([l]) => /^import\s/.test(l)).pop()
      const wanted = made.imports.filter((m) => !new RegExp(`^import[^\\n]*\\b${m.name}\\b[^\\n]*from`, 'm').test(code)).map((m) => (m.named ? `import { ${m.name} } from '${m.from}'` : `import ${m.name} from '${m.from}'`))
      if (wanted.length) edits.push(lastImport ? { file, find: lastImport[0], replace: `${lastImport[0]}\n${wanted.join('\n')}` } : { file, find: lines[0], replace: `${wanted.join('\n')}\n${lines[0]}` })
      if (made.rules.length) edits.push(toEdit(cssFile, cssText, `${cssText}${cssText.endsWith('\n') || !cssText ? '' : '\n'}${rulesText(made.rules)}\n`))
      return reply({ edits, rows: store.repo.checkCode(id, edits) })
    }
    // Change 36: a style edited while a browser state (Hover, Focus, Pressed) is chosen becomes a rule for that state in the component's stylesheet.
    if (action === 'state-style-plan') {
      const t = body.target ?? {}, r0 = body.root ?? {}, file = String(t.file ?? ''), allowed = store.repo.codeFiles(id)
      if (!allowed.has(file) || file !== String(r0.file ?? '') || !/\.(jsx|tsx)$/.test(file)) return reply({ error: 'The layer and the component\u2019s own element are not in one file, so Claude writes this.' })
      let code; try { code = readFileSync(join(dir, file), 'utf8') } catch { return reply({ error: 'That file could not be read.' }) }
      // vanilla-extract (E5): the component's own element is styled by `styles.name` from a *.css.ts file: the state goes into that style's object.
      { const vx = /import\s+(?:\*\s+as\s+(\w+)|\{[^}]*\})\s+from\s+['"](\.[^'"]*?\.css)['"]/.exec(code), pseudo = { hover: ':hover', focus: ':focus', active: ':active' }[body.state]
        if (vx && vx[1] && pseudo && t.line === r0.line && t.col === r0.col && !(Array.isArray(body.unset) && body.unset.length)) {
          const c = classOf(code, file, Number(r0.line), Number(r0.col)), rel = join(dirname(file), `${vx[2]}.ts`).split('\\').join('/')
          if (c.module === vx[1] && allowed.has(rel)) {
            const css = Object.fromEntries(Object.entries(cssOf(body.style && typeof body.style === 'object' ? body.style : {})).filter(([k]) => k !== 'boxSizing').map(([k, v]) => [k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`), v]))
            const r = planVanillaSlot({ dir, rel, name: c.name, pseudo, style: css })
            if (r.error) return reply({ error: r.error })
            return reply({ edits: r.edits, rows: store.repo.checkCode(id, r.edits) })
          }
        } }
      const style = styleImport(code); if (!style) return reply({ error: 'This component has no stylesheet of its own to put the state in.' })
      const cssFile = join(dirname(file), style.file).split('\\').join('/')
      if (!allowed.has(cssFile)) return reply({ error: 'The stylesheet is not one of this component\u2019s files.' })
      let cssText; try { cssText = readFileSync(join(dir, cssFile), 'utf8') } catch { return reply({ error: 'The stylesheet could not be read.' }) }
      const rootSel = selectorOf(classOf(code, file, Number(r0.line), Number(r0.col)), style.name), targetSel = selectorOf(classOf(code, file, Number(t.line), Number(t.col)), style.name)
      if (!rootSel || !targetSel) return reply({ error: 'One of the two elements has no class of its own, so Claude writes this.' })
      // A prop value or a state such as Disabled: the root element in the class or attribute the preview saw it take (every class it names must exist in the stylesheet).
      const suffix = body.state === 'attr' ? String(body.suffix ?? '') : null
      if (body.state === 'attr' && (!SUFFIX.test(suffix) || [...suffix.matchAll(/\.([A-Za-z_][\w-]*)/g)].some((m) => !new RegExp(`\\.${m[1]}(?![\\w-])`).test(cssText)))) return reply({ error: 'This state is not written with a class or attribute this component\u2019s stylesheet uses, so Claude writes it.' })
      if (Array.isArray(body.unset) && body.unset.length) { // styles taken away in this state: out of the rule that holds them
        const props = body.unset.slice(0, 20).map((x) => String(x)).filter((x) => /^[a-z-]+$/.test(x))
        const un = removeDecls(cssText, stateSelector({ state: String(body.state ?? ''), suffix, rootSel, targetSel }), props)
        if (un.error) return reply({ error: un.error })
        const edits = [toEdit(cssFile, cssText, un.text)]
        return reply({ edits, rows: store.repo.checkCode(id, edits) })
      }
      const rule = stateRule({ state: String(body.state ?? ''), suffix, rootSel, targetSel, style: body.style && typeof body.style === 'object' ? body.style : {} })
      if (rule.error) return reply({ error: rule.error })
      const edits = [toEdit(cssFile, cssText, `${cssText}${cssText.endsWith('\n') || !cssText ? '' : '\n'}${rule.text}\n`)]
      return reply({ edits, rows: store.repo.checkCode(id, edits) })
    }
    if (action === 'code-check' || action === 'code-apply') {
      const edits = Array.isArray(body.edits) ? body.edits.slice(0, 60).map((e) => ({ file: e?.file, find: e?.find, replace: e?.replace })) : null
      if (!edits || !edits.every((e) => ['file', 'find', 'replace'].every((k) => typeof e[k] === 'string'))) return reply({ error: 'These changes could not be read.' }, 400)
      if (action === 'code-check') return reply({ rows: store.repo.checkCode(id, edits) })
      const done = store.repo.applyCode(id, edits)
      return reply({ system: { ...done.system, id }, changed: done.changed })
    }
    if (action === 'code-rule') return reply({ selector: store.repo.ruleOf(id, String(body.file ?? ''), String(body.find ?? '').slice(0, 4000)) })
    if (action === 'gap-resolve') {
      const r = store.repo.resolveGap(id, String(body.text ?? '').slice(0, 500))
      return reply({ system: { ...r.system, id } })
    }
    // Creating a component (Change 27): the draft page, the AI save job, and the saved designs.
    // Writes the draft page for a design (with the icons it uses); shared by the Build tab and the look check at Save.
    const drawDraft = (spec, state = null) => {
      const sys = store.repo.look(id).system
      const used = new Set(); const visit = (n) => { if (n.type === 'icon' && n.icon) used.add(n.icon); n.children.forEach(visit) }; visit(spec.root)
      const icons = {}, iconSigs = {} // iconSigs: how a drawn <svg> is matched to a library icon (code-drawn designs)
      if (used.size || spec.code) for (const i of readIcons({ root: root(), id, repoDir: dir }).icons) {
        if (used.has(i.name)) icons[i.name] = `data:image/svg+xml;utf8,${encodeURIComponent(i.svg)}`
        if (spec.code) { const g = svgSignature(i.svg); if (g && !iconSigs[g]) iconSigs[g] = i.name }
      }
      return writeDraft({ root: root(), id, dir, spec, state, components: sys.components ?? [], icons, iconSigs })
    }
    if (action === 'component-draft') {
      const { spec, problems } = normalise(body.spec)
      const state = typeof body.state === 'string' && spec.states.some((x) => x.id === body.state) ? body.state : null
      const r = drawDraft(spec, state)
      return reply({ url: r.url ?? '', problems: [...problems, ...r.problems], a11y: !!r.a11y })
    }
    if (action === 'component-draft-ai') {
      const sys = store.repo.look(id).system
      const name = String(body.name ?? '')
      if ((sys.components ?? []).some((c) => c.name === name)) return reply({ error: `${name} already exists.` }, 400)
      const busyKey = `draft-ai:${id}`
      if (globalThis.__alchemyBusy?.has(busyKey)) return reply({ error: 'A draft is already being written.' }, 409)
      ;(globalThis.__alchemyBusy ??= new Set()).add(busyKey)
      try {
        const { testOnly } = await import('../../../lib/import/jobs.mjs')
        const r = await draftComponent({ root: root(), id, systemName: sys.name, name, description: String(body.description ?? '').slice(0, 600), relations: String(body.relations ?? '').slice(0, 1500), tokens: sys.tokens ?? [], icons: readIcons({ root: root(), id, repoDir: dir }).icons, components: sys.components ?? [], command: testOnly().command })
        return reply({ spec: r.spec })
      } catch (e) { return reply({ error: e.message }, 400) } finally { globalThis.__alchemyBusy.delete(busyKey) }
    }
    if (action === 'component-draft-discard') { discardDraft(dir); return reply({ ok: true }) }
    if (action === 'component-delete') {
      try { return reply(store.repo.removeComponent(id, String(body.componentId ?? ''), { dry: !!body.dry })) } catch (e) { return reply({ error: e.message }, 400) }
    }
    if (action === 'component-save') {
      const sys = store.repo.look(id).system
      const { testOnly } = await import('../../../lib/import/jobs.mjs')
      const run = runs({ root: root() }).status(runId)
      // With the preview running, the saved component is also drawn beside the design's preview and the two compared (lib/repo/component-look.mjs).
      const verify = (d, list, { outDir, name }) => verifyFiles(d, list, run.state === 'running' && run.port && !body.edit ? { look: async () => {
        const dr = drawDraft(normalise(body.spec).spec), real = dr.url ? writeRealPage(d, name, list) : null
        return real ? lookCheck({ port: run.port, draftUrl: dr.url, realUrl: real, outDir, name }) : null
      } } : {})
      const genIcons = {}; { const used = new Set(); const visit = (n) => { if (n?.type === 'icon' && n.icon) used.add(n.icon); (n?.children ?? []).forEach(visit) }; visit(normalise(body.spec).spec.root); if (used.size) for (const i of readIcons({ root: root(), id, repoDir: dir }).icons) if (used.has(i.name)) genIcons[i.name] = `data:image/svg+xml;utf8,${encodeURIComponent(i.svg)}` }
      const s = saveComponent({ icons: genIcons, root: root(), id, dir, systemName: sys.name, verify, spec: body.spec, before: body.edit && body.before && typeof body.before === 'object' ? body.before : null, components: sys.components ?? [], command: testOnly().command, edit: !!body.edit, existing: body.edit ? (() => { try { return store.repo.removeComponent(id, (sys.components ?? []).find((c) => c.name === body.spec?.name)?.id ?? '', { dry: true }).files } catch { return [] } })() : [], commit: (done) => (body.edit ? store.repo.updateComponent(id, done) : store.repo.addComponent(id, done)), afterSave: body.edit ? null : (spec) => store.repo.guideNew(id, spec), a11y: cleanA11y(body.a11y) })
      return reply({ state: s.state, error: s.error ?? '' })
    }
    if (action === 'component-save-status') {
      const s = readSave(root(), id)
      if (body.clear) { clearSave(root(), id); return reply({ state: 'idle' }) }
      return reply(s ? { state: s.state, name: s.name, error: s.error ?? '', files: s.files ?? [], step: s.step ?? '', steps: Array.isArray(s.steps) ? s.steps : [] } : { state: 'idle' })
    }
    if (action === 'tokens-export') { // Change 35, M3: the system's tokens as CSS, SCSS, JS or JSON. Shows the files; writes them into the working copy only when asked (always under tokens/dist).
      const formats = [...new Set((Array.isArray(body.formats) ? body.formats : ['css']).map(String))]
      if (!formats.length || formats.some((f) => !TOKEN_FORMATS[f])) return reply({ error: 'Choose CSS, SCSS, JS or JSON.' }, 400)
      const canon = canonicalTokens(store.repo.look(id).system), files = writeTokens(canon, formats)
      if (body.write === true) { for (const f of files) { mkdirSync(dirname(join(dir, f.path)), { recursive: true }); writeFileSync(join(dir, f.path), f.content) } }
      return reply({ files: files.map((f) => ({ path: f.path, content: f.content })), omitted: canon.omitted, count: canon.tokens.length, written: body.write === true })
    }
    if (action === 'component-spec') {
      const name = String(body.name ?? ''), comp = (store.repo.look(id).system.components ?? []).find((c) => c.name === name)
      const tsx = (comp?.files ?? []).find((f) => f.endsWith(`/${name}.tsx`)) // written by this app from its design: drawn as a page of real components in the Build tab
      return reply({ spec: readSpec(root(), id, body.name), generated: !!tsx && isGenerated(readText(dir, tsx)) })
    }
    if (action === 'component-specs') return reply({ names: specNames(root(), id) })
    if (action === 'coffee-page') {
      const sys = store.repo.look(id).system
      const { testOnly } = await import('../../../lib/import/jobs.mjs')
      const s = ensurePage({ root: root(), id, dir, name: sys.name, components: sys.components ?? [], command: testOnly().command })
      return reply({ state: s.state, missing: s.missing ?? [], error: s.error ?? '' })
    }
    if (action === 'rename') {
      const name = String(body.name ?? '').replace(/\s+/g, ' ').trim()
      if (!name) throw new EditError('Enter a name.')
      if (name.length > 80 || /[\u0000-\u001f]/.test(name)) throw new EditError('Use up to 80 characters, with no control characters.')
      const base = store.readImport(id)
      store.writeImport(id, { ...base, name })
      const { system } = store.repo.sync(id)
      // The documentation says the name, so it follows.
      store.repo.rewriteDocs(id, body.model).catch(() => {})
      return reply({ system: { ...system, id } })
    }
    if (action === 'sync') { const { system, changed } = store.repo.sync(id); return reply({ changed, system: changed ? { ...system, id } : null }) }
    if (action === 'tidy') { const r = store.repo.tidy(id); store.repo.rewriteDocs(id, body.model).catch(() => {}); return reply({ tidy: r, system: { ...store.repo.sync(id).system, id } }) }
    if (action === 'docs-rewrite') { store.repo.rewriteDocs(id, body.model, true); return reply({ started: true }) }
    if (action === 'components') { Promise.resolve(store.repo.findComponents(id, body.model)).finally(() => store.repo.rewriteDocs(id, body.model)).then(() => store.repo.writeGuidelines(id, body.model)).catch(() => {}); return reply({ started: true }) }
    // Usage guidelines (Change 26): the notes for one thing, the state of the writing, a person's edit, and writing them again.
    if (action === 'guidelines-status') { const g = store.repo.guidelines(id); return reply({ state: g?.state ?? 'none', at: g?.at ?? null, count: g?.notes?.length ?? 0, pages: g?.pages ?? 0, error: g?.error ?? null }) }
    if (action === 'guidelines-for') {
      const kind = String(body.kind ?? ''), name = String(body.name ?? '').slice(0, 200)
      if (!['component', 'token', 'icon'].includes(kind) || !name) return reply({ error: 'The request is missing something.' }, 400)
      return reply({ notes: store.repo.notesFor(id, kind, name), state: store.repo.guidelines(id)?.state ?? 'none' })
    }
    if (action === 'guidelines-edit') {
      try { store.repo.editNote(id, String(body.noteId ?? '').slice(0, 40), body.text) } catch (e) { return reply({ error: e.message }, 400) }
      return reply({ saved: true })
    }
    if (action === 'guidelines-run') { Promise.resolve(store.repo.writeGuidelines(id, body.model)).catch(() => {}); return reply({ started: true }) }
    if (action === 'doc') {
      // Only a file the app listed, so a request can't name any other path.
      const path = store.repo.look(id).system.docs.find((d) => d === body.path)
      const text = path ? readText(dir, path) : null
      return text === null ? reply({ error: 'That file is no longer there.' }, 404) : reply({ text: clean(text.slice(0, 200000), path).text })
    }
    if (action === 'doc-image') {
      // An image the page refers to, relative to that page; only a file the repository tracks, only picture types, and small.
      const { posix } = await import('node:path')
      const from = store.repo.look(id).system.docs.find((d) => d === body.from)
      const rel = from ? posix.normalize(posix.join(posix.dirname(from), String(body.src ?? '').split(/[?#]/)[0])) : ''
      const type = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' }[rel.split('.').at(-1)?.toLowerCase() ?? '']
      const tracked = type && !rel.startsWith('..') && execFileSync('git', ['-C', dir, 'ls-files', '--', rel]).toString().trim() === rel
      if (!tracked) return reply({ error: 'No such image.' }, 404)
      const file = join(dir, rel)
      if (realpathSync(file).startsWith(realpathSync(dir)) === false || statSync(file).size > 2e6) return reply({ error: 'No such image.' }, 404)
      return reply({ dataUrl: `data:${type};base64,${readFileSync(file).toString('base64')}` })
    }
    if (action === 'run-screen') return reply(runs({ root: root() }).screen(runDir))
    if (action === 'run-status') {
      const r = runs({ root: root() }), s = r.status(runId)
      if (s.state === 'running') r.refresh({ id: runId, dir: runDir }).catch(() => {}) // a package built from the edited style files is built again
      const list = s.state === 'running' && !published ? await stories(s.port) : []
      return reply({ ...s, ...(s.state === 'running' && !published ? { overrides: previewOverrides(root(), id, runDir) } : {}), // A preview started before the inspector existed gets its page now; Storybook serves files as they are.
        ...(s.state === 'running' ? { shell: r.shellFor(runDir), ...(body.coffee ? { coffee: placePage({ root: root(), id, dir: runDir }) } : {}) } : {}), stories: list,
        ...(s.state === 'running' && !list.length ? { indexError: await indexProblem(s.port) } : {}) })
    }
    if (action === 'run-start') {
      try { await runs({ root: root() }).start({ id: runId, dir: runDir, hash: String(body.hash ?? '') }) } catch (e) { return reply({ error: e.message }, 400) }
      return reply({ started: true })
    }
    if (action === 'run-auto') return reply({ started: await runs({ root: root() }).auto({ id: runId, dir: runDir }) })
    if (action === 'run-restart') return reply({ started: await runs({ root: root() }).restart({ id: runId, dir: runDir }) })
    if (action === 'run-open') { try { openInEditor(runDir, body.file, Number(body.line)) } catch (e) { return reply({ error: e.message }, 400) } return reply({ opened: true }) }
    if (action === 'run-stop') { await runs({ root: root() }).stop(runId); return reply({ stopped: true }) }
    if (action === 'file') {
      // Only a file listed for one of this system's components, so a request can't name any other path.
      const path = (store.repo.look(id).system.components ?? []).flatMap((c) => c.files).find((f) => f === body.path)
      const text = path ? readText(dir, path) : null
      return text === null ? reply({ error: 'That file is no longer there.' }, 404) : reply({ text: clean(text.slice(0, 200000), path).text })
    }
    if (action === 'story-code') {
      // A story's own code, from its stories file. Only a *.stories.* file inside the working copy.
      const path = storyPath(String(body.path ?? '').slice(0, 300), findStorybook(dir)?.pkgDir ?? '')
      if (!path) return reply({ error: 'Not a stories file.' }, 400)
      const text = readText(dir, path)
      const r = text === null ? null : storyCode(text, String(body.name ?? '').slice(0, 100), String(body.storyId ?? '').slice(0, 200))
      return reply(r ?? { code: '', notes: [] })
    }
    if (action === 'independent-plan' || action === 'independent') {
      // Make independent (Change 25): new names for every package, nothing installed or run. Shown in Changes; undone with git checkout.
      const scope = String(body.scope ?? '').slice(0, 60)
      if (!/[a-z0-9]/i.test(scope)) return reply({ error: 'Choose a scope for the new package names.' }, 400)
      const r = action === 'independent' ? makeIndependent(dir, { scope }) : planIndependent(dir, { scope })
      const out = { oldScope: r.oldScope, scope: r.scope, packages: r.packages, renames: r.map.length, examples: r.map.slice(0, 6), copies: r.copies.map((c) => ({ name: c.name, to: c.to, available: c.available, why: c.why })), files: r.touched.length, lockfiles: r.lockfiles, left: r.left ?? leftovers(dir, r) }
      if (action === 'independent') {
        // The running Storybook was started with the old names; it is stopped so the next start picks up the new ones.
        try { await runs({ root: root() }).stop(id) } catch {}
        Object.assign(out, { imports: importsSummary(r.imports), changed: r.changed.length, copied: r.copied, lockfileNote: r.lockfileNote, at: new Date().toISOString() })
        try { const f = join(root(), 'raw/repos', id, 'independent.json'); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify(out)) } catch {}
      }
      return reply(out)
    }
    if (action === 'standardise-styling') {
      // Change 35: convert vanilla-extract files to CSS modules in this working copy. The running preview is stopped first (it holds the old files) and started again after.
      const r0 = runs({ root: root() }), wasRunning = r0.status(id).state === 'running'
      if (wasRunning) { try { await r0.stop(id) } catch {} }
      let out
      try { out = standardiseStyling({ root: root(), id, dir, dryRun: !!body.dryRun }) } catch (e) { out = { error: String(e?.message ?? e).slice(0, 300) } }
      if (!body.dryRun) { try { writeModel({ root: root(), id, dir, dataDir: store.dataDir(id) }) } catch {} }
      if (wasRunning && !body.dryRun) r0.auto({ id, dir }).catch(() => {})
      return reply(out)
    }
    if (action === 'system-model') {
      // Change 35 layer 1: the same-shaped description of this system, rebuilt from what the app knows and saved as raw/repos/<id>/model.json.
      try { return reply(writeModel({ root: root(), id, dir: runDir, dataDir: store.dataDir(id) })) } catch (e) { return reply({ error: String(e?.message ?? e).slice(0, 300) }, 500) }
    }
    if (action === 'convert-components') { // Change 35 M4d: hand-written components into the standard shape (design file + generated code), one at a time; the report is in convert-state
      const { testOnly } = await import('../../../lib/import/jobs.mjs')
      const sys = store.repo.look(id).system, run = runs({ root: root() }).status(runId)
      const capture = run.state === 'running' && run.port ? (only) => captureStories(`http://127.0.0.1:${run.port}`, { only, concurrency: 6 }) : null // with the preview running, every story must draw identically after
      const r = startConvert({ root: root(), id, dir, components: sys.components ?? [], only: typeof body.name === 'string' ? body.name : null, command: testOnly().command, capture })
      return reply({ state: r.state, error: r.error ?? '' })
    }
    if (action === 'convert-state') return reply(readConvertReport(root(), id) ?? { state: 'idle' })
    if (action === 'standardise-state') {
      try { return reply(JSON.parse(readFileSync(join(root(), 'raw/repos', id, 'standardise.json'), 'utf8'))) } catch { return reply({}) }
    }
    if (action === 'independent-state') {
      try { return reply(JSON.parse(readFileSync(join(root(), 'raw/repos', id, 'independent.json'), 'utf8'))) } catch { return reply({}) }
    }
    if (action === 'independent-check') {
      if (checks.get(id)?.state === 'running') return reply({ state: 'running' })
      let old = null; try { old = JSON.parse(readFileSync(join(root(), 'raw/repos', id, 'independent.json'), 'utf8')).oldScope } catch {}
      old ??= planIndependent(dir, {}).oldScope
      checks.set(id, { state: 'running', startedAt: Date.now() })
      independenceCheck(dir, { oldScope: body.oldScope ? String(body.oldScope).slice(0, 60) : old }).then((r) => checks.set(id, { state: 'done', ...r }), (e) => checks.set(id, { state: 'done', ok: false, steps: [{ name: 'check', ok: false, log: String(e.message).slice(0, 1500) }] }))
      return reply({ state: 'running' })
    }
    if (action === 'independent-check-status') return reply(checks.get(id) ?? { state: 'none' })
    if (action === 'rights') {
      // What this Mac may do for the system: push to its GitHub repository (`npm: true` also checks publishing to npm). Nothing is changed.
      const out = { github: await githubRights(dir) }
      if (body.npm === true) out.npm = await npmRights(dir)
      return reply(out)
    }
    if (action === 'remote-state') { try { return reply(await remoteState(dir)) } catch (e) { return reply({ connected: true, error: 'GitHub couldn’t be reached.' }) } }
    if (action === 'update-from-github') {
      // Developers' pushes come in, fast-forward only (Change 25). Anything that would overwrite or merge is refused with the reason.
      const r = await updateFromGitHub(dir)
      return reply({ ...r, system: { ...store.repo.sync(id).system, id } })
    }
    if (action === 'status') {
      // Opening Commit and push brings the documentation up to date first (only pages whose facts changed cost anything).
      store.repo.rewriteDocs(id, body.model).catch(() => {})
      return reply({ ...(await status(dir)), docs: (await import('../../../lib/repo/docs.mjs')).readCache(root(), id) })
    }
    if (action === 'github-owners') { try { assertConnected('github') } catch (e) { throw new EditError(e.message) } return reply(await githubOwners()) }
    if (action === 'github-create') {
      try { assertConnected('github') } catch (e) { throw new EditError(e.message) }
      const link = await createRepo({ owner: String(body.owner ?? ''), name: String(body.name ?? ''), visibility: body.visibility === 'public' ? 'public' : 'private' })
      const info = await setRemote(dir, link); store.repo.rewriteDocs(id, body.model).catch(() => {}); return reply(info)
    }
    if (action === 'set-remote') { const info = await setRemote(dir, body.remote); store.repo.rewriteDocs(id, body.model).catch(() => {}); return reply(info) }
    if (action === 'registry-branches') return reply({ branches: await registryBranches(dir) })
    if (action === 'registry-publish') { try { assertConnected(body.host === 'netlify' ? 'netlify' : 'vercel') } catch (e) { throw new EditError(e.message) } }
    if (action === 'registry-publish') return reply(await publishRegistry({ dir, system: store.repo.look(id).system, branch: String(body.branch ?? 'main'), project: String(body.project ?? ''), host: body.host === 'netlify' ? 'netlify' : 'vercel' }))
    if (action === 'publish-plan') return reply(await publishPlan(dir))
    if (action === 'commit') {
      try { assertConnected('github'); if (Array.isArray(body.npm) && body.npm.length) assertConnected('npm') } catch (e) { throw new EditError(e.message) }
      if (pushes.get(id)?.state === 'running') throw new EditError('A push is already running for this system.')
      // What goes after GitHub (Change 25): Storybook and npm packages, each only if ticked. Versions are written before the commit so GitHub holds them.
      const want = { storybook: body.storybook === true, npm: Array.isArray(body.npm) ? body.npm.slice(0, 200).filter((p) => p && typeof p.name === 'string' && typeof p.version === 'string').map((p) => ({ name: p.name, version: p.version })) : [] }
      if (want.npm.length) { try { applyVersions(dir, want.npm) } catch (e) { throw new EditError(e.message) } }
      const steps = [{ id: 'github', state: 'running' }, ...(want.storybook ? [{ id: 'storybook', state: 'waiting' }] : []), ...(want.npm.length ? [{ id: 'npm', state: 'waiting' }] : [])]
      // The commit is made here and the push carries on in the background; the page polls push-status.
      const ac = new AbortController(), job = { state: 'running', branch: null, result: null, steps, want, otp: typeof body.otp === 'string' ? body.otp : '', abort: () => ac.abort() }
      pushes.set(id, job)
      const started = await new Promise((resolve, reject) => {
        commitAndPush(dir, { message: body.message, newBranch: body.newBranch === true, freshHistory: body.freshHistory === true, branchName: typeof body.branchName === 'string' ? body.branchName : '', notes: body.notes === true, remote: body.remote, signal: ac.signal,
          onCommitted: (c) => { job.branch = c.branch; resolve(c) } })
          .then((done) => { job.result = done; steps[0].state = done.pushed ? 'done' : 'failed'; if (!done.pushed) { steps[0].error = done.error; job.state = 'done' } else runRest(job, dir); resolve(done) })
          .catch((e) => { job.state = 'failed'; job.result = { error: e.message }; steps[0].state = 'failed'; reject(e) })
      })
      const { system } = started.committed ? store.repo.clearHistory(id) : store.repo.sync(id)
      return reply({ started: true, ...started, system: { ...system, id } })
    }
    // "Try the rest": the steps that failed or never ran, from the same commit.
    if (action === 'publish-retry') {
      const job = pushes.get(id)
      if (!job || job.state === 'running' || !job.steps?.[0] || job.steps[0].state !== 'done') throw new EditError('There is nothing to retry.')
      if (typeof body.otp === 'string') job.otp = body.otp
      job.state = 'running'; runRest(job, dir)
      return reply({ state: 'running' })
    }
    if (action === 'push-status') {
      const job = pushes.get(id)
      if (!job) return reply({ state: 'none' })
      return reply({ state: job.state, branch: job.branch, result: job.result, steps: job.steps })
    }
    if (action === 'push-cancel') { pushes.get(id)?.abort(); return reply({ cancelling: true }) }
    return reply({ error: 'The request is missing something.' }, 400)
  } catch (e) {
    if (e instanceof EditError) return reply({ error: e.message }, 400)
    console.error(e)
    // The reason is shown in the app (first line only, cut short) so nobody has to read the Terminal.
    const why = String((e && e.message) || '').split('\n')[0].replace(/\s+/g, ' ').trim().slice(0, 240)
    return reply({ error: why ? `That didn’t work: ${why}` : 'That didn’t work, and no reason was given.' }, 500)
  }
}
