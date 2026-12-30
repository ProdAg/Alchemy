// Edits made in the app to a file a build writes itself (Change 31b). A build would overwrite them, so the file isn't built again; instead the
// preview is given the changed variables as a stylesheet of its own, so a component shows an edit as soon as it is saved. What a file held when
// it was last built is kept with the build record; whatever differs now is the edit.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, posix } from 'node:path'
import { scan } from './css.mjs'

/** [[selector, name, value]] for each plain rule's variables (rules inside @media and the like are left out). */
export function varsOf(text) {
  const { blocks, decls } = scan(text)
  return decls.filter((d) => blocks[d.block].path.length === 1 && !blocks[d.block].path[0].startsWith('@')).map((d) => [blocks[d.block].path[0], d.name, d.value])
}
export const snapshotOf = (dir, file) => { try { return varsOf(readFileSync(join(dir, file), 'utf8')) } catch { return [] } }

const OK_SELECTOR = /^[\w\s.#:[\]="'>,*+~()^$|-]{1,200}$/
const OK_VALUE = /^[^;{}<>\\]{1,300}$/
const BAD_VALUE = /url\(|@import|expression\(|\/\*/i

const norm = (sel) => sel.replace(/["'\s]/g, '') // a minified build output drops the quotes and spaces of the source's selector
const clean = (sel, name, value) => OK_SELECTOR.test(sel) && /^[\w-]+$/.test(name) && OK_VALUE.test(value) && !BAD_VALUE.test(value)

/** What differs now from what each generated file held when it was built: [{ file, pkg, sel, name, value }]. `generated`: [{ file, pkg, vars }]. */
export function editsOf(dir, generated) {
  const out = []
  for (const g of generated) {
    // A record made before snapshots existed: what the last commit held is the nearest thing to what was built.
    let was = g.vars
    if (!was) { try { was = varsOf(execFileSync('git', ['-C', dir, 'show', `HEAD:${g.file}`], { maxBuffer: 5e7, stdio: ['ignore', 'pipe', 'ignore'] }).toString()) } catch { was = null } }
    if (!was) continue
    const before = new Map(was.map(([s, n, v]) => [`${s}\n${n}`, v]))
    for (const [sel, name, value] of snapshotOf(dir, g.file)) if (before.get(`${sel}\n${name}`) !== value && clean(sel, name, value)) out.push({ file: g.file, pkg: g.pkg ?? '', sel, name, value })
  }
  return out
}

/** The stylesheet that carries every edit to the preview: the same selectors, later in the page, and more specific, so they win. */
export function overridesCss(dir, generated) {
  const rules = new Map()
  for (const e of editsOf(dir, generated)) rules.set(e.sel, `${rules.get(e.sel) ?? ''}--${e.name}:${e.value};`)
  // The page's own styles are added after ours (Vite puts them at the end of the head as modules load), so ours must also be the more specific: an id that matches everything adds one level.
  const stronger = (sel) => sel.split(',').map((p) => `${p.trim()}:not(#alchemy-edits-x)`).join(', ')
  return [...rules].map(([sel, body]) => `${stronger(sel)}{${body}}`).join('\n')
}

// ---- Edits that last: kept in the working copy (never committed) and put back after every build, in the generated file and in the built CSS.
const KEPT = '.alchemy/kept-edits.json'
const keptOf = (dir) => { try { return JSON.parse(readFileSync(join(dir, KEPT), 'utf8')) } catch { return [] } }

/** Remember the current edits (replacing the earlier list: an edit changed back to the built value is no longer one). Called while the preview is polled and before a build. */
export function keepEdits(dir, generated) {
  try {
    const edits = editsOf(dir, generated)
    mkdirSync(join(dir, '.alchemy'), { recursive: true })
    if (edits.length || existsSync(join(dir, KEPT))) writeFileSync(join(dir, KEPT), JSON.stringify(edits))
    return writeSourceOverrides(dir, edits, generated)
  } catch { return [] }
}
/** The edits remembered by the last `keepEdits`. */
export const keptEdits = (dir) => keptOf(dir).filter((e) => e && clean(e.sel, e.name, e.value))
/** The preview stylesheet for a list of edits. */
export function cssOfEdits(edits) {
  const rules = new Map()
  for (const e of edits) rules.set(e.sel, `${rules.get(e.sel) ?? ''}--${e.name}:${e.value};`)
  const stronger = (sel) => sel.split(',').map((p) => `${p.trim()}:not(#alchemy-edits-x)`).join(', ')
  return [...rules].map(([sel, body]) => `${stronger(sel)}{${body}}`).join('\n')
}

function patchText(text, edits) {
  const { blocks, decls } = scan(text)
  const want = new Map(edits.map((e) => [`${norm(e.sel)}\n${e.name}`, e.value]))
  let out = text, changed = false
  for (const d of decls.filter((x) => blocks[x.block].path.length === 1).sort((a, b) => b.start - a.start)) {
    const v = want.get(`${norm(blocks[d.block].path[0])}\n${d.name}`)
    if (v !== undefined && v !== d.value) { out = out.slice(0, d.start) + v + out.slice(d.end); changed = true }
  }
  return changed ? out : null
}
const cssIn = (folder, depth = 0, found = []) => {
  try { for (const n of readdirSync(folder)) { const f = join(folder, n), st = statSync(f); if (st.isDirectory() && depth < 4 && n !== 'node_modules') cssIn(f, depth + 1, found); else if (st.isFile() && n.endsWith('.css') && st.size < 5e6 && found.length < 60) found.push(f) } } catch {}
  return found
}

/** After a build: put the kept edits back into each generated file and into the package's built CSS. Returns the number of files changed. */
export function reapplyKept(dir) {
  let n = 0
  const all = keptOf(dir).filter((e) => e && clean(e.sel, e.name, e.value))
  const byFile = new Map()
  for (const e of all) byFile.set(e.file, [...(byFile.get(e.file) ?? []), e])
  const targets = new Map() // file on disk -> edits
  for (const [file, edits] of byFile) {
    targets.set(join(dir, file), edits)
    const pkg = edits[0].pkg
    for (const f of cssIn(join(dir, pkg, 'dist'))) targets.set(f, [...(targets.get(f) ?? []), ...edits])
  }
  for (const [f, edits] of targets) {
    try { const text = readFileSync(f, 'utf8'), next = patchText(text, edits); if (next !== null) { writeFileSync(f, next); n++ } } catch {}
  }
  return n
}

// ---- Edits in the package's own source: a hand-owned file next to the stylesheet that imports the generated one, imported last, so every build
// anywhere (a terminal, CI, npm publish) includes the values. The generator never writes it.
const FILE = 'alchemy-overrides.css'
export const OVERRIDES_FILE = FILE
const HEAD = '/* Values edited in Alchemy for tokens a build writes itself. They come last, so they win. Safe to edit or delete. */\n'

const trackedIn = (dir, pkg) => { try { return execFileSync('git', ['-C', dir, 'ls-files', '-z', '--', pkg ? `${pkg}/*` : '*'], { maxBuffer: 5e7 }).toString().split('\0').filter(Boolean) } catch { return [] } }

/** The hand-written stylesheet of this package that imports the generated file (so the overrides can be added after it), or null. */
export function importerOf(dir, file, pkg, generatedFiles = []) {
  const skip = new Set(generatedFiles)
  for (const f of trackedIn(dir, pkg).filter((x) => /\.(css|scss)$/.test(x) && !skip.has(x) && !/(^|\/)(dist|node_modules)\//.test(x) && basename(x) !== FILE)) {
    let text = ''; try { text = readFileSync(join(dir, f), 'utf8') } catch { continue }
    for (const m of text.matchAll(/@(?:import|use|forward)\s+(?:url\()?['"]([^'"]+)['"]/g)) {
      if (m[1].startsWith('.') && posix.normalize(posix.join(posix.dirname(f), m[1])) === file) return f
    }
  }
  return null
}

/** Write the edits into each package's overrides file and make sure the stylesheet that imports the generated file imports it last. Returns the files written. */
export function writeSourceOverrides(dir, edits, generated) {
  const wrote = []
  const byImporter = new Map()
  for (const g of generated) {
    const importer = importerOf(dir, g.file, g.pkg ?? '', generated.map((x) => x.file))
    if (!importer) continue
    const mine = edits.filter((e) => e.file === g.file)
    byImporter.set(importer, [...(byImporter.get(importer) ?? []), ...mine])
  }
  // One overrides file per folder, however many stylesheets there import generated files; each stylesheet with edits imports it, last.
  const files = new Map() // target -> { rules, importers }
  for (const [importer, list] of byImporter) {
    const target = join(dirname(importer), FILE), f = files.get(target) ?? { rules: new Map(), importers: [] }
    for (const e of list) f.rules.set(e.sel, `${f.rules.get(e.sel) ?? ''}  --${e.name}: ${e.value};\n`)
    if (list.length) f.importers.push(importer)
    files.set(target, f)
  }
  for (const [target, { rules, importers }] of files) {
    const abs = join(dir, target), body = HEAD + [...rules].map(([sel, decls]) => `${sel} {\n${decls}}\n`).join('')
    const had = existsSync(abs) ? readFileSync(abs, 'utf8') : null
    if (had === null && !rules.size) continue // nothing to keep and nothing written yet
    if (had !== body) { writeFileSync(abs, body); wrote.push(target); if (had === null) { try { execFileSync('git', ['-C', dir, 'add', '-N', '--', target], { stdio: 'ignore' }) } catch {} } }
    for (const importer of importers) {
      const text = readFileSync(join(dir, importer), 'utf8')
      if (!text.includes(`./${FILE}`)) { writeFileSync(join(dir, importer), `${text.replace(/\s*$/, '\n')}@import "./${FILE}";\n`); wrote.push(importer) }
    }
  }
  return wrote
}

/** The lines of a generator's settings file that pick a base value: [{ key, line, text }] (`accent: COLOR.blue,`). One change there moves a whole family of generated values. */
export function basesOf(dir, file) {
  let text = ''; try { text = readFileSync(join(dir, file), 'utf8') } catch { return [] }
  const out = []
  text.split('\n').slice(0, 400).forEach((l, i) => {
    const m = /^\s*['"]?([A-Za-z][\w-]*)['"]?\s*:\s*([A-Za-z_.'"#\d]+[\w.'"#()\s,-]*?)\s*,?\s*$/.exec(l)
    if (m && !/[{[]\s*$/.test(l)) out.push({ key: m[1], line: i + 1, text: l.trim().slice(0, 120) })
  })
  return out
}
