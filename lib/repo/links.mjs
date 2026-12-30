// Broken links in a working copy: find out why, then fix what can be fixed (Change 31).
// 1. `diagnose` (plain code) looks in the repository for each missing variable and names the cause.
// 2. `solve` asks Claude (read-only, same limits as the component list) about the causes code can't settle, checks every
//    answer against the files, and applies only what the files themselves support, as ordinary edits the user can undo.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join, posix as path } from 'node:path'
import { readText, NOT_TOKENS, typeOf } from './read.mjs'
import { namesIn } from '../view.mjs'
import { clean } from '../import/secrets.mjs'
import { ask, jsonBlock } from '../import/ai.mjs'
import { reaches } from './own-imports.mjs'
import { refusedPath } from '../code-proposals.mjs'

const TEXT = /\.(css|scss|sass|less|js|mjs|cjs|ts|tsx|jsx|json|html|mdx?)$/i
const STYLE = /\.(css|scss|sass|less)$/i
const SKIP = /(^|\/)(node_modules|dist|build|\.next|coverage)\/|\.min\.|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/
const MAX_NAMES = 30

/** The variables that broken tokens ask for and no token has: Map name -> [{ id, theme }]. */
export function missingLinks(system) {
  const have = new Set(system.tokens.map((t) => t.id)), out = new Map()
  for (const t of system.tokens) {
    for (const [theme, v] of [['', t], ...Object.entries(t.themes ?? {})]) {
      if (v.status !== 'broken' && v.status !== 'circular') continue
      for (const name of namesIn(v.written ?? v.input ?? '')) if (!have.has(name)) (out.get(name) ?? out.set(name, []).get(name)).push({ id: t.id, theme })
    }
  }
  return out
}

const distance = (a, b) => {
  if (Math.abs(a.length - b.length) > 2) return 9
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) { let prev = row[0]; row[0] = i; for (let j = 1; j <= b.length; j++) { const t = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t } }
  return row[b.length]
}
const words = (s) => s.split('-').sort().join('-')

/**
 * Why each name is missing. Causes the app knows: `left-out-file` (declared in a file it leaves out on purpose), `other-block` (declared in a
 * block that is not a default, theme, layer or size), `in-code` (written by a script or in code, not in a style file), `made-by-script`
 * (a build script of the repository probably writes it), `near-name` (a token with almost the same name), `nowhere`.
 */
export function diagnose({ dir, missing, ids, files = execFileSync('git', ['-C', dir, 'ls-files', '-z'], { maxBuffer: 5e7 }).toString().split('\0').filter(Boolean) }) {
  const names = [...missing.keys()].slice(0, MAX_NAMES)
  if (!names.length) return []
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`--(${names.map(esc).join('|')})(?![\\w-])(\\s*:)?`, 'g')
  const hits = new Map(names.map((n) => [n, []]))
  const scripts = []
  for (const f of files.filter((x) => TEXT.test(x) && !SKIP.test(x)).slice(0, 4000)) {
    const text = readText(dir, f)
    if (text === null || text.length > 5e5) continue
    if (/(^|\/)(scripts?|tools?|build|gen)\/|\.config\.|generate|build/i.test(f) && !STYLE.test(f)) scripts.push({ f, text })
    if (!text.includes('--')) continue
    const lines = text.split('\n')
    for (let i = 0; i < lines.length; i++) {
      re.lastIndex = 0
      for (let m; (m = re.exec(lines[i]));) { const list = hits.get(m[1]); if (list.length < 6) list.push({ file: f, line: i + 1, text: lines[i].trim().slice(0, 160), declares: !!m[2] }) }
    }
  }
  return names.map((name) => {
    const found = hits.get(name), declared = found.filter((h) => h.declares)
    const base = { name, users: missing.get(name), hits: found }
    if (declared.length) {
      const style = declared.filter((h) => STYLE.test(h.file))
      if (style.length && style.every((h) => NOT_TOKENS.test(h.file))) return { ...base, cause: 'left-out-file', file: style[0].file }
      if (style.length) return { ...base, cause: 'other-block', file: style[0].file, line: style[0].line }
      return { ...base, cause: 'in-code', file: declared[0].file, line: declared[0].line }
    }
    const prefix = name.split('-')[0]
    const script = scripts.find((s) => s.text.includes(`--${prefix}`) || s.text.includes(`'${prefix}-`) || s.text.includes(`"${prefix}-`) || s.text.includes(`\`--${prefix}`))
    if (script) return { ...base, cause: 'made-by-script', file: script.f }
    const near = [...ids].filter((id) => !id.startsWith('sets.') && (distance(id, name) <= 2 || words(id) === words(name))).slice(0, 3)
    if (near.length) return { ...base, cause: 'near-name', near }
    return { ...base, cause: 'nowhere' }
  })
}

