// The app's own preview server (Change 35, N5). It runs inside a working copy's Storybook package, with that repository's own Vite, React
// plugin, `.storybook` settings and Storybook's portable-stories API, and serves the two things the app uses from Storybook:
//   /index.json     the story list (same ids as Storybook: `toId(title, name)`, auto titles included)
//   /iframe.html    one story drawn from source; it speaks Storybook's channel messages (storyPrepared, storyRendered, updateStoryArgs,
//                   resetStoryArgs, a11y result), so the app's Preview, controls and helper page work unchanged.
// No manager, no package builds Storybook asks for, no docs pages. Run: node own-server.mjs <storybook package dir> <port> [html head file]
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import { join, relative, dirname, resolve, sep } from 'node:path'
import { markSource, markable } from './source-marks.mjs'

const [sbDir, portArg, headFile] = process.argv.slice(2)
const port = Number(portArg)
const req = createRequire(join(sbDir, 'package.json'))
const configDir = ['.storybook'].map((d) => join(sbDir, d)).find((d) => existsSync(d))
const log = (...a) => console.log('[own-preview]', ...a)
// The repository's top folder (where .git is): the marks on elements give paths from there, so they match the app's own file paths.
const repoRoot = (() => { for (let d = resolve(sbDir); ; d = dirname(d)) { if (existsSync(join(d, '.git'))) return d; if (dirname(d) === d) return resolve(sbDir) } })()

const viteRoot = dirname(req.resolve('vite/package.json'))
const vite = await import(pathToFileURL(join(viteRoot, 'dist/node/index.js')).href)
const { loadMainConfig, normalizeStories } = req('storybook/internal/common')
const { loadCsf } = req('storybook/internal/csf-tools')
const { userOrAutoTitleFromSpecifier } = req('storybook/internal/preview-api')

const main = await loadMainConfig({ configDir })
const specifiers = normalizeStories(main.stories ?? [], { configDir, workingDir: sbDir })

// ---- the story list ---------------------------------------------------------------------------------------------
function walk(dir, out = []) {
  let ents = []
  try { ents = readdirSync(dir, { withFileTypes: true }) } catch { return out }
  for (const e of ents) {
    if (e.name === 'node_modules' || e.name === '.git' || e.name === 'dist') continue
    const p = join(dir, e.name)
    if (e.isDirectory()) walk(p, out); else out.push(p)
  }
  return out
}
function buildIndex() {
  const entries = {}, files = {}
  for (const spec of specifiers) {
    for (const abs of walk(resolve(sbDir, spec.directory))) {
      let importPath = relative(sbDir, abs).split(sep).join('/'); if (!importPath.startsWith('.')) importPath = './' + importPath
      if (!spec.importPathMatcher.test(importPath) || /\.mdx$/.test(abs)) continue
      try {
        const csf = loadCsf(readFileSync(abs, 'utf8'), { fileName: abs, makeTitle: (t) => userOrAutoTitleFromSpecifier(importPath, spec, t) }).parse()
        for (const s of csf.indexInputs) {
          const id = s.__id
          if (!id || entries[id]) continue
          entries[id] = { type: 'story', id, name: s.name, title: s.title, importPath, tags: s.tags ?? [], exportName: s.exportName }
          files[importPath] = abs
        }
      } catch (e) { log('skipped', importPath, String(e.message).split('\n')[0]) }
    }
  }
  return { entries, files }
}
let index = buildIndex()
log(`${Object.keys(index.entries).length} stories`)

