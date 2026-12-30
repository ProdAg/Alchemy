// Creating a component (Change 27). Two jobs: draw the draft live (plain code turns the spec into a page the repository's own Storybook
// server draws, like the coffee page), and on Save have Claude write the real component, checked by plain code before any file is written.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { ask, jsonBlock } from '../import/ai.mjs'
import { clean } from '../import/secrets.mjs'
import { refusedPath } from '../code-proposals.mjs'
import { NAME_RE, a11yText, diffSpecs, layerSheet, svgSignature, normalise, sanitiseDraft, toJsx } from '../component-spec.mjs'
import { PAGE_CSS, checkPage, entryFor, previewHtml, previewStyles, readPage, withStyles, writeIfChanged } from './coffee-components.mjs'
import { prepare } from './components.mjs'
import { verifyFiles } from './component-verify.mjs'
import { readText } from './read.mjs'
import { planGenerated, nestedFor } from './generate-save.mjs'
import { generateComponent } from './generate-component.mjs'

export const HERE = '.alchemy/draft'
const MAX_FILES = 8, MAX_TEXT = 60 * 1024
const jobs = (globalThis.__alchemyComponentJobs ??= new Map())
const tracked = (dir) => new Set(execFileSync('git', ['-C', dir, 'ls-files', '-z'], { maxBuffer: 5e7 }).toString().split('\0').filter(Boolean))
const stateFile = (root, id) => join(root, 'raw/repos', id, 'component-save.json')
const specDir = (root, id) => join(root, 'raw/repos', id, 'component-specs')

export const readSave = (root, id) => { try { return JSON.parse(readFileSync(stateFile(root, id), 'utf8')) } catch { return null } }
const writeSave = (root, id, s) => { mkdirSync(join(root, 'raw/repos', id), { recursive: true }); writeFileSync(`${stateFile(root, id)}.tmp`, JSON.stringify({ ...s, at: new Date().toISOString() })); renameSync(`${stateFile(root, id)}.tmp`, stateFile(root, id)) }

/** The drafts the user saved from the builder, so one can be opened and changed again. Kept on this Mac, not in the repository. */
export function saveSpec(root, id, spec) {
  if (!NAME_RE.test(spec.name)) return
  mkdirSync(specDir(root, id), { recursive: true }); writeFileSync(join(specDir(root, id), `${spec.name}.json`), JSON.stringify(spec, null, 1))
}
export function readSpec(root, id, name) {
  if (!NAME_RE.test(String(name))) return null
  try { return normalise(JSON.parse(readFileSync(join(specDir(root, id), `${name}.json`), 'utf8'))).spec } catch { return null }
}
export const specNames = (root, id) => { try { return readdirSync(specDir(root, id)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)) } catch { return [] } }

/** The lines the draft page needs first so components look as they do on the coffee page: the system's own style files and theme class. */
export { previewStyles }
export function leadFor(root, id, dir = null) {
  const src = readPage(root, id)?.source ?? ''
  // A style file named on the coffee page that isn't there (an unbuilt dist folder) would stop the whole page, so those are left out.
  const lines = [...new Set([...previewStyles(dir), ...[...src.matchAll(/^import\s+['"](\.\.\/\.\.\/[^'"]+\.(?:css|scss))['"]\s*;?\s*$/gm)].map((m) => m[1]).filter((x) => !dir || existsSync(join(dir, x.slice(6))))])].map((x) => `import ${JSON.stringify(x)}\n`).join('')
  const cls = /return\s*\(\s*<div[^>]*className="([^"\n]{1,80})"/.exec(src)?.[1] ?? ''
  return { lead: lines, wrapClass: /^[\w\- ]+$/.test(cls) ? cls : '' }
}

/** Find where each used component lives in the repository, and the pictures of the icons the draft uses. */
const partsOf = (spec, components) => {
  const out = {}
  const visit = (n) => {
    if (n.type === 'component' && n.component && !out[n.component]) {
      const c = components.find((x) => x.name === n.component)
      const file = (c?.files ?? []).find((f) => /\.(tsx|jsx|ts|js)$/.test(f) && !/\.(stories|types|test|spec)\./.test(f) && !/\.d\.ts$/.test(f))
      if (file) out[n.component] = { file }
    }
    n.children.forEach(visit)
  }
  visit(spec.root)
  return out
}

/** axe-core (the engine of Storybook's accessibility add-on) from the repository's own packages, as a path, or null. */
export function axePath(dir) {
  const c = ['node_modules/axe-core/axe.min.js']
  try { for (const d of readdirSync(join(dir, 'packages'))) c.push(`packages/${d}/node_modules/axe-core/axe.min.js`) } catch {}
  return c.map((f) => join(dir, f)).find((f) => existsSync(f)) ?? null
}

/** The draft page for a design with props, variants or logic: the real generated component (written under the draft folder), drawn with sample props. */
function generatedPage({ dir, spec, state, components, icons, lead, wrapClass }) {
  const gdir = join(dir, HERE, 'gen')
  mkdirSync(gdir, { recursive: true })
  const { imports, defaults } = nestedFor({ dir, spec, components, tracked: tracked(dir), folder: `${HERE}/gen` })
  const gen = generateComponent(spec, { imports, icons, defaults, storybook: null, styleExt: 'css' })
  for (const f of gen.files) if (!/\.stories\./.test(f.name)) writeIfChanged(join(gdir, f.name), f.content)
  if (spec.logic) { // the hand-written hook is the component's own file; the draft uses a copy so the page stays inside its folder
    const own = components.find((c) => c.name === spec.name)?.files?.find((f) => new RegExp(`/${spec.name}\\.logic\\.(tsx?|jsx?)$`).test(f))
    const text = own ? readText(dir, own) : null
    writeIfChanged(join(gdir, `${spec.name}.logic.ts`), text ?? `export const use${spec.name}Logic = (_props: unknown): Record<string, unknown> => ({});\n`)
  }
  const props = {}
  for (const p of spec.props ?? []) props[p.name] = p.default !== undefined ? p.default : p.type === 'enum' ? p.values[0] : p.type === 'boolean' ? false : p.type === 'number' ? 0 : p.type === 'node' ? 'Content' : p.name
  const st = state && spec.states.find((x) => x.id === state)
  if (st?.variant) { const [k, v] = st.variant.split('='); const p = (spec.props ?? []).find((x) => x.name === k); if (p) props[k] = p.type === 'boolean' ? v === 'true' : v } else if (st) props.state = st.name
  return `import React from 'react'\n${lead}import { ${spec.name} } from './gen/${spec.name}'\n\nexport default function App() {\n  return (\n    <div ${wrapClass ? `className=${JSON.stringify(wrapClass)} ` : ''}style={{ background: 'transparent', display: 'flex', alignItems: 'flex-start' }}>\n      <${spec.name} {...${JSON.stringify(props)}} />\n    </div>\n  )\n}\n`
}

