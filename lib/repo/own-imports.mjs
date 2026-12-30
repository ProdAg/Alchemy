// A system's own packages (Change 29): find the file behind an import such as `import { Icon } from "@vibe/core"`, and rewrite
// the import to a relative path, so nothing refers to a package by name. Works on text only: no TypeScript, no installs, nothing run.
// `ctx` = { packages: [{ name, dir }], files: Set<repo path>, read(path) -> text | null }.
import { posix as path } from 'node:path'

const CODE = /\.(tsx?|jsx?|mjs|cjs)$/
const SCSS = /\.(scss|sass)$/
const EXTS = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.scss', '.css']
const INDEXES = ['index.ts', 'index.tsx', 'index.js', 'index.jsx', 'index.scss', '_index.scss']
export const isSource = (f) => (CODE.test(f) && !/\.d\.ts$/.test(f)) || SCSS.test(f)

/** The first existing file for a path without (or with) its extension: file, folder index, Sass partial. */
function find(ctx, base) {
  const dir = path.dirname(base), name = path.basename(base)
  const cands = [...EXTS.map((e) => base + e), ...INDEXES.map((i) => `${base}/${i}`), `${dir}/_${name}.scss`, `${dir}/_${name}`]
  return cands.map((c) => path.normalize(c)).find((c) => ctx.files.has(c)) ?? null
}

export const ownPackageOf = (ctx, spec) => ctx.packages.filter((p) => spec === p.name || spec.startsWith(`${p.name}/`)).sort((a, b) => b.name.length - a.name.length)[0] ?? null