// ---- what Storybook's presets add to every story: each addon's preview file (decorators, argTypes readers, actions) ----------------
const pickImport = (x) => (typeof x === 'string' ? x : x && typeof x === 'object' ? pickImport(x.import ?? x.default ?? x.module ?? x.browser) : null)
function esmEntry(from, spec) { // `@storybook/addon-docs/preview` -> the file its package.json "exports" gives for import
  try {
    const m = /^((?:@[^/]+\/)?[^/]+)(\/.*)?$/.exec(spec); if (!m) return null
    const pj = from.resolve(m[1] + '/package.json'), root = dirname(pj), j = JSON.parse(readFileSync(pj, 'utf8'))
    const e = j.exports?.['.' + (m[2] ?? '')]; const f = pickImport(e)
    return f ? join(root, f) : null
  } catch { return null }
}
function previewAnnotations() {
  const out = []
  const add = (f) => { if (f && existsSync(f) && !out.includes(f)) out.push(f) }
  add(esmEntry(req, '@storybook/react/dist/entry-preview-docs.mjs') ?? (() => { try { return join(dirname(req.resolve('@storybook/react/package.json')), 'dist/entry-preview-docs.mjs') } catch { return null } })())
  for (const a of main.addons ?? []) {
    const name = typeof a === 'string' ? a : a?.name; if (!name) continue
    let from = req, pkg = name
    if (name.startsWith('/') || name.startsWith('.')) { try { const pj = join(name, 'package.json'); pkg = JSON.parse(readFileSync(pj, 'utf8')).name; from = createRequire(pj) } catch { continue } }
    add(esmEntry(from, pkg + '/preview'))
    if (pkg === '@storybook/addon-essentials') {
      const ess = createRequire(from.resolve(pkg + '/package.json'))
      for (const sub of ['actions', 'backgrounds', 'docs', 'viewport', 'measure', 'outline', 'highlight']) add(esmEntry(ess, `${pkg}/${sub}/preview`) ?? esmEntry(ess, `@storybook/addon-${sub}/preview`))
    }
  }
  return out
}
const annotationFiles = previewAnnotations()
log('preview files from addons:', annotationFiles.length)

// ---- the page ---------------------------------------------------------------------------------------------------
const ENTRY = '/@alchemy/entry.js'
const previewFile = ['preview.tsx', 'preview.ts', 'preview.jsx', 'preview.js'].map((f) => join(configDir, f)).find((f) => existsSync(f))
const reactMajor = Number(JSON.parse(readFileSync(req.resolve('react/package.json'), 'utf8')).version.split('.')[0])
const entryCode = () => `
import React from 'react'
import * as ReactDOM from '${reactMajor >= 18 ? 'react-dom/client' : 'react-dom'}'
import { composeStory, setProjectAnnotations } from '@storybook/react'
import { addons } from 'storybook/internal/preview-api'
import { createBrowserChannel } from 'storybook/internal/channels'
${annotationFiles.map((f, i) => `import * as addon${i} from ${JSON.stringify('/@fs' + f)}`).join('\n')}
${previewFile ? `import * as previewModule from ${JSON.stringify('/@fs' + previewFile)}` : 'const previewModule = {}'}
const INDEX = ${JSON.stringify(index.entries)}
const LOAD = {
${Object.entries(index.files).map(([k, v]) => `  ${JSON.stringify(k)}: () => import(${JSON.stringify('/@fs' + v)}),`).join('\n')}
}
// Storybook's own channel over postMessage to the page that frames this one: the add-ons (accessibility results, snippets) speak on it too.
const channel = createBrowserChannel({ page: 'preview' })
addons.setChannel(channel)
const post = (type, ...args) => channel.emit(type, ...args)
const safe = (v) => { const seen = new WeakSet(); return JSON.parse(JSON.stringify(v, (k, x) => { if (typeof x === 'function' || typeof x === 'symbol') return undefined; if (x && typeof x === 'object') { if (seen.has(x)) return undefined; seen.add(x) } return x })) }
const root = document.getElementById('storybook-root')
const id = new URLSearchParams(location.search).get('id')
const show = (text) => { root.textContent = text }
;(async () => {
  const entry = INDEX[id]
  if (!entry) return show('No story ' + id)
  const mod = await LOAD[entry.importPath]()
  setProjectAnnotations([${annotationFiles.map((_, i) => `addon${i}.default ?? addon${i}`).join(', ')}${annotationFiles.length ? ', ' : ''}previewModule.default ?? previewModule])
  const Story = composeStory(mod[entry.exportName], mod.default, undefined, entry.exportName)
  let over = {}
  const mount = ${reactMajor >= 18 ? `(() => { let r; return (el) => { if (!r) r = ReactDOM.createRoot(root); r.render(el) } })()` : `(el) => ReactDOM.render(el, root)`}
  const layout = Story.parameters?.layout || 'padded'
  document.body.classList.add('sb-show-main', 'sb-main-' + layout)
  // Storybook runs a decorator's effects (a theme switch, say) when it hears storyRendered on its channel: after each draw.
  const Done = ({ children }) => { React.useEffect(() => { addons.getChannel().emit('storyRendered', entry.id) }); return children }
  const draw = () => mount(React.createElement(Done, null, React.createElement(Story, over)))
  channel.on('updateStoryArgs', (a) => { if (a?.storyId !== entry.id) return; over = { ...over, ...a.updatedArgs }; draw() })
  channel.on('resetStoryArgs', (a) => { if (a?.storyId !== entry.id) return; for (const n of a.argNames ?? Object.keys(over)) delete over[n]; draw() })
  post('storyPrepared', safe({ id: entry.id, title: entry.title, name: entry.name, args: Story.args, initialArgs: Story.args, argTypes: Story.argTypes, parameters: { __isArgsStory: Story.parameters?.__isArgsStory, controls: { sort: Story.parameters?.controls?.sort } } }))
  draw()
})().catch((e) => { show(String(e && e.stack || e)); console.error(e) })
`