const sentence = (d) => ({
  'left-out-file': `declared in ${d.file}, a file the app leaves out on purpose (documentation, example or test copy)`,
  'other-block': `declared in ${d.file}:${d.line}, in a block that is not a default, theme, layer or screen size, so the app doesn’t read it`,
  'in-code': `written in code (${d.file}:${d.line}), not in a style file`,
  'made-by-script': `not in any style file; a script of the repository (${d.file}) probably writes it when the system is built`,
  'near-name': `not defined anywhere; ${(d.near ?? []).map((n) => `--${n}`).join(', ')} has almost the same name`,
  nowhere: 'not defined anywhere in the repository',
}[d.cause])
export const causeText = (d) => sentence(d)

/** Problem notes for the Problems view: one per name still missing, saying why. */
export const problemsFrom = (diagnoses, stillMissing, isMissing = () => true) => diagnoses.filter((d) => stillMissing.has(d.name) && isMissing(d.name)).map((d) => ({ text: `--${d.name} is used by ${d.users.length} token${d.users.length === 1 ? '' : 's'} but no token has it: ${sentence(d)}.`, tokens: [...new Set(d.users.map((u) => u.id))] }))

// ---- Imports that point at nothing --------------------------------------------------------------------------------------------------

const REL = /(?:\bfrom|\bimport|\brequire\(|@import|@use|@forward)\s*\(?\s*['"](\.{1,2}\/[^'"\n]+)['"]/g
const NOT_FILE = /\.(css|scss|sass|less|svg|png|jpe?g|gif|woff2?|json)\?/ // a query string, not a file

/** The files with the same name (no extension) as a missing import: where it was probably meant to point. */
export const candidatesFor = (files, spec, from = '') => {
  const klass = (f) => (STYLE.test(f) ? 'style' : /\.(tsx?|jsx?|mjs|cjs)$/.test(f) ? 'script' : 'other')
  const wantClass = /\.(s?css|sass|less)$/.test(spec) ? 'style' : /\.(tsx?|jsx?|mjs|cjs)$/.test(spec) ? 'script' : null // no extension: either, but never the file itself
  const want = (spec.split('/').pop() ?? '').replace(/^_/, '').replace(/\.(tsx?|jsx?|mjs|s?css|sass|less)$/, '')
  return want ? files.filter((f) => f !== from && (!wantClass || klass(f) === wantClass) && (f.split('/').pop() ?? '').replace(/^_/, '').replace(/\.(d\.ts|tsx?|jsx?|mjs|s?css|sass|less)$/, '') === want && !SKIP.test(f)).slice(0, 5) : []
}

/** Relative imports in the system's own component and style files that reach no file. */
export function brokenImports({ dir, files, allowed, max = 40 }) {
  const have = new Set(files), out = []
  for (const f of [...allowed].filter((x) => TEXT.test(x) && have.has(x) && !SKIP.test(x))) {
    const text = readText(dir, f)
    if (text === null || text.length > 5e5) continue
    const lines = text.split('\n')
    for (let i = 0; i < lines.length && out.length < max; i++) {
      // Comments and template strings only mention paths; they import nothing.
      if (/^\s*(\/\/|\*|\/\*)/.test(lines[i]) || /`[^`]*(from|import|@import)\s/.test(lines[i])) continue
      for (const m of lines[i].matchAll(REL)) {
        if (NOT_FILE.test(m[1]) || m[1].includes('?') || reaches(have, f, m[1])) continue
        out.push({ file: f, line: i + 1, spec: m[1], text: lines[i].trim().slice(0, 200), candidates: candidatesFor(files, m[1], f) })
      }
    }
  }
  return out
}

/** The specifier that makes an import written in `file` reach `target` (a tracked path); the extension and a Sass partial's underscore are dropped when the old one had none. */
export function retarget(file, spec, target) {
  let t = target
  if (!/\.(tsx?|jsx?|mjs|s?css|sass|less|json|svg)$/.test(spec)) t = t.replace(/\.d\.ts$|\.(tsx?|jsx?|mjs|scss|sass|css|less)$/, '').replace(/(^|\/)_([^/]+)$/, '$1$2')
  const rel = path.relative(path.dirname(file), t)
  return rel.startsWith('.') ? rel : `./${rel}`
}

// ---- Claude's part --------------------------------------------------------------------------------------------------------------

export const repairPrompt = ({ links, imports }, ids) => `Some things in this repository are broken after it was imported. The app already looked into each one; below is what it found. Decide, for each, how to make it work, using only what is written in the repository.

TOKEN LINKS: design tokens link to CSS variables that no token has.
${JSON.stringify(links.map((d) => ({ name: d.name, usedBy: d.users.slice(0, 5).map((u) => u.id), cause: sentence(d), found: d.hits.slice(0, 4), similarTokens: d.near ?? [] })), null, 1)}
Existing token names (a few): ${[...ids].slice(0, 300).join(', ')}

IMPORTS: lines in component or style files that point at a file that does not exist.
${JSON.stringify(imports, null, 1)}

Rules. Use only your reading tools on the files in ./files/. Never invent anything: a "define" needs the value to be written in the repository, and you must quote the exact line. A "repoint" is only for a token that is clearly the same thing under another name. For an import, give the one line to change as "find" (copied exactly from the file, appears once) and the line "replace" with the path of a file that exists. A variable that is written only inside a theme, layer or screen-size block is not missing: the app does not read that block yet, so answer "none" and say so. If nothing is certain, answer "none" and say why in a few words.
Reply with one block and nothing after it:
\`\`\`alchemy-repairs
[{"kind": "link", "name": "<variable name without --, as given>", "why": "<the real cause, one short sentence>", "fix": {"kind": "define", "value": "<css value>"} or {"kind": "repoint", "to": "<existing token name>"} or {"kind": "none"}, "evidence": {"file": "<path from found>", "text": "<the exact line>"}},
 {"kind": "import", "file": "<path>", "spec": "<the missing path as given>", "why": "<one short sentence>", "fix": {"kind": "edit", "find": "<exact text>", "replace": "<new text>"} or {"kind": "none"}}]
\`\`\``

const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const SAFE_VALUE = /^[^;{}<>\n]{1,200}$/
const norm = (s) => String(s).replace(/\s+/g, ' ').trim()

/** Keep only answers the files support. Returns { ok: [...], dropped: [{ name, why }] }. */
export function checkRepairs(reply, { links, imports, ids, dir, files, read = (f) => readText(dir, f) }) {
  const byName = new Map(links.map((d) => [d.name, d])), ok = [], dropped = []
  const have = new Set(files ?? [])
  for (const r of Array.isArray(reply) ? reply : []) {
    const why = norm(r?.why ?? '').slice(0, 200), kind = r?.fix?.kind
    if (r?.kind === 'import') {
      const found = imports.find((i) => i.file === r.file && i.spec === r.spec)
      if (!found) continue
      if (kind !== 'edit') { dropped.push({ name: r.spec, why: why || 'no certain fix' }); continue }
      const text = read(found.file) ?? ''
      const find = String(r.fix.find ?? ''), replace = String(r.fix.replace ?? '')
      const specs = [...replace.matchAll(REL)].map((m) => m[1])
      if (!find || find.includes('\n') || replace.includes('\n') || text.split(find).length !== 2 || !find.includes(found.spec)) { dropped.push({ name: r.spec, why: 'the line it quotes is not exactly once in the file' }); continue }
      // Only the path may change: the rest of the line must stay as it was.
      if (specs.length !== 1 || replace !== find.replace(found.spec, () => specs[0]) || !reaches(have, found.file, specs[0])) { dropped.push({ name: r.spec, why: 'it changes more than the path, or the new path does not reach a file' }); continue }
      ok.push({ kind: 'import', name: found.spec, file: found.file, find, replace, why })
      continue
    }
    const d = byName.get(String(r?.name ?? '').replace(/^--/, ''))
    if (!d) continue
    if (kind !== 'define' && kind !== 'repoint') { dropped.push({ name: d.name, why: why || 'no certain fix' }); continue }
    const text = typeof r.evidence?.file === 'string' && have.has(r.evidence.file) && !refusedPath(r.evidence.file) ? read(r.evidence.file) : null
    if (text === null || !r.evidence?.text || !norm(text).includes(norm(r.evidence.text))) { dropped.push({ name: d.name, why: 'its evidence is not in the repository' }); continue }
    const evidence = { file: r.evidence.file, text: norm(r.evidence.text).slice(0, 200) }
    if (kind === 'define') {
      const value = String(r.fix.value ?? '').trim()
      if (!SAFE_VALUE.test(value) || /url\(|\/\*|!important|@|expression\(/i.test(value) || !new RegExp(`--${esc(d.name)}\\s*:\\s*${esc(value)}\\s*(;|\\}|$)`).test(evidence.text)) { dropped.push({ name: d.name, why: 'its value is not written in the line it quotes' }); continue }
      ok.push({ kind: 'define', name: d.name, why, value, evidence })
    } else {
      const to = String(r.fix.to ?? '').replace(/^--/, '')
      if (!ids.has(to) || to === d.name) { dropped.push({ name: d.name, why: 'the token it points to does not exist' }); continue }
      ok.push({ kind: 'repoint', name: d.name, why, to, evidence })
    }
  }
  return { ok, dropped }
}

/** The text of a token's value with `--from` replaced by `--to` inside var(). */
export const repointed = (text, from, to) => String(text).replace(new RegExp(`var\\(\\s*--${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'g'), `var(--${to}`)

export const solvedText = (f) => (f.kind === 'define' ? `Defined --${f.name} as ${f.value}` : f.kind === 'repoint' ? `Linked --${f.name} to --${f.to}` : `Fixed the import ${f.name} in ${f.file.split('/').pop()}`)

/**
 * The whole step, for tokens whose links are broken and imports that reach nothing.
 * Code settles what it can (a missing import with exactly one file of that name); Claude gets the rest, and every answer is checked against the
 * files before it is applied through the app's own save (undoable, logged as automatic). `useAi: false` (a Keep import) only reports causes.
 * Never throws for a Claude failure: the causes are still returned.
 */
export async function repairBroken({ root, id, dir, system, allowed, model = 'sonnet', command, askClaude = ask, save, applyCode, rebuild, useAi = true }) {
  const files = execFileSync('git', ['-C', dir, 'ls-files', '-z'], { maxBuffer: 5e7 }).toString().split('\0').filter(Boolean)
  const links = diagnose({ dir, missing: missingLinks(system), ids: new Set(system.tokens.map((t) => t.id)), files })
  const imports = brokenImports({ dir, files, allowed })
  const out = { links, imports: imports.length, solved: [], left: [], at: new Date().toISOString() }
  if (!useAi) return out
  const tryApply = (f, run) => { try { run(); out.solved.push(f) } catch (e) { out.left.push({ name: f.name, why: String(e.message ?? e).split('\n')[0].slice(0, 160) }) } }
  // Code first: a missing import with exactly one file of that name is repointed.
  const rest = []
  for (const i of imports) {
    const target = i.candidates.length === 1 ? i.candidates[0] : null
    const spec = target ? retarget(i.file, i.spec, target) : null
    if (target && i.text.split(i.spec).length === 2 && reaches(new Set(files), i.file, spec)) tryApply({ kind: 'import', name: i.spec, file: i.file, why: 'only one file has that name' }, () => applyCode([{ file: i.file, find: i.text, replace: i.text.replace(i.spec, () => spec) }]))
    else rest.push(i)
  }
  const open = links.filter((d) => d.cause !== 'left-out-file')
  const todo = rest.slice(0, 20)
  if (!open.length && !todo.length) return out
  const scratch = join(root, 'raw/repos', id, 'repairs')
  try {
    rmSync(scratch, { recursive: true, force: true }); mkdirSync(join(scratch, 'files'), { recursive: true })
    for (const f of new Set([...open.flatMap((d) => d.hits.map((h) => h.file)), ...todo.flatMap((i) => [i.file, ...i.candidates])].slice(0, 16))) {
      const text = readText(dir, f); if (text === null) continue
      writeFileSync(join(scratch, 'files', f.replace(/[^A-Za-z0-9._-]+/g, '_')), clean(text.slice(0, 100e3), f).text)
    }
    const ids = new Set(system.tokens.map((t) => t.id))
    const turn = await askClaude({ cwd: scratch, command, model, text: repairPrompt({ links: open, imports: todo }, ids) })
    const reply = jsonBlock(turn.reply, 'alchemy-repairs')
    if (!reply) throw new Error('Claude gave no answer.')
    const { ok, dropped } = checkRepairs(reply, { links: open, imports: todo, ids, dir, files })
    out.left.push(...dropped)
    let current = system
    for (const f of ok) {
      tryApply(f, () => {
        if (f.kind === 'define') save({ tokenId: f.name, field: 'add', value: f.value, type: typeOf(f.name, f.value) })
        else if (f.kind === 'repoint') {
          const have = new Map(current.tokens.map((t) => [t.id, t]))
          const steps = open.find((x) => x.name === f.name).users.flatMap((u) => {
            const t = have.get(u.id), v = u.theme ? t?.themes?.[u.theme] : t
            const from = v?.input ?? '', to = repointed(from, f.name, f.to)
            return to !== from ? [{ tokenId: u.id, field: 'value', value: to, ...(u.theme ? { theme: u.theme } : {}) }] : []
          })
          let n = 0
          try { for (const st of steps) { save(st); n++ } } catch (e) { if (n) out.left.push({ name: f.name, why: `linked ${n} of ${steps.length} tokens, then: ${String(e.message ?? e).split('\n')[0].slice(0, 120)}` }); else throw e }
        } else applyCode([{ file: f.file, find: f.find, replace: f.replace }])
      })
      current = rebuild()
    }
  } catch (e) {
    out.error = String(e.message ?? e).split('\n')[0].slice(0, 200)
  } finally { try { rmSync(scratch, { recursive: true, force: true }) } catch {} }
  return out
}