/** Writes the draft page into the working copy (git-ignored) and returns its address on that copy's Storybook server, or problems. */
export function writeDraft({ root, id, dir, spec, state = null, components = [], icons = {}, iconSigs = {} }) {
  const { lead, wrapClass } = leadFor(root, id, dir)
  let source
  if (spec.code.trim()) {
    const problems = checkPage(spec.code, { tracked: tracked(dir), names: [], here: HERE })
    if (problems.length) return { problems }
    source = svgReact(withStyles(dir, spec.code)) // the system's own style files, as on any story
  } else if (spec.props?.length || spec.logic || spec.states.some((x) => x.variant)) source = generatedPage({ dir, spec, state, components, icons, lead, wrapClass }) // props, variants, logic: the page draws the component the code writer produces, so the preview and the saved code cannot differ
  else source = toJsx(spec, { parts: partsOf(spec, components), icons, state, lead, wrapClass })
  mkdirSync(join(dir, HERE), { recursive: true })
  const axe = axePath(dir)
  const html = previewHtml(dir) // fonts and base styles the repository's Storybook gives every story
  writeIfChanged(join(dir, HERE, 'draft.jsx'), source)
  writeIfChanged(join(dir, HERE, 'draft-main.jsx'), entryFor(dir).replace('./coffee.jsx', './draft.jsx'))
  writeIfChanged(join(dir, HERE, 'draft.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Draft</title>${html.head}${spec.code.trim() ? `<script>window.__alchemyCode=1;window.__alchemyIcons=${JSON.stringify(iconSigs).replace(/</g, '\\u003c')}</script><style id="alchemy-layers">${layerSheet(spec, state, icons)}</style>` : ''}<style>${PAGE_CSS}html,body{background:transparent!important}#root{padding:16px}</style><script type="module">import RefreshRuntime from "/@react-refresh"; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => (t) => t; window.__vite_plugin_react_preamble_installed__ = true</script></head><body${html.bodyClass ? ` class="${html.bodyClass}"` : ''}>${html.body}<div id="root"></div>${axe ? `<script src="/@fs${encodeURI(axe)}"></script>` : ''}<style id="alchemy-hl"></style><script>new ResizeObserver(()=>{var h=Math.ceil(document.getElementById("root").getBoundingClientRect().height);parent.postMessage({alchemyDraft:"size",h:h},"*")}).observe(document.getElementById("root"));addEventListener("message",function(e){if(e.source!==parent||!e.data||e.data.alchemyDraft!=="select")return;var id=String(e.data.id||"").replace(/[^\\w-]/g,"");document.getElementById("alchemy-hl").textContent=id?'[data-id="'+id+'"]{outline:2px solid #4d8aff!important;outline-offset:1px;background-image:linear-gradient(rgba(77,138,255,.12),rgba(77,138,255,.12))}':''});parent.postMessage({alchemyDraft:"ready"},"*");(function(){if(!window.axe)return;var t;function run(){clearTimeout(t);t=setTimeout(function(){axe.run(document.getElementById("root"),{runOnly:{type:"tag",values:["wcag2a","wcag2aa","best-practice"]}}).then(function(r){parent.postMessage({alchemyDraft:"a11y",violations:r.violations.slice(0,20).map(function(v){return{id:v.id,impact:v.impact,help:v.help,nodes:v.nodes.slice(0,3).map(function(n){return{html:String(n.html).slice(0,220),why:String(n.failureSummary||"").replace(/\s+/g," ").slice(0,300)}})}})},"*")},function(){})},700)}new MutationObserver(run).observe(document.getElementById("root"),{childList:true,subtree:true,attributes:true,characterData:true});addEventListener("load",run);run()})();(function(){if(!window.__alchemyCode)return;addEventListener("message",function(e){if(e.data&&e.data.alchemyDraft==="css"&&typeof e.data.css==="string"){var el=document.getElementById("alchemy-layers");if(el)el.textContent=e.data.css}});var last="",t;var SKIP=["script","style","option","noscript"];function h(x){var n=5381;for(var i=0;i<x.length;i++)n=((n*33)^x.charCodeAt(i))>>>0;return n.toString(36)}function camel(k){return k.replace(/-([a-z])/g,function(m,c){return c.toUpperCase()})}function styleOf(el){var o={};(el.getAttribute("style")||"").split(";").forEach(function(p){var i=p.indexOf(":");if(i<1)return;var v=p.slice(i+1).trim();if(v)o[camel(p.slice(0,i).trim())]=v});if(o.border){var b=o.border.split(" ");if(b.length>=3){o.borderWidth=b[0];o.borderStyle=b[1];o.borderColor=b.slice(2).join(" ")}delete o.border}if(o.display==="flex"||o.display==="inline-flex")o.layout=o.flexDirection==="column"?"column":"row";return o}function strip(x){var o="";for(var i=0;i<x.length;i++)if(x.charCodeAt(i)>32)o+=x.charAt(i);return o}function sigOf(el){var d=[].map.call(el.querySelectorAll("path"),function(p){return strip(p.getAttribute("d")||"")}).filter(Boolean).join("|");return d?h(d):""}var count=0;function walk(el,pid,idx,rep,dep){var tag=el.tagName.toLowerCase();if(count>=110)return null;count++;var id=el.getAttribute("data-id");if(!id){id="a"+h(pid+"/"+tag+":"+(rep?"*":idx));el.setAttribute("data-id",id)}var kids=tag==="svg"?[]:[].filter.call(el.children,function(c){return SKIP.indexOf(c.tagName.toLowerCase())<0});var text=!kids.length?(el.textContent||"").trim():"";var tags={};kids.forEach(function(c){var g=c.tagName.toLowerCase();tags[g]=(tags[g]||0)+1});var seen={},seenTag={},out=[];kids.forEach(function(c,i){var g=c.tagName.toLowerCase(),r=tags[g]>=4&&!c.getAttribute("data-id");var cid=c.getAttribute("data-id");if(!cid&&r){cid="a"+h(id+"/"+g+":*");c.setAttribute("data-id",cid)}if(cid&&seen[cid])return;if(cid)seen[cid]=1;if(dep>=8)return;var n=walk(c,id,i,r,dep+1);if(n)out.push(n)});var sig=tag==="svg"?sigOf(el):"",ic=sig&&window.__alchemyIcons[sig];var name=el.getAttribute("data-layer")||el.getAttribute("aria-label")||(rep?tag:text?text.slice(0,30):tag==="svg"?"Icon":tag);var st=styleOf(el);if(ic){["width","height"].forEach(function(k){if(!st[k]&&el.getAttribute(k)){var v=el.getAttribute(k);st[k]=isNaN(Number(v))?v:v+"px"}})}return{id:id,type:ic?"icon":text?"text":"frame",icon:ic||undefined,name:ic&&name==="Icon"?ic:name,style:st,text:text.slice(0,400),children:out}}function report(){clearTimeout(t);t=setTimeout(function(){var r=document.getElementById("root"),first=r&&r.firstElementChild;if(!first)return;count=0;var tree=walk(first,"",0,false,0);var j=JSON.stringify(tree);if(j!==last){last=j;parent.postMessage({alchemyDraft:"tree",tree:tree},"*")}},600)}new MutationObserver(report).observe(document.getElementById("root"),{childList:true,subtree:true,attributes:true,attributeFilter:["style","class"]});addEventListener("load",report);report()})()</script><script type="module" src="./draft-main.jsx"></script></body></html>`)
  return { url: `/@fs${encodeURI(join(dir, HERE, 'draft.html'))}`, problems: [], a11y: !!axe }
}
/** A repository's icon imports such as `import Arrow from './arrow.svg?react'` are turned into components by a build plugin the preview server may not have (the import then
 *  gives a web address, and drawing it as a tag fails: a blank preview). The draft page draws the same file as a mask in the current text colour instead. */
export function svgReact(source) {
  let n = 0
  return source.replace(/^import\s+(\w+)\s+from\s+(['"])([^'"]+\.svg)\?(?:react|component)\2\s*;?[ \t]*$/gm, (all, name, q, file) => {
    const url = `__svg${n++}`
    return `import ${url} from ${q}${file}${q}\nconst ${name} = ({ size = '1em', style, ...p }) => <span aria-hidden="true" {...p} style={{ display: 'inline-block', width: size, height: size, flex: 'none', background: 'currentColor', WebkitMask: \`url(\${${url}}) center / contain no-repeat\`, mask: \`url(\${${url}}) center / contain no-repeat\`, ...style }} />`
  })
}
export const discardDraft = (dir) => rmSync(join(dir, HERE), { recursive: true, force: true })

// ---- Save ----
const BANNED = [
  [/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/, 'reaches the network'],
  [/\beval\s*\(|new\s+Function\b|\bimport\s*\(/, 'runs text as code'],
  [/dangerouslySetInnerHTML|innerHTML/i, 'writes raw markup'], [/document\.cookie|localStorage|sessionStorage|indexedDB/, 'reads stored data'],
  [/window\.(open|parent|top)|\bparent\.|postMessage|location\s*[.=]/, 'reaches outside its page'],
  [/child_process|\bprocess\.env\b|require\(\s*['"]fs/, 'reaches the machine'],
]
const EXT = ['', '.tsx', '.ts', '.jsx', '.js', '.mjs', '.css', '.scss', '.less', '/index.tsx', '/index.ts', '/index.jsx', '/index.js']

/** The folder new components may be written under: the folder all existing components share, else the top folders they sit in. */
export function allowedRoots(components, trackedSet) {
  const files = components.flatMap((c) => c.files ?? []).filter((f) => trackedSet.has(f))
  if (!files.length) return trackedSet.has('src') || [...trackedSet].some((f) => f.startsWith('src/')) ? ['src/'] : []
  const parts = files.map((f) => f.split('/').slice(0, -1))
  let common = parts[0]
  for (const p of parts) { let i = 0; while (i < common.length && i < p.length && common[i] === p[i]) i++; common = common.slice(0, i) }
  return common.length ? [`${common.join('/')}/`] : [...new Set(files.filter((f) => f.includes('/')).map((f) => `${f.split('/')[0]}/`))]
}

/** The package names the repository already uses, so new code can't import one that isn't there. */
export function knownPackages(dir, trackedSet) {
  const out = new Set(['react', 'react/jsx-runtime'])
  for (const f of [...trackedSet].filter((p) => /(^|\/)package\.json$/.test(p)).slice(0, 200)) {
    try {
      const j = JSON.parse(readFileSync(join(dir, f), 'utf8'))
      if (j.name) out.add(j.name)
      for (const k of ['dependencies', 'devDependencies', 'peerDependencies']) for (const n of Object.keys(j[k] ?? {})) out.add(n)
    } catch {}
  }
  return out
}

/** Problems with the files Claude wrote, [] when fine. Nothing is written until this is empty. */
/** Where Storybook looks for stories: the globs in the repository's .storybook/main file, as repository paths (the story folders it reads). */
export function storyGlobs(dir, trackedSet) {
  const out = []
  for (const f of trackedSet) {
    if (!/(^|\/)\.storybook\/main\.(m?[jt]s|cjs)$/.test(f)) continue
    let text = ''; try { text = readFileSync(join(dir, f), 'utf8') } catch { continue }
    const list = /\bstories\s*:\s*\[([\s\S]*?)\]/.exec(text)?.[1] ?? ''
    for (const m of list.matchAll(/(?:^|[,\s])(['"`])(\.{1,2}\/[^'"`]+)\1/g)) {
      const g = posix.normalize(posix.join(posix.dirname(f), m[2]))
      if (!g.startsWith('..') && /\.stories\./.test(g)) out.push(g)
    }
  }
  return [...new Set(out)]
}
const globRe = (g) => new RegExp('^' + g.replace(/[.+^$\\[\]]/g, '\\$&').replace(/\*\*\//g, '\u0001').replace(/\*\*/g, '\u0002').replace(/\*/g, '[^/]*').replace(/\u0001/g, '(?:.*/)?').replace(/\u0002/g, '.*')
  .replace(/@\(([^)]*)\)/g, '(?:$1)').replace(/\{([^}]*)\}/g, (_, x) => `(?:${x.replace(/,/g, '|')})`) + '$')
/** The folder part of a glob, before its first wildcard. */
export const globFolder = (g) => g.split('/').filter((x, i, a) => !/[*{@(]/.test(x) && a.slice(0, i).every((y) => !/[*{@(]/.test(y)) && i < a.length - 1).join('/') + '/'

export function checkFiles(files, { tracked: t, components, packages, dir = null, stories = [], replace = new Set(), states = [] }) {
  const problems = []
  if (!Array.isArray(files) || !files.length) return ['There were no files.']
  if (files.length > MAX_FILES) return [`${files.length} files; ${MAX_FILES} is the most.`]
  // Where the components sit, and where Storybook reads stories from (the two can differ: a story must be found to be shown).
  const roots = [...new Set([...allowedRoots(components, t), ...stories.map(globFolder)])], seen = new Set(), news = new Set(files.map((f) => f?.path))
  const lower = new Set([...t].map((x) => x.toLowerCase()))
  for (const f of files) {
    const path = f?.path, text = f?.content
    if (typeof path !== 'string' || typeof text !== 'string') { problems.push('A file had no path or no content.'); continue }
    const why = refusedPath(path)
    if (why) { problems.push(why); continue }
    const own = replace.has(path) // a file of the component being edited may be rewritten; nothing else may
    if (!own && !roots.some((r) => path.startsWith(r))) { problems.push(`${path} is outside ${roots.join(' or ') || 'the components folder'}.`); continue }
    // Never over a tracked file, an untracked one on disk, or one that differs only by letter case (macOS treats those as the same file).
    if (!own && (t.has(path) || lower.has(path.toLowerCase()) || (dir && existsSync(join(dir, path))))) { problems.push(`${path} already exists; new components never replace a file.`); continue }
    if (seen.has(path)) { problems.push(`${path} is listed twice.`); continue }
    seen.add(path)
    if (text.length > MAX_TEXT) { problems.push(`${path} is far too long.`); continue }
    if (clean(text, path).removed) { problems.push(`${path} looks like it holds a secret.`); continue }
    if (/\.(tsx?|jsx?|mjs|cjs)$/.test(path)) for (const [re, w] of BANNED) if (re.test(text)) problems.push(`${path} ${w}.`)
    problems.push(...runtimeProblems(path, text))
    for (const m of text.matchAll(/(?:^|\n)\s*(?:import|export)\s+(?:[\s\S]*?\sfrom\s+)?['"]([^'"]+)['"]/g)) {
      const spec = m[1]
      if (spec.startsWith('.')) {
        const base = posix.normalize(posix.join(posix.dirname(path), spec.split('?')[0]))
        if (base.startsWith('..') || !EXT.some((e) => t.has(base + e) || news.has(base + e))) problems.push(`${path} imports "${spec}", which is not a file in the repository.`)
      } else {
        const pkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]
        if (!packages.has(pkg) && !packages.has(spec)) problems.push(`${path} imports "${spec}", a package this repository doesn't use.`)
      }
    }
  }
  if (stories.length && !replace.size && !problems.length) {
    const res = stories.map(globRe)
    if (!files.some((f) => /\.stories\./.test(f.path) && res.some((re) => re.test(f.path)))) problems.push(`No story is where Storybook looks for stories (${stories.map(globFolder).join(', ')}). Put the component and its story in one of those folders, beside the existing components.`)
  }
  // Every state of the design must be shown by a story, or the Overview and the gallery miss what the Build tab shows.
  const storyText = files.filter((f) => /\.stories\./.test(f?.path ?? '') && typeof f.content === 'string').map((f) => f.content.toLowerCase().replace(/[^a-z0-9]/g, '')).join('\n')
  if (storyText && !problems.length) {
    const missing = states.filter((x) => !storyText.includes(String(x.name).toLowerCase().replace(/[^a-z0-9]/g, '')))
    if (missing.length) problems.push(`The story file doesn't show the state${missing.length > 1 ? 's' : ''} ${missing.map((x) => x.name).join(', ')}. Add a story for each state, with the props that switch it on.`)
  }
  return problems
}

/**
 * Mistakes that crash a story at run time and that code can see: an event read inside a state-update callback (React has finished with the
 * event by then, so `e.target` is null). Gives a message per place, [] when none.
 */
export function runtimeProblems(path, text) {
  if (!/\.(tsx|jsx|ts|js)$/.test(path)) return []
  const out = []
  // An icon drawn as an emoji or an entity is never the design system's icon.
  if (/[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}]|&#(?:x1F[0-9A-Fa-f]{3}|1[2-9]\d{4});/u.test(text)) out.push(`${path}: an emoji is used where the design system's icon belongs. Import the icon from the system's icon library instead.`)
  for (const m of text.matchAll(/\b(set[A-Z]\w*|dispatch)\(\s*(?:\(\s*(\w*)[^)]*\)|(\w+))\s*=>/g)) {
    // The callback's body: from the arrow to the matching close of the call.
    let depth = 1, i = m.index + m[0].length
    for (; i < text.length && depth > 0; i++) { const c = text[i]; if (c === '(') depth++; else if (c === ')') depth--; }
    const body = text.slice(m.index + m[0].length, i)
    const own = m[2] || m[3] || ''
    const hit = [...body.matchAll(/\b(\w+)\.(target|currentTarget)\b/g)].find((x) => x[1] !== own)
    if (hit) out.push(`${path}: ${m[1]}(…) reads ${hit[0]} inside its callback; React has finished with the event by then, so it is null. Read the value into a variable in the event handler first, then use the variable.`)
  }
  return out
}

/** The Overview story of each component the design uses as a layer, so a nested component is drawn the way its story shows it (an always-open tooltip needs the story's own props). */
export function nestedStoriesFor(dir, spec, trackedSet) {
  const norm = (x) => String(x).toLowerCase().replace(/[^a-z0-9]/g, '')
  const names = new Set(); const walk = (n) => { if (n.type === 'component' && n.component) names.add(n.component); (n.children ?? []).forEach(walk) }; walk(spec.root)
  const out = []
  for (const name of [...names].slice(0, 4)) {
    const f = [...trackedSet].find((x) => /\.stories\.(tsx?|jsx?)$/.test(x) && norm(x.split('/').pop().split('.')[0]) === norm(name))
    const t = f ? readText(dir, f) : null
    if (t) out.push(`--- ${f}\n${t.slice(0, 3500)}`)
  }
  return out.join('\n')
}

/** Two small existing components with their story, style and types files, to copy the conventions from. Put in the prompt so Claude needn't search for them. */
export function examplesFor(dir, components, trackedSet) {
  const norm = (x) => String(x).toLowerCase().replace(/[^a-z0-9]/g, '')
  const sized = []
  for (const c of components) {
    const dirs = new Set((c.files ?? []).map((f) => f.split('/').slice(0, -1).join('/')))
    const files = new Set((c.files ?? []).filter((f) => trackedSet.has(f)))
    for (const f of trackedSet) if (dirs.has(f.split('/').slice(0, -1).join('/')) && norm(f.split('/').pop().split('.')[0]) === norm(c.name)) files.add(f)
    if (![...files].some((f) => /\.stories\./.test(f)) || files.size > 6) continue
    const texts = [...files].filter((f) => /\.(tsx?|jsx?|s?css|less)$/.test(f)).map((f) => [f, readText(dir, f)]).filter(([, t]) => t !== null)
    const size = texts.reduce((a, [, t]) => a + t.length, 0)
    if (size >= 1200 && size <= 14000) sized.push({ name: c.name, texts, size })
  }
  return sized.sort((a, b) => a.size - b.size).slice(0, 2).map((e) => `Example component ${e.name}:\n${e.texts.map(([f, t]) => `--- ${f}\n${clean(t.slice(0, 6000), f).text}`).join('\n')}`).join('\n\n')
}

/** An edit that only changes what layers look like (no layers or states added, removed or renamed): the files and the list of changes are enough, so Claude is not asked to redo the stories or read other components. */
function quickPrompt({ systemName, spec, roots, current, changes, extra, a11y }) {
  const issues = a11yText(a11y)
  return `You change the existing component "${spec.name}" of the design system "${systemName}". Its current files, whole:

${current.map((f) => `--- ${f.path}\n${f.content}`).join('\n')}

The user changed these things in the visual builder. Make exactly these changes in the files, nothing else:
${changes.lines.map((l) => `- ${l}`).join('\n')}

A value such as var(--space-4) is a link to a token and must stay a link to that token in your styles, never become a number; a plain value is a hard-coded value to keep as written. Some of these changes may already be in the files: leave those as they are. Do not rewrite the stories, add props or restyle anything that is not listed.
${issues ? `\nThese accessibility problems were found in the design: do not introduce them, and fix them if the change touches them:\n${issues}\n` : ''}
Rules, checked by code (files that break one are thrown away):
- Change only the files shown above, under ${roots.join(' or ') || 'the components folder'}.
- Imports are React, packages the repository already uses, or its own files by relative path; not another package's build output (dist).
- No network, no eval, no dynamic import, no raw HTML injection, no storage.
- Every layer listed as added must be drawn by the code: a text layer as its literal text in an element inside its parent, next to the children if the component takes them. Do not leave one out because the component already renders its children. Keep the order of the siblings as listed, in the element that holds them, so its gap and direction apply between them. Put the layer's id on the element that draws it as a data-id attribute, exactly as given in its (id ...) (on a component layer, on the element around that component), so the design finds its layer in the code again after a reload. A component layer is that component drawn the way its Overview story draws it (below): with the same props, so that it is visible by default, for example a tooltip that is open on mount (shouldShowOnMount), never an invisible anchor that shows only on hover or click. Edit this component's own files; do not make a new component. A prop may control a layer, but its default must draw the layer: with no props set the component looks like the design, and the Overview story shows every layer.
${extra}
Reply with exactly one block and nothing else, a JSON list with only the files you change, each whole:
\`\`\`alchemy-files
[{"path": "<path in the repository>", "content": "<the whole file>"}]
\`\`\``
}

export function savePrompt({ systemName, spec, roots, stories = [], examples = '', nested = '', list = '', current = [], extra = '', a11y = [], changes = null }) {
  if (current.length && changes?.lines?.length && !changes.structural) return quickPrompt({ systemName, spec, roots, current, changes, extra, a11y })
  const issues = a11yText(a11y)
  const states = spec.states.length ? spec.states.map((s) => `- ${s.name}: ${s.description || '(no description)'}`).join('\n') : '(none described)'
  const editing = current.length > 0
  return `${editing ? `You change the existing component "${spec.name}" of the design system "${systemName}" to match the design below, keeping what already works. Its current files, whole:\n\n${current.map((f) => `--- ${f.path}\n${f.content}`).join('\n')}\n\nReturn every file you change with its whole new content and the same path (files you leave alone: leave out). Add a new file only if the design needs one.\n\n` : ''}${editing ? 'The user changed its design in a visual builder.' : `You add one new component to the design system "${systemName}". The user designed it in a visual builder.`} Write it as a real component that belongs in this repository.

${nested ? `The Overview stories of the components used as layers in the design (draw each layer with the props its story uses):\n${nested}\n\n` : ''}${examples ? `Two existing components, whole, to copy the conventions from (language, framework, styling method, file layout, naming, exports, props, stories). Everything you need is here: do not search or open other files unless an import path below is unclear. Be quick.\n\n${examples}\n\n${list ? `Other components you may import, by file:\n${list}\n\n` : ''}` : ''}The repository's files are in s1-files/ (list: s1-found.txt: kind, repository path, copy). Read two or three existing components first and write the new one exactly the way they are written: same language, framework, styling method, file layout, naming, export style, how props and refs are passed, and the same kind of story file and test file if components have them.

The design (JSON; each layer has a type, a style and optional per-state changes; a value such as var(--space-4) is a link to a token and must stay a link to that token in your styles, never become a number; a plain value is a hard-coded value to keep as written):
${JSON.stringify({ name: spec.name, description: spec.description, root: spec.root, states: spec.states }, null, 1)}

States the user named, with what each does in their own words:
${states}

How the states relate to each other, in the user's words:
${spec.relations || '(not described)'}
${spec.code.trim() ? `\nThe user also wrote this code as a starting point. Keep what it does, and rewrite it to the repository's conventions. Its elements carry data-id marks that tie them to the design's layers; each layer's "style" is its look in the design, and a layer whose style differs from its "base" (what the code gave it) has been changed by the user in the builder: make that change in the code. Keep the data-id marks on the elements:\n${spec.code}\n` : ''}
A style value hidden: "true" means the layer is not shown (display none) in that state or by default; hidden: "false" in a state shows a layer the default hides. Use it to remove or swap layers between states, with real conditional rendering or styles, whichever fits the repository.\n\n${changes?.added?.length ? `These layers were just added in the builder and must be drawn by the code (a text layer as its literal text in an element inside its parent, next to the children if the component takes them; never left out because the component already renders its children): ${changes.added.map((a) => `${a.type} "${a.name}"${a.text ? ` with text ${JSON.stringify(a.text)}` : ''}${a.position ? ` (inside "${a.parent}", ${a.position})` : ''}`).join(', ')}. Each goes in the order given, as a direct child of the same element that holds its siblings, so that element's direction and gap apply between them. Put the layer's id on the element that draws it as a data-id attribute, exactly as given in its (id ...) (on a component layer, on the element around that component), so the design finds its layer in the code again after a reload. A component layer is that component drawn the way its Overview story draws it (below): with the same props, so that it is visible by default, for example a tooltip that is open on mount (shouldShowOnMount), never an invisible anchor that shows only on hover or click. Edit this component's own files; do not make a new component. A prop may control a layer, but its default must draw the layer: with no props set the component must look like the design, and the Overview story must show every layer; if a sibling is the element's own bare text, give that text its own element or place the new one on the right side of it.\n\n` : ''}Fill every gap so the component is complete and usable, in the way this repository's components are: props for the text, icons and options the design implies, sensible defaults, types if the repository uses them, the states as real code (infer ":hover", ":focus-visible", ":disabled", "loading" and the like from each state's name and description), keyboard and screen reader support, and stories (see below). Use the repository's existing components for any layer of type "component" (import them from their source files). Use only packages the repository already uses.
${issues ? `\nAn automatic accessibility check (axe, WCAG 2 A and AA) of this design's preview found these problems. The component you write must not have them: fix each in the code (names and labels, roles, contrast with the tokens, focus, sizes), and keep it accessible everywhere else:\n${issues}\n` : ''}
Look: after you answer, the component is drawn with the args of your Overview story and compared with the design's preview, pixel by pixel. The Overview story must draw the design's default look exactly (its own text, icons, sizes and spacing, an opened or filled-in state if the design shows one).
Stories, to the standard of the repository's best ones (the story is what people see when they open the component, so it must show everything the Build tab shows):
- Every state of the design is a real prop of the component that switches it on, with a JSDoc line: a boolean for a state such as loading, disabled, selected or error, and for a state the pointer causes (hover, pressed, focus) a prop that forces it (for example forceHover) as well as the real :hover, :active and :focus-visible styles. Layers the design hides or shows per state really appear and disappear.
- The Overview story is the default look, using the design's own text and icon as args, so Controls offers every prop and every state can be switched on there; follow how the examples write Overview.
- One more story per state, named for it (Default, then each state), whose args switch that state on; and one gallery story that draws every state side by side with a label, plus any size or kind the design implies. The Loading state must show its spinner or other loading layer.
- Event handlers read what they need from the event first (for example const next = e.target.value) and only then call setState; never read e.target or e.currentTarget inside a setState callback, it is already gone by then and the story crashes.
- No state of the design is left out, and no state appears that the design doesn't have.

Rules, checked by code (files that break one are thrown away):
- ${editing ? 'Change only the files shown above; any new file goes' : 'Only new files'}, under ${roots.join(' or ') || 'the components folder'}. ${stories.length ? `Storybook only finds stories matching ${stories.join(' or ')}: write the component and its story file (*.stories.tsx, showing every state) inside those, beside the existing components; do not create a new package.` : 'Include a story file.'} ${editing ? '' : 'Never change an existing file. '}At most ${MAX_FILES} files, each under ${MAX_TEXT / 1024} KB.
- Imports are React, packages the repository already uses, or its own files by relative path.
- Do not import from a package of this repository by a path that is its build output (dist, or a lib/* path that its package.json maps to dist): it may not be built on this Mac, so the preview would not load. Import its source files by relative path, or its svg files the way the repository's other code does.
- No network, no eval, no dynamic import, no raw HTML injection, no storage.
${extra}
Reply with exactly one block and nothing else, a JSON list:
\`\`\`alchemy-files
[{"path": "<path in the repository>", "content": "<the whole file>"}]
\`\`\``
}

/**
 * Has Claude write the component (background; one at a time per system). `commit(files)` writes the files and returns the component's
 * record; it runs only after the checks pass. Progress is in `component-save.json`, which the screen polls.
 */
export function saveComponent({ root, id, dir, systemName, spec: input, before = null, components, command, model = 'sonnet', askClaude = ask, commit, edit = false, existing = [], afterSave = null, a11y = [], icons = {}, verify = verifyFiles }) {
  if (jobs.has(id)) return { state: 'failed', error: 'Another component is still being written. Wait for it to finish.' }
  const { spec, problems } = normalise(input)
  if (!NAME_RE.test(spec.name)) return { state: 'failed', error: 'Give the component a name that starts with a capital letter and uses only letters and numbers.' }
  if (!edit && components.some((c) => c.name === spec.name)) return { state: 'failed', error: `There is already a component called ${spec.name}.` }
  if (edit && (!components.some((c) => c.name === spec.name) || !existing.length)) return { state: 'failed', error: `${spec.name} has no files to change.` }
  if (problems.some((p) => !/more than|left out/i.test(p))) return { state: 'failed', error: problems[0] }
  writeSave(root, id, { state: 'writing', name: spec.name })
  const work = join(root, 'raw/repos', id, 'component-work')
  let lastStep = '', t0 = Date.now(), tPrev = t0
  const times = [] // how long each step took, kept in the save record so slow steps can be seen
  const steps = [] // every step so far, each once, so the screen can list what has happened
  const step = (text) => { if (text !== lastStep) { const now = Date.now(); if (lastStep) times.push(`${lastStep}: ${((now - tPrev) / 1000).toFixed(1)}s`); tPrev = now; lastStep = text; if (!steps.includes(text)) steps.push(text); writeSave(root, id, { state: 'writing', name: spec.name, step: text, steps: steps.slice(-8) }) } }
  jobs.set(id, (async () => {
    await Promise.resolve() // the job must be registered before it can finish: a save that needs no waiting (nothing changed) would otherwise clear its entry first and leave it stuck
    try {
      const t = tracked(dir), packages = knownPackages(dir, t), stories = storyGlobs(dir, t), roots = [...new Set([...allowedRoots(components, t), ...stories.map(globFolder)])]
      if (!roots.length) throw new Error('This system has no components folder to put it in.')
      const current = edit ? existing.slice(0, 12).map((path) => ({ path, content: clean(String(readText(dir, path) ?? '').slice(0, 40000), path).text })) : []
      const replace = new Set(existing)
      step('Reading similar components')
      prepare(dir, work, [])
      const changes = edit && before ? (() => { try { return diffSpecs(normalise(before).spec, spec) } catch { return null } })() : null
      if (changes && !changes.lines.length) { // nothing differs from the saved design (its edits already went into the files as they were made): only the design record is kept
        step('Keeping the design'); saveSpec(root, id, spec)
        writeSave(root, id, { state: 'done', name: spec.name, files: [], steps: ['Keeping the design'], times: [], total: `${((Date.now() - t0) / 1000).toFixed(0)}s`, component: spec.name })
        return
      }
      const quick = !!(changes?.lines?.length && !changes.structural) // only looks changed: no other components to read
      const examples = quick ? '' : examplesFor(dir, components, t)
      const nested = quick ? '' : nestedStoriesFor(dir, spec, t)
      const others = components.slice(0, 60).map((c) => { const f = (c.files ?? []).find((x) => /\.(tsx|jsx|ts|js)$/.test(x) && !/\.(stories|types|test|spec)\./.test(x) && !/\.d\.ts$/.test(x)); return f ? `- ${c.name}: ${f}` : null }).filter(Boolean).join('\n')
      let extra = '', files = null, last = []
      // Change 35 M1: a new component, or one this app generated, is written from its design by code (no Claude); if the checks refuse it, Claude writes it as before.
      try {
        const plan = !process.env.ALCHEMY_NO_GENERATE && planGenerated({ dir, spec, components, existing, tracked: t, roots, icons, edit })
        if (plan) {
          step('Writing the files from the design')
          let why = checkFiles(plan.files, { tracked: t, components, packages, dir, stories, replace, states: spec.states.filter((x) => !x.variant) })
          if (!why.length && verify) { step('Testing the new component'); const v = await verify(dir, plan.files, { outDir: work, name: spec.name }); why = [...v.problems] }
          if (!why.length) files = plan.files; else { last = why; step(`Generated files refused, asking Claude: ${why[0].slice(0, 90)}`) }
        }
      } catch (e) { last = [String(e.message)] }
      for (let attempt = 0; attempt < 3 && !files; attempt++) {
        const turn = await askClaude({ cwd: work, command, model, text: savePrompt({ systemName, spec, roots, stories, examples, nested, list: quick ? '' : others, current, extra, a11y, changes }), onActivity: (kind) => step(kind === 'reading' ? 'Reading existing components' : kind === 'searching' ? 'Looking through the repository' : 'Writing the component') })
        step('Checking the files')
        let list = null, why = []
        try { list = jsonBlock(turn.reply, 'alchemy-files') } catch (e) { why = [e.message] }
        if (!list && !why.length) why = ['There was no alchemy-files block.']
        if (list) why = checkFiles(list, { tracked: t, components, packages, dir, stories, replace, states: spec.states.filter((x) => !x.variant) })
        if (list && !why.length) for (const a of changes?.added ?? []) if (a.type === 'text' && a.text.trim() && !list.some((f) => String(f.content).includes(a.text.trim()))) why.push(`The text layer "${a.name}" (${JSON.stringify(a.text)}) is not drawn: put its text in an element of the component.`) // a layer added in the builder must reach the code
        // Then the component is tried for real: the repository's own type check and the component's tests (the working copy is put back after).
        if (list && !why.length && verify) { step('Testing the new component'); const v = await verify(dir, list, { outDir: work, name: spec.name }); why = [...v.problems, ...(attempt < 2 ? v.looks ?? [] : [])]
          if (attempt === 2 && !why.length && v.looks?.length) step('Kept, but it still differs from the design preview') }
        if (!why.length) files = list
        else { last = why; step(`Fixing: ${why[0].slice(0, 110)}`); extra = `\nYour last answer was rejected:\n${why.map((p) => `- ${p}`).join('\n')}\nFix every point and reply again with the whole list.\n` }
      }
      if (!files) throw new Error(`The files Claude wrote were refused after three tries: ${last.slice(0, 3).join(' ')}${last.length > 3 ? ` (and ${last.length - 3} more)` : ''}`)
      step('Adding the files to your repository')
      saveSpec(root, id, spec)
      const result = commit({ spec, files })
      times.push(`${lastStep}: ${((Date.now() - tPrev) / 1000).toFixed(1)}s`)
      writeSave(root, id, { state: 'done', name: spec.name, files: files.map((f) => f.path), steps: steps.slice(-8), times, total: `${((Date.now() - t0) / 1000).toFixed(0)}s`, ...result })
      if (afterSave) Promise.resolve().then(() => afterSave(spec)).catch(() => {}) // the guidelines follow; Save is already done
    } catch (e) {
      writeSave(root, id, { state: 'failed', name: spec.name, error: String(e.message).replace(/\s+/g, ' ').slice(0, 600) })
    } finally { rmSync(work, { recursive: true, force: true }); jobs.delete(id) }
  })())
  return { state: 'writing' }
}
export const clearSave = (root, id) => rmSync(stateFile(root, id), { force: true })
export const existsDraft = (dir) => existsSync(join(dir, HERE, 'draft.html'))

// ---- A first draft from the AI ----
const DRAFT_TOKEN_TYPES = new Set(['color', 'dimension', 'number', 'fontFamily', 'fontWeight', 'shadow', 'duration'])

/** What Claude is asked when the user starts a new component: a first design to edit, not code. */
export function draftPrompt({ systemName, name, description, relations, tokens = [], icons = [], components = [] }) {
  const toks = tokens.filter((t) => DRAFT_TOKEN_TYPES.has(t.type) && !String(t.id).startsWith('sets.')).slice(0, 320).map((t) => `${t.id}: ${String(t.value ?? '').replace(/\s+/g, ' ').slice(0, 28)}`)
  return `You draft one new component "${name}" for the design system "${systemName}". The user describes it; you reply with a first design that they will then edit in a visual builder. Do not read any files: everything you need is below. Be quick.

Name: ${name}
What it is for: ${description.trim() || '(not said: infer it from the name)'}
How the states relate, in the user's words: ${relations.trim() || '(not said)'}

The design is one JSON object: {"name": "${name}", "description": "what it is for", "root": a layer, "states": [{"id": "s1", "name": "Hover", "description": "what it does, in plain English"}], "relations": "how the states relate, in plain English"}. A layer is {"id": any short unique text, "type": "frame" | "text" | "icon" | "component", "name": a label, "style": {...}, "states": {"<state id>": {only what changes in that state}}, "children": [layers]}; only frames and components hold children; text layers also have "text", icon layers "icon", component layers "component" and "props". Style keys, each a CSS value as text: layout (row, column or none), alignItems, justifyContent, gap, flexWrap, width, height, minWidth, maxWidth, padding, margin, opacity, borderRadius, background, borderWidth, borderStyle, borderColor, boxShadow, overflow, color, font, fontFamily, fontSize, fontWeight, lineHeight, letterSpacing, textAlign, hidden ("true" hides the layer in that state or by default; "false" in a state shows a layer the default hides).

Rules:
- The root is a frame, layout row or column. Build the component from frames, text, icons and existing components, the way a designer would: at most 15 layers.
- Link tokens wherever one fits, written var(--id) with an id from the list below, exactly. Spacing, colours, radius and type all come from tokens. Hard-code a value only when no token fits.
- A text layer starts with sensible text for this component, with its font family, size, weight, line height and colour from tokens.
- An icon layer's "icon" is exactly one of the icon names below. A component layer's "component" is exactly one of the component names below. Use them only where the description calls for them.
- Add a state for each one the user's words name or clearly imply (Hover, Pressed, Focused, Disabled, Loading and the like), numbered s1, s2, and in each layer's "states" give only what changes, for example a darker background on hover, or an icon hidden while loading. No state is needed when none is implied.

Tokens (id: value):
${toks.join('\n') || '(none)'}

Icons: ${icons.slice(0, 150).join(', ') || '(none: use no icon layers)'}

Components${components.length ? ' (name: props)' : ''}: ${components.slice(0, 40).map((c) => `${c.name}${c.props?.length ? `: ${c.props.slice(0, 8).join(', ')}` : ''}`).join('; ') || '(none: use no component layers)'}

Reply with exactly one block and nothing else:
\`\`\`alchemy-component
{...}
\`\`\``
}

/** Ask Claude for a first design. Gives a spec the builder can open, or throws a short reason. */
export async function draftComponent({ root, id, systemName, name, description = '', relations = '', tokens, icons, components, command, model = 'sonnet', askClaude = ask }) {
  if (!NAME_RE.test(name)) throw new Error('Start the name with a capital letter; letters and numbers only.')
  const work = join(root, 'raw/repos', id, 'component-work')
  mkdirSync(work, { recursive: true })
  const turn = await askClaude({ cwd: work, command, model, timeoutMs: 180000, text: draftPrompt({ systemName, name, description, relations, tokens, icons: icons.map((i) => i.name), components }) })
  let obj
  try { obj = jsonBlock(turn.reply, 'alchemy-component') } catch (e) { throw new Error('Claude’s draft couldn’t be read. Try again.') }
  if (!obj) throw new Error('Claude didn’t send a design. Try again.')
  const { spec } = normalise(obj)
  const clean = sanitiseDraft(spec, { tokens: new Set(tokens.map((t) => t.id)), icons: icons.map((i) => i.name), components: components.map((c) => c.name) })
  return { spec: { ...clean, name, description: description.trim() || clean.description, relations: relations.trim() || clean.relations } }
}