/** The file a package import points at. `dist/...` is build output of `src/...`, so it maps back to the source. */
/** The build file a package.json names (dist/react/index.js) mapped back to its source (src/react/index). */
const toSource = (f) => String(f).replace(/^\.\//, '').replace(/^dist\/src\//, 'src/').replace(/^dist\//, 'src/').replace(/\.(d\.ts|[cm]?js)$/, '')
const target = (v) => (typeof v === 'string' ? v : v && typeof v === 'object' ? target(v.import ?? v.default ?? v.types ?? v.require) : null)

export function entryOf(ctx, spec) {
  const p = ownPackageOf(ctx, spec.replace(/^~/, ''))
  if (!p) return null
  const sub = spec.replace(/^~/, '').slice(p.name.length + 1)
  const first = (list) => list.filter(Boolean).map((c) => find(ctx, path.join(p.dir, c))).find(Boolean) ?? null
  // Build output has no source of the same name: a bundle `dist/tokens.esm.js` is made from `src/entries/tokens`, its types from `src/lib/...`.
  const bundle = (f) => { const b = toSource(f).replace(/\.(esm|cjs|umd|min)$/, '').replace(/^src\//, ''); return [`src/${b}`, `src/entries/${b}`, `src/lib/${b}`, `src/${b}/index`] }
  const wild = (key) => { const hit = Object.keys(p.exports ?? {}).find((k) => k.endsWith('/*') && key.startsWith(k.slice(2, -1))); return hit ? p.exports[hit] : null }
  if (!sub) return first(['src/index', 'index', p.exports?.['.'] && toSource(target(p.exports['.'])), p.exports?.['.']?.types && toSource(p.exports['.'].types), p.main && toSource(p.main), ...[p.exports?.['.'] && target(p.exports['.']), p.module, p.main].filter(Boolean).flatMap(bundle)])
  const mapped = sub.replace(/^dist\/src\//, 'src/').replace(/^dist\//, 'src/')
  const direct = first([mapped, `src/${mapped}`, sub, p.exports?.[`./${sub}`] && toSource(target(p.exports[`./${sub}`]))])
  if (direct || !/\.(css|scss)$/.test(sub)) return direct
  // A built stylesheet (`css/tokens.css`) comes from a style file in src/: one with the same name, else the package's single index stylesheet.
  const name = path.basename(sub), under = [...ctx.files].filter((f) => f.startsWith(`${p.dir === '.' ? '' : `${p.dir}/`}src/`) && !/\/(node_modules|dist)\//.test(f))
  const same = under.filter((f) => path.basename(f) === name), idx = under.filter((f) => /(^|\/)_?index\.(css|scss)$/.test(f))
  return same.length === 1 ? same[0] : idx.length === 1 ? idx[0] : null
}

// ---- Which file defines an exported name ----
const defines = (text, name) => new RegExp(`export\\s+(?:declare\\s+)?(?:default\\s+)?(?:const|let|var|function\\*?|class|abstract\\s+class|interface|type|enum)\\s+${name}\\b`).test(text)
  || new RegExp(`export\\s*(?:type\\s*)?\\{[^}]*\\b${name}\\b[^}]*\\}\\s*(?!from)(?:;|\\n|$)`).test(text.replace(/export\s*(?:type\s*)?\{[^}]*\}\s*from\s*['"][^'"]+['"]/g, ''))
const EXPORT_FROM = /export\s+(type\s+)?(\*(?:\s+as\s+(\w+))?|\{([^}]*)\})\s*from\s*(['"])([^'"]+)\5/g

/** { file, name } where `name` (or 'default') is defined, following re-exports through barrels. */
export function locate(ctx, file, name, seen = new Set()) {
  const key = `${file}#${name}`
  if (seen.has(key)) return null
  seen.add(key)
  const text = ctx.read(file)
  if (text == null) return null
  const follow = (spec, as) => {
    const target = spec.startsWith('.') ? find(ctx, path.join(path.dirname(file), spec)) : entryOf(ctx, spec)
    return target ? locate(ctx, target, as, seen) : null
  }
  const stars = []
  for (const m of text.matchAll(EXPORT_FROM)) {
    const [, , what, nsName, list, , spec] = m
    if (what.startsWith('*')) { if (nsName) { if (nsName === name) return { file: spec.startsWith('.') ? find(ctx, path.join(path.dirname(file), spec)) : entryOf(ctx, spec), name: '*' } } else stars.push(spec); continue }
    for (const part of list.split(',').map((s) => s.trim().replace(/^type\s+/, '')).filter(Boolean)) {
      const [orig, as] = part.split(/\s+as\s+/).map((s) => s.trim())
      if ((as ?? orig) === name) { const r = follow(spec, orig); if (r) return r }
    }
  }
  if (name === 'default' ? /export\s+default\b/.test(text) : defines(text, name)) return { file, name }
  for (const spec of stars) { const r = follow(spec, name); if (r) return r }
  return null
}

// ---- Parsing and rewriting import statements ----
const IMPORT = /(^|[\n;])([ \t]*)(import|export)(\s+type)?(?:(\s+[^;'"]*?)\s*from)?\s*(['"])([^'"\n]+)\6[ \t]*(;?)/g

function clauseOf(raw) {
  const c = (raw ?? '').trim()
  const out = { def: null, ns: null, named: [] }
  if (!c) return out
  const brace = /\{([^}]*)\}/.exec(c)
  const head = c.replace(/\{[^}]*\}/, '').replace(/,\s*$/, '').trim().replace(/,$/, '').trim()
  if (head) { const ns = /^\*\s+as\s+(\w+)$/.exec(head); if (ns) out.ns = ns[1]; else out.def = head.replace(/,$/, '').trim() }
  if (brace) for (const part of brace[1].split(',').map((s) => s.trim()).filter(Boolean)) {
    const isType = /^type\s+/.test(part), p = part.replace(/^type\s+/, '')
    const [imported, local] = p.split(/\s+as\s+/).map((s) => s.trim())
    out.named.push({ imported, local: local ?? imported, isType })
  }
  return out
}

/** The path to write in an import of `target` from `from`: relative, no extension for code, no extension or index for Sass. */
export function relative(from, target, scss) {
  let rel = path.relative(path.dirname(from), target)
  if (scss) rel = rel.replace(/\.scss$/, '').replace(/\/_?index$/, '').replace(/(^|\/)_([^/]+)$/, '$1$2')
  else rel = rel.replace(/\.(tsx?|jsx?|mjs)$/, '').replace(/\/index$/, '')
  return rel.startsWith('.') ? rel : `./${rel}`
}

/**
 * Rewrite every import of an own package in `text` (a file at repo path `file`) to relative paths. Returns { text, targets, unresolved }.
 * `targets` are the files the rewritten imports now point at. A statement that cannot be fully resolved is left as it was and listed.
 */
export function rewriteImports(ctx, file, text) {
  const scss = SCSS.test(file)
  const targets = new Set(), unresolved = []
  const keep = (spec, why) => unresolved.push({ file, spec, reason: why })
  let out = text
  if (scss) {
    out = text.replace(/@(import|use|forward)\s+(['"])([^'"]+)\2/g, (whole, kw, q, spec) => {
      const clean = spec.replace(/^~/, '')
      if (!ownPackageOf(ctx, clean)) return whole
      const target = entryOf(ctx, spec)
      if (!target) { keep(spec, 'not found in the system’s own packages'); return whole }
      targets.add(target)
      return `@${kw} ${q}${relative(file, target, true)}${q}`
    })
    return { text: out, targets: [...targets], unresolved }
  }
  out = text.replace(IMPORT, (whole, lead, indent, kw, typeKw, clause, q, spec, semi) => {
    if (!ownPackageOf(ctx, spec)) return whole
    const entry = entryOf(ctx, spec)
    if (!entry) { keep(spec, 'not found in the system’s own packages'); return whole }
    const isExport = kw === 'export', tkw = typeKw ? ' type' : ''
    const c = clause?.trim() ?? ''
    // `export * from`, `import "x"`, `import * as ns from`: point at the entry file.
    if (!c || /^\*/.test(c)) { targets.add(entry); return `${lead}${indent}${kw}${tkw}${clause ? ` ${c}` : ''}${clause ? ' from ' : ' '}${q}${relative(file, entry)}${q}${semi}` }
    const parts = isExport ? clauseOfExport(c) : clauseOf(c)
    const groups = new Map()
    const add = (target, spec2) => { groups.set(target, [...(groups.get(target) ?? []), spec2]) }
    const wantDefault = parts.def ? [{ imported: 'default', local: parts.def, isType: false }] : []
    for (const n of [...wantDefault, ...parts.named]) {
      const hit = locate(ctx, entry, n.imported)
      if (!hit || hit.name === '*') { keep(spec, `could not find where “${n.imported}” is defined`); return whole }
      add(hit.file, { ...n, defined: hit.name })
    }
    const lines = []
    for (const [target, list] of groups) {
      targets.add(target)
      const from = `${q}${relative(file, target)}${q}`
      const dflt = list.find((n) => n.defined === 'default')
      const named = list.filter((n) => n !== dflt).map((n) => `${n.isType ? 'type ' : ''}${n.defined === n.local ? n.local : `${n.defined} as ${n.local}`}`)
      if (isExport) { lines.push(`export${tkw} { ${[...(dflt ? [`default as ${dflt.local}`] : []), ...named].join(', ')} } from ${from}${semi}`); continue }
      // A default import that was written as a type (`import { type X }`) stays a type import.
      if (dflt?.isType && !typeKw) { lines.push(`import type ${dflt.local} from ${from}${semi}`); if (named.length) lines.push(`import ${tkw ? 'type ' : ''}{ ${named.join(', ')} } from ${from}${semi}`); continue }
      lines.push(`import${tkw} ${[dflt ? dflt.local : null, named.length ? `{ ${named.join(', ')} }` : null].filter(Boolean).join(', ')} from ${from}${semi}`)
    }
    return `${lead}${indent}${lines.join(`\n${indent}`)}`
  })
  return { text: out, targets: [...targets], unresolved }
}
// `export { a as b }` clauses: imported is the left name, local the exported one.
function clauseOfExport(c) { const r = clauseOf(c); return { ...r, named: r.named.map((n) => ({ imported: n.imported, local: n.local, isType: n.isType })) } }

/** Relative imports (and Sass imports) of a file: the files they reach. */
export function relativeTargets(ctx, file, text) {
  const out = new Set()
  if (SCSS.test(file)) { for (const m of text.matchAll(/@(?:import|use|forward)\s+['"]([^'"]+)['"]/g)) if (m[1].startsWith('.')) { const t = find(ctx, path.join(path.dirname(file), m[1])); if (t) out.add(t) } }
  else for (const m of text.matchAll(/(?:from\s*|import\s*\(?\s*|import\s+)['"](\.{1,2}\/[^'"\n]*|\.{1,2})['"]/g)) { const t = find(ctx, path.join(path.dirname(file), m[1])); if (t) out.add(t) }
  return [...out]
}

/** Relative imports of source files (not images or data) that point at no file in the repository. */
export function missingRelative(ctx, file, text) {
  const out = new Set()
  for (const m of text.matchAll(/(?:from\s*|import\s*\(?\s*|import\s+)['"](\.{1,2}\/[^'"\n?]*)['"]/g)) {
    const spec = m[1]; if (/\.[a-z0-9]+$/i.test(spec) && !/\.(m?[jt]sx?|s?css)$/i.test(spec)) continue
    if (!find(ctx, path.join(path.dirname(file), spec))) out.add(spec)
  }
  return [...out]
}

/**
 * Start from `roots` and follow every import: relative ones and own-package ones (rewritten as relative). Returns
 * { files: Map(path -> rewritten text), unresolved }. Stops at `stop(path)` (a file another registry item already carries).
 */
export function closure(ctx, roots, { stop = () => false, max = 600 } = {}) {
  const files = new Map(), unresolved = [], deps = new Set(), queue = [...roots]
  while (queue.length) {
    const f = queue.shift()
    if (files.has(f)) continue
    const text = ctx.read(f)
    if (text == null) { unresolved.push({ file: f, spec: f, reason: 'file not readable' }); continue }
    if (files.size >= max) { unresolved.push({ file: f, spec: f, reason: `more than ${max} files; stopped` }); break }
    let r = { text, targets: [], unresolved: [] }
    if (isSource(f)) r = rewriteImports(ctx, f, text)
    files.set(f, r.text)
    unresolved.push(...r.unresolved)
    if (isSource(f)) for (const spec of missingRelative(ctx, f, r.text)) unresolved.push({ file: f, spec, target: path.normalize(path.join(path.dirname(f), spec)), reason: 'file not in the commit' })
    for (const t of [...r.targets, ...(isSource(f) ? relativeTargets(ctx, f, r.text) : [])]) { if (stop(t) && !roots.includes(t)) deps.add(t); else if (!files.has(t)) queue.push(t) }
  }
  return { files, unresolved, stopped: [...deps] }
}

/** Whether a relative import written in `from` reaches a file in `have` (a Set of tracked paths): as written, with an extension, as a folder's index, or as a Sass partial. */
export function reaches(have, from, spec) {
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec))
  const name = base.split('/').pop() ?? '', dir = base.slice(0, base.length - name.length)
  const exts = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.scss', '.sass', '.css', '.less', '.svg', '.d.ts']
  // TypeScript writes a .ts/.tsx file's import as .js/.jsx.
  const swapped = base.replace(/\.js$/, '.ts').replace(/\.jsx$/, '.tsx')
  return [base, swapped, base.replace(/\.js$/, '.tsx'), ...exts.map((e) => base + e), ...exts.map((e) => `${base}/index${e}`), ...['.scss', '.sass'].map((e) => `${base}/_index${e}`), ...['.scss', '.sass', '.css'].map((e) => `${dir}_${name}${e}`), `${dir}_${name}`].some((n) => have.has(n))
}
