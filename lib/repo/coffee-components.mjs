// Level 2 of the Preview (Change 22): the same coffee shop page built from the system's real components. Claude writes the page
// once (a React file that imports the components from their source files), plain code checks it, and the app puts the same file
// into both the working copy and the published copy, where each one's own Storybook server draws it. The page can only import
// the system's own files and React, and can't reach the network, so what it shows is what the system's code does.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

// Storybook's server reloads every open page when a watched file is written, even with the same text: write only on a change.
export const writeIfChanged = (file, text) => { try { if (readFileSync(file, 'utf8') === text) return } catch {} writeFileSync(file, text) }
import { join, posix, sep } from 'node:path'
import { readGuidelines } from './guidelines.mjs'
import { ask, block } from '../import/ai.mjs'
import { prepare } from './components.mjs'
import { readText } from './read.mjs'

const cacheFile = (root, id) => join(root, 'raw/repos', id, 'coffee-page.json')
export const readPage = (root, id) => { try { return JSON.parse(readFileSync(cacheFile(root, id), 'utf8')) } catch { return null } }
const jobs = (globalThis.__alchemyCoffeeJobs ??= new Map())

const HERE = '.alchemy/preview' // where the page is written, in each copy
const ALLOWED = ['react', 'react/jsx-runtime']
const EXT = ['', '.tsx', '.ts', '.jsx', '.js', '.mjs', '.css', '.scss', '/index.tsx', '/index.ts', '/index.jsx', '/index.js']
const BANNED = [
  [/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/, 'reaches the network'],
  [/https?:\/\//i, 'contains a web address'], [/\beval\s*\(|new\s+Function\b|\bimport\s*\(/, 'runs text as code'],
  [/dangerouslySetInnerHTML|<script|innerHTML/i, 'writes raw markup'], [/document\.cookie|localStorage|sessionStorage|indexedDB/, 'reads stored data'],
  [/window\.(open|parent|top)|\bparent\.|postMessage|location\s*[.=]/, 'reaches outside its page'],
]

/** The names a page has to use: every component the system lists. */
export const namesOf = (components) => components.map((c) => c.name).filter((n) => /^[A-Z][A-Za-z0-9]*$/.test(n))

/**
 * Problems with a page, [] when it is fine. `tracked` is the set of files in the repository.
 * Imports must be React or a file of the repository (by a path from `.alchemy/preview/`), never a package name: a package name
 * would load the built copy, which doesn't change when the source does.
 */
export function checkPage(source, { tracked, names, here = HERE }) {
  const problems = []
  if (source.length > 60000) problems.push('The page is far too long.')
  for (const [re, why] of BANNED) if (re.test(source)) problems.push(`It ${why}.`)
  const specs = [...source.matchAll(/(?:^|\n)\s*import\s+(?:[\s\S]*?\sfrom\s+)?['"]([^'"]+)['"]/g)].map((m) => m[1])
  for (const spec of specs) {
    if (ALLOWED.includes(spec)) continue
    if (!spec.startsWith('../../')) { problems.push(`It imports "${spec}": only React and the repository's own files by a path starting ../../ are allowed.`); continue }
    const base = posix.normalize(posix.join(here, spec.split('?')[0]))
    if (base.startsWith('..') || !EXT.some((e) => tracked.has(base + e))) problems.push(`It imports "${spec}", which is not a file in the repository.`)
  }
  if (!/export\s+default\b/.test(source)) problems.push('It must have a default export: the App component. Do not mount it; the app does.')
  if (/react-dom/.test(source)) problems.push('It must not import react-dom.')
  const missing = names.filter((n) => !new RegExp(`<${n}[\\s/>.]`).test(source))
  if (missing.length) problems.push(`These components are not used on the page: ${missing.join(', ')}.`)
  return problems
}

export function pagePrompt({ name, components, found, extra = '', notes = {} }) {
  return `You write one web page for a made-up coffee shop ("Ember & Oak"), built only from the components of the design system "${name}", so the system's owner can see how it looks and behaves in a real build.

The page is a React file that will be saved as ${HERE}/coffee.jsx, inside the repository, and drawn by the repository's own Storybook server. The files are in s1-files/ (list: s1-found.txt: kind, repository path, copy). Storybook's own setup is in storybook-config/ if present: read its preview file and do what it does for every story (import the same global style files and tokens, wrap the page in the same theme provider or class), so components look as they do in Storybook.

Components to use, every one at least once, in a believable layout (header with navigation, hero, menu cards with prices, an order form with every input kind the system has, validation and feedback messages, a table of opening hours, FAQ, an open dialog or modal triggered by a button, footer):
${components.map((c) => `- ${c.name}: ${c.purpose ?? ''} Source: ${(c.files ?? [])[0] ?? ''}. Props: ${(c.props ?? []).slice(0, 25).join(', ')}${(notes[c.name] ?? []).length ? ` Guidelines for it: ${notes[c.name].slice(0, 4).join(' ')}` : ''}`).join('\n')}

Rules, checked by code (a page that breaks one is thrown away):
- Import only from 'react' and files of the repository by a relative path starting ../../ (the file is at ${HERE}/, so ../../ is the repository root). Import components from their source files, never from a package name, and use the real export names. Style files (css, scss) may be imported by the same kind of path.
- No network, no web addresses, no fetch, no eval, no dynamic import, no raw HTML, no storage, no window.parent or location.
- Use the real props; read each component's source to see what it needs (props, children, required wrappers). Follow each component's guidelines above: use it for the need they name. A component that draws its own field, button or popup (props such as withField or trigger) is used as it is, in place of a field you would build yourself: never put it inside another field, and never draw a second field or icon beside it. When the page needs a calendar with its own field already on the page, turn the component's own field off with its prop.
- Do not import react-dom and do not mount anything: end with: export default App (the App component). The app mounts it, using whichever React version the repository has installed (it may be old, such as 16: use only hooks and features that exist there).
- The "Today's batch is still roasting." notice and the loading spinner belong in the "Order ahead" section (the order form), not in the hero or elsewhere.
- Hooks are fine (React 16.8 and later).
- Fully responsive, from 320px wide to 1600px: text always wraps (a component that shortens text to one line by default must be set to wrap, or placed in an element whose style sets whiteSpace to normal), rows of items use flex-wrap or a grid with auto-fit and a minimum width, nothing has a fixed width wider than the screen (use maxWidth, min() and clamp()), long tables sit in a box whose style sets overflowX to auto, and padding shrinks on small screens (use clamp()).
- Content in plain British English, no real people or brands. Keep it under 400 lines.
${extra}
Reply with exactly one block and nothing else:
\`\`\`alchemy-page
<the whole file>
\`\`\``
}

const PAGE_VERSION = 4 // bump when what a page must look like changes, so cached pages are written again
const hashOf = (components, tracked) => createHash('sha1').update(String(PAGE_VERSION)).update(JSON.stringify(components.map((c) => [c.name, c.files, c.props]))).update(String(tracked.size)).digest('hex')

/** Writes the page once for the system (background; one at a time per system). Returns its state while it runs. */
export function ensurePage({ root, id, dir, name, components, command, model = 'sonnet', askClaude = ask }) {
  const now = readPage(root, id)
  const tracked = new Set(execFileSync('git', ['-C', dir, 'ls-files', '-z'], { maxBuffer: 5e7 }).toString().split('\0').filter(Boolean))
  const hash = hashOf(components, tracked)
  if (now?.state === 'ready' && now.hash === hash) return now
  if (jobs.has(id)) return { state: 'writing' }
  const names = namesOf(components)
  if (!names.length) return { state: 'failed', error: 'This system has no components to put on a page.' }
  const save = (s) => { mkdirSync(join(root, 'raw/repos', id), { recursive: true }); writeFileSync(`${cacheFile(root, id)}.tmp`, JSON.stringify({ ...s, hash, at: new Date().toISOString() })); renameSync(`${cacheFile(root, id)}.tmp`, cacheFile(root, id)) }
  save({ state: 'writing' })
  const work = join(root, 'raw/repos', id, 'coffee-work')
  jobs.set(id, (async () => {
    try {
      prepare(dir, work, [])
      mkdirSync(join(work, 'storybook-config'), { recursive: true })
      for (const f of [...tracked].filter((p) => /(^|\/)\.storybook\/(preview|main)\.[cm]?[jt]sx?$/.test(p)).slice(0, 4)) {
        const t = readText(dir, f); if (t) writeFileSync(join(work, 'storybook-config', f.replace(/\//g, '__')), t.slice(0, 20000))
      }
      const notes = {}
      for (const n of readGuidelines(root, id)?.notes ?? []) for (const r of n.refs ?? []) if (r.kind === 'component') (notes[r.name] ??= []).push(n.text)
      const previous = now?.source && now.state === 'ready' ? String(now.source).slice(0, 40000) : ''
      let extra = '', best = null
      for (let attempt = 0; attempt < 2; attempt++) {
        const turn = await askClaude({ cwd: work, command, model, text: pagePrompt({ name, components, notes, extra: (previous ? `\nA page already exists (below). Keep its layout, wording and structure as they are. Only add every component that is not used yet, each where it belongs on the page, and correct any use of a component that doesn't match its props or guidelines. Reply with the whole file.\n\n--- the current page\n${previous}\n--- end\n` : '') + extra }) })
        const source = block(turn.reply, 'alchemy-page')
        const problems = source ? checkPage(source, { tracked, names }) : ['There was no alchemy-page block.']
        const bad = problems.filter((p) => !p.startsWith('These components are not used'))
        if (source && !bad.length) { best = { source, missing: names.filter((n) => !new RegExp(`<${n}[\\s/>.]`).test(source)) }; if (!best.missing.length) break }
        extra = `\nYour last page was rejected:\n${problems.map((p) => `- ${p}`).join('\n')}\nFix every point and reply again with the whole file.\n`
      }
      if (!best) throw new Error('The page Claude wrote broke the safety checks twice.')
      save({ state: 'ready', source: best.source, missing: best.missing })
    } catch (e) {
      save({ state: 'failed', error: String(e.message).split('\n')[0].slice(0, 300) })
    } finally { rmSync(work, { recursive: true, force: true }); jobs.delete(id) }
  })())
  return { state: 'writing' }
}

/** Puts the page into one copy (the working copy or the published one) and returns its address on that copy's Storybook server. */
/** Base rules for the preview page whatever the generated page does: it never scrolls sideways, text wraps instead of being cut, media fits. */
export const PAGE_CSS = '*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;overflow-wrap:break-word}img,svg,video,canvas{max-width:100%;height:auto}h1,h2,h3,h4,h5,h6,p,label,[class*=eading],[class*=ypography]{white-space:normal!important;text-overflow:clip!important;max-width:100%;overflow-wrap:anywhere}table{max-width:100%}'

/**
 * Where a package's style file really is. In a monorepo the workspace packages are linked into the folder that uses them (apps/storybook/node_modules),
 * not into the repository's top folder, so the same `@scope/fonts/css/fonts.css` that works in the Storybook's setup file fails from `.alchemy/preview/`.
 * Looked up from the repository's top folder first, then from each Storybook setup folder; the answer is a path from `.alchemy/preview/`, or null.
 */
export function pathOfPackageFile(dir, spec, from = []) {
  for (const base of ['', ...from]) {
    try {
      const real = realpathSync(createRequire(join(dir, base, 'package.json')).resolve(spec))
      const root = realpathSync(dir)
      if (real.startsWith(root + sep)) return `../../${real.slice(root.length + 1).split(sep).join('/')}`
    } catch {}
  }
  return null
}
const setupFolders = (dir) => { try { return execFileSync('git', ['-C', dir, 'ls-files', '-z', '--', ':(glob)**/.storybook/preview.*'], { maxBuffer: 5e7 }).toString().split('\0').filter(Boolean).map((f) => posix.dirname(posix.dirname(f))).map((d) => (d === '.' ? '' : d)) } catch { return [] } }

/** The style files the repository's own Storybook loads for every story (its preview file's plain CSS imports), as imports from the draft folder. Without them the system's tokens are undefined on the draft page. */
export function previewStyles(dir) {
  if (!dir) return []
  let files = []
  try { files = execFileSync('git', ['-C', dir, 'ls-files', '-z', '--', ':(glob)**/.storybook/preview.*'], { maxBuffer: 5e7 }).toString().split('\0').filter(Boolean) } catch { return [] }
  const out = []
  for (const f of files) {
    let text = ''; try { text = readFileSync(join(dir, f), 'utf8') } catch { continue }
    for (const m of text.matchAll(/^import\s+['"]([^'"]+\.(?:css|scss))['"]\s*;?\s*$/gm)) {
      if (!m[1].startsWith('.')) { const at = pathOfPackageFile(dir, m[1], [posix.dirname(posix.dirname(f)) === '.' ? '' : posix.dirname(posix.dirname(f))]); out.push(at ?? m[1]); continue }
      const path = posix.normalize(posix.join(posix.dirname(f), m[1]))
      if (!path.startsWith('..') && existsSync(join(dir, path))) out.push(`../../${path}`)
    }
  }
  return [...new Set(out)]
}

/** What the repository's Storybook adds to every story page: its preview-head.html (fonts, base styles) and preview-body.html, without scripts. `bodyClass` is the theme class its head styles. */
export function previewHtml(dir) {
  const out = { head: '', body: '', bodyClass: '' }
  if (!dir) return out
  const read = (name) => {
    let files = []
    try { files = execFileSync('git', ['-C', dir, 'ls-files', '-z', '--', `:(glob)**/.storybook/${name}`], { maxBuffer: 5e7 }).toString().split('\0').filter(Boolean) } catch { return '' }
    try { return readFileSync(join(dir, files[0] ?? '/nope'), 'utf8').replace(/<script[\s\S]*?<\/script>|<script[^>]*\/?>/gi, '').slice(0, 60000) } catch { return '' }
  }
  out.head = read('preview-head.html'); out.body = read('preview-body.html')
  out.bodyClass = /\.(light-app-theme)\b/.test(out.head) ? 'light-app-theme' : ''
  return out
}

/** The page as it should be written: style files it names that aren't there (an unbuilt dist folder) are taken out, and the Storybook's own style files put in, so the page never stops on a missing file and has the tokens. */
export function withStyles(dir, source) {
  let removed = false
  const folders = setupFolders(dir)
  // A package's style file named from the top folder is pointed at the real file when only the Storybook's own folder can find it (one nothing can find is left, as the Storybook's own settings may alias it).
  const named = source.replace(/^import\s+['"]([^.'"][^'"]*\.(?:css|scss))['"]\s*;?[ \t]*\r?\n/gm, (all, spec) => { const at = pathOfPackageFile(dir, spec, folders); return at ? `import ${JSON.stringify(at)}\n` : all })
  const kept = named.replace(/^import\s+['"](\.\.\/\.\.\/[^'"]+\.(?:css|scss))['"]\s*;?[ \t]*\r?\n/gm, (all, f) => (existsSync(join(dir, f.slice(6))) ? all : (removed = true, '')))
  const have = new Set([...kept.matchAll(/^import\s+['"]([^'"]+\.(?:css|scss))['"]/gm)].map((m) => m[1]))
  const add = previewStyles(dir).filter((x) => !have.has(x))
  return removed || add.length ? kept.replace(/^(import[^\n]*\n)/m, `$1${add.map((x) => `import ${JSON.stringify(x)}\n`).join('')}`) : kept
}

/** A relative import in the page that names a file the repository no longer has (a deleted component): the dev server would show its error over every story. */
export function missingImport(dir, source) {
  const exts = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '/index.ts', '/index.tsx', '/index.js', '/index.jsx']
  for (const m of String(source).matchAll(/^import[^'"\n]*['"](\.[^'"]+)['"]/gm)) {
    const base = join(dir, HERE, m[1])
    if (!exts.some((e) => { try { return statSync(base + e).isFile() } catch { return false } })) return m[1]
  }
  return null
}

export function placePage({ root, id, dir }) {
  const page = readPage(root, id)
  if (page?.state !== 'ready') return null
  if (missingImport(dir, page.source)) { for (const f of ['coffee.jsx', 'coffee-main.jsx', 'coffee.html']) { try { rmSync(join(dir, HERE, f), { force: true }) } catch {} } return null } // the page is made again when the components are listed
  mkdirSync(join(dir, HERE), { recursive: true })
  writeIfChanged(join(dir, HERE, 'coffee.jsx'), withStyles(dir, page.source))
  writeIfChanged(join(dir, HERE, 'coffee-main.jsx'), entryFor(dir))
  writeIfChanged(join(dir, HERE, 'coffee.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Ember &amp; Oak</title><style>'+PAGE_CSS+'</style><script type="module">import RefreshRuntime from "/@react-refresh"; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => (t) => t; window.__vite_plugin_react_preamble_installed__ = true</script><script>addEventListener(\'message\',function(e){if(e.source!==parent||!e.data||e.data.alchemy!==\'overrides\')return;var s=document.getElementById(\'alchemy-edits\');if(!s){s=document.createElement(\'style\');s.id=\'alchemy-edits\';document.head.appendChild(s)}var c=typeof e.data.css===\'string\'&&e.data.css.length<200000?e.data.css:\'\';s.textContent=c;for(var h=5381,i=0;i<c.length;i++)h=((h*33)^c.charCodeAt(i))>>>0;parent.postMessage({alchemy:\'editsApplied\',h:h},e.origin)})</script></head><body><div id="root"></div><script type="module" src="./coffee-main.jsx"></script></body></html>')
  return `/@fs${encodeURI(join(dir, HERE, 'coffee.html'))}`
}
/** The mounting code for the React the repository really has: react-dom/client from 18 on, ReactDOM.render before that. */
export function entryFor(dir) {
  let major = 18
  try { major = Number(JSON.parse(readFileSync(join(dir, 'node_modules/react-dom/package.json'), 'utf8')).version.split('.')[0]) } catch {}
  return major >= 18
    ? "import React from 'react'\nimport { createRoot } from 'react-dom/client'\nimport App from './coffee.jsx'\ncreateRoot(document.getElementById('root')).render(<App />)\n"
    : "import React from 'react'\nimport ReactDOM from 'react-dom'\nimport App from './coffee.jsx'\nReactDOM.render(<App />, document.getElementById('root'))\n"
}
export const hasPage = (dir) => existsSync(join(dir, HERE, 'coffee.html'))