const LAYOUT_CSS = '.sb-show-main.sb-main-centered{margin:0;display:flex;align-items:center;min-height:100vh;justify-content:center}.sb-show-main.sb-main-centered #storybook-root{box-sizing:border-box;margin:auto;padding:1rem;max-height:100%}.sb-show-main.sb-main-padded{margin:0;padding:1rem}.sb-show-main.sb-main-fullscreen{margin:0;padding:0;display:block}'
const head = headFile && existsSync(headFile) ? readFileSync(headFile, 'utf8') : ''
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${LAYOUT_CSS}</style>${head}</head><body><div id="storybook-root"></div><script type="module" src="${ENTRY}"></script></body></html>`

function alchemy() {
  return {
    name: 'alchemy-own-preview',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source === ENTRY) return ENTRY
      if (importer === ENTRY && !source.startsWith('/') && !source.startsWith('.')) return this.resolve(source, join(sbDir, '__entry.js'), { skipSelf: true })
      return null
    },
    load(id) { return id === ENTRY ? entryCode() : null },
    // Change 36: every plain element a component draws carries data-src="file:line:col" (preview only, never written to the files).
    transform(code, id) {
      if (!markable(id)) return null
      const file = relative(repoRoot, id.split('?')[0]).split(sep).join('/')
      const out = markSource(code, file)
      return out === code ? null : { code: out, map: null }
    },
    configureServer(server) {
      server.middlewares.use(async (q, r, next) => {
        const path = (q.url ?? '').split('?')[0]
        if (path === '/index.json') { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ v: 5, entries: index.entries })); return }
        if (path === '/iframe.html') { r.setHeader('content-type', 'text/html'); r.end(await server.transformIndexHtml(q.url, html)); return }
        next()
      })
    },
  }
}

const reactPlugin = (() => {
  try { const r = createRequire(req.resolve('@storybook/react-vite/package.json')); const m = r('@vitejs/plugin-react'); return (m.default ?? m)() } catch (e) { log('no react plugin', String(e.message).split('\n')[0]); return null }
})()
const projectConfig = ['vite.config.ts', 'vite.config.js', 'vite.config.mjs'].map((f) => join(sbDir, f)).find((f) => existsSync(f))
// A project's own config that already has the React plugin would get a second one (a second refresh preamble stops every file from compiling).
const projectHasReact = !!projectConfig && /plugin-react/.test(readFileSync(projectConfig, 'utf8'))
// React 16 and 17 have no react-dom/client: Storybook's own shim for them (the same choice its builder makes).
let shimAlias = {}
if (reactMajor < 18) { try { const dir = dirname(req.resolve('@storybook/react-dom-shim/package.json')); const f = join(dir, 'dist/react-16.mjs'); if (existsSync(f)) shimAlias = { '@storybook/react-dom-shim': f } } catch (e) { log('no react 16 shim', String(e.message).split('\n')[0]) } }
let config = { root: sbDir, resolve: { alias: shimAlias }, configFile: projectConfig ?? false, logLevel: 'info', appType: 'custom', plugins: [alchemy(), projectHasReact ? null : reactPlugin].filter(Boolean), server: { host: '127.0.0.1', port, strictPort: true, fs: { strict: false }, hmr: { overlay: false } }, optimizeDeps: { entries: [...new Set(Object.values(index.files)), ...annotationFiles, ...(previewFile ? [previewFile] : [])] } }
// The framework's own settings first (it adds the props reader that fills the controls), then the project's `viteFinal`, as Storybook orders them.
try {
  const framework = req('@storybook/react-vite/preset')
  const presets = { apply: async (k) => (k === 'typescript' ? { reactDocgen: 'react-docgen', ...(main.typescript ?? {}) } : {}) }
  config = (await framework.viteFinal?.(config, { presets })) ?? config
} catch (e) { log('no framework settings', String(e.message).split('\n')[0]) }
if (main.viteFinal) config = await main.viteFinal(config, { configType: 'DEVELOPMENT' })
const server = await vite.createServer(config)
await server.listen()
log(`listening on ${port}`)
process.on('SIGTERM', () => server.close().then(() => process.exit(0)))
