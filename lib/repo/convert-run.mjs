// Change 35 M4d: runs the converter over a working copy's code-first components, one at a time, and keeps a report. A component is only changed when the
// converter accepts it; the report says, for each one, converted or left code-first with the reason. Everything written is an ordinary uncommitted change.
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { ask } from '../import/ai.mjs'
import { cssLost, blocks, strip } from './css-compare.mjs'
import { convertComponent, resolvedProps } from './convert-component.mjs'
import { diffCaptures } from './story-capture.mjs'
import { isGenerated } from './generate-component.mjs'
import { verifyFiles, tscErrors } from './component-verify.mjs'
import { saveSpec, readSpec } from './component-draft.mjs'
import { nestedFor, styleExtFor } from './generate-save.mjs'
import { NAME_RE } from '../component-spec.mjs'

/** True when a package name is one of this repository's own (a workspace package), not a library from outside. */
const lsFiles = (dir) => execFileSync('git', ['-C', dir, 'ls-files', '-z'], { maxBuffer: 5e7 }).toString().split('\0').filter(Boolean)
export function ownPackage(dir, spec) {
  const name = /^(@[^/]+\/[^/]+|[^@/][^/]*)/.exec(spec)?.[1]
  if (!name) return false
  try { const p = realpathSync(join(dir, 'node_modules', name)); return p.startsWith(realpathSync(dir)) && !p.includes('/node_modules/') } catch { return false }
}
/** A test failure that is only a stale snapshot: the generated markup differs from the hand-written one by design, so it does not block; the report says the snapshots need updating. */
export const onlySnapshots = (text) => /toMatchSnapshot|toMatchInlineSnapshot|Snapshots?\s+\d+ (failed|obsolete)|snapshot.*(mismatch|did not match|failed)/i.test(text) && !/AssertionError(?![^\n]*napshot)|Unable to find|TypeError|ReferenceError|Cannot read|is not a function|TS\d{4}/.test(text)
const reportFile = (root, id) => join(root, 'raw/repos', id, 'convert.json')
export const readReport = (root, id) => { try { return JSON.parse(readFileSync(reportFile(root, id), 'utf8')) } catch { return null } }
const write = (root, id, r) => { mkdirSync(dirname(reportFile(root, id)), { recursive: true }); writeFileSync(`${reportFile(root, id)}.tmp`, JSON.stringify({ ...r, at: new Date().toISOString() })); renameSync(`${reportFile(root, id)}.tmp`, reportFile(root, id)) }
const running = new Set()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** The component's existing tests (not snapshots: the markup is meant to differ), run again against the converted code. */
const testsOf = (dir, folder) => lsFiles(dir).filter((f) => f.startsWith(`${folder}/`) && /\.(test|spec)\.[jt]sx?$/.test(f) && !/snapshot/i.test(f)).slice(0, 8).map((f) => ({ path: f, content: readFileSync(join(dir, f), 'utf8') }))

/** Files the component's own source imports from its folder or workspace (hooks, helpers, partial styles): read-only context for Claude, so it never has to guess what they hold. */
function contextFor(dir, files) {
  const out = [], seen = new Set(files.map((f) => f.path))
  const tryFile = (base, spec) => {
    const root = spec.startsWith('.') ? posix.join(posix.dirname(base), spec) : null
    if (!root) return null
    return [root, `${root}.ts`, `${root}.tsx`, `${root}.js`, `${root}.jsx`, `${root}.scss`, `${root}.css`, posix.join(posix.dirname(root), `_${posix.basename(root)}.scss`), `${root}/index.ts`, `${root}/index.tsx`].find((c) => existsSync(join(dir, c)) && /\.(tsx?|jsx?|scss|css)$/.test(c)) ?? null
  }
  for (const f of files) {
    const specs = [...f.content.matchAll(/(?:from\s+|@use\s+|@import\s+)['"](\.{1,2}\/[^'"]+)['"]/g)].map((m) => m[1])
    for (const sp of specs) {
      const hit = tryFile(f.path, sp)
      if (hit && !seen.has(hit) && !/\.(stories|test|spec|types?)\./.test(hit) && out.length < 6) { seen.add(hit); out.push({ path: hit, content: readFileSync(join(dir, hit), 'utf8').slice(0, 12000), context: true }) }
    }
  }
  return out
}

/** Folders of the packages that depend on the package holding `folder` (they import the component and must still type-check after it changes). */
export function dependentsOf(dir, folder) {
  const files = lsFiles(dir).filter((f) => /(^|\/)package\.json$/.test(f) && !/node_modules/.test(f))
  const own = (() => { let d = folder; while (d && d !== '.') { if (files.includes(`${d}/package.json`)) return d; d = posix.dirname(d) } return null })()
  if (!own) return []
  const name = (() => { try { return JSON.parse(readFileSync(join(dir, own, 'package.json'), 'utf8')).name } catch { return null } })()
  if (!name) return []
  return files.map((f) => posix.dirname(f)).filter((d) => d !== own).filter((d) => {
    try { const j = JSON.parse(readFileSync(join(dir, d === '.' ? '' : d, 'package.json'), 'utf8')); return [j.dependencies, j.devDependencies, j.peerDependencies].some((x) => x && name in x) } catch { return false }
  }).map((d) => (d === '.' ? '' : d)).slice(0, 12)
}

/** Rules in the repository's other stylesheets that style this component's own classes (a global app.css repeating `.badge {...}`): they decide how it really looks, so Claude sees them and
 *  the conversion must keep them. Only plain rules that start at the class (no ancestor) count; later files win. */
export function globalRulesFor(dir, ownCss, ownPaths) {
  // Only the classes the component's own rules start with (`.badge` in `.badge.info`); a modifier such as `info` may be an unrelated class elsewhere.
  const classes = new Set(blocks(strip(ownCss)).flatMap((b) => b.selector.split(',').map((x) => /^\s*\.([A-Za-z_][\w-]*)/.exec(x)?.[1]).filter(Boolean)))
  if (!classes.size) return ''
  const out = []
  for (const f of lsFiles(dir).filter((x) => /\.css$/.test(x) && !/node_modules|(^|\/)(dist|build|storybook-static)\//.test(x) && !ownPaths.includes(x)).slice(0, 40)) {
    let text; try { text = readFileSync(join(dir, f), 'utf8') } catch { continue }
    if (text.length > 300000) continue
    for (const { ctx, selector, body } of blocks(strip(text))) {
      const sels = selector.split(',').map((x) => x.trim()).filter((x) => /^\.[\w-]+(\.[\w-]+|:[\w-]+|\[[^\]]+\])*$/.test(x) && classes.has(/^\.([\w-]+)/.exec(x)[1]))
      if (sels.length) out.push(`${ctx}${sels.join(', ')} {${body}}`)
    }
  }
  return out.join('\n')
}

/** A component's SCSS compiled to plain CSS with the repository's own Sass (mixins and variables worked out), so Claude reads the real values, never guesses a mixin. Null when it cannot be compiled. */
function compiledScss(dir, file) {
  try {
    const req = createRequire(join(dir, file)), sass = req('sass'), root = realpathSync(dir)
    const importer = { findFileUrl(url) { if (!url.startsWith('~')) return null; const p = join(root, 'node_modules', url.slice(1)); return pathToFileURL(p) } }
    return sass.compile(join(dir, file), { importers: [importer], loadPaths: [join(root, 'node_modules'), root], quietDeps: true, logger: sass.Logger?.silent }).css.slice(0, 20000)
  } catch { return null }
}

/** The component's own source files (not stories or tests) that the converter reads: the component and its style files. */
const sourceFiles = (dir, c) => (c.files ?? []).filter((f) => /\.(tsx|jsx|css|scss|less)$/.test(f) && !/\.(stories|test|spec)\./.test(f) && existsSync(join(dir, f))).slice(0, 6).map((f) => ({ path: f, content: readFileSync(join(dir, f), 'utf8') }))

/** Starts converting. `only`: a component name, or all code-first ones. Returns at once; progress is in the report file. */
export function startConvert({ root, id, dir, components, only = null, command, model = 'sonnet', askClaude = ask, verify = verifyFiles, capture = null, settleMs = 2500, resolve = null, allowBlind = false }) {
  if (running.has(id)) return { state: 'failed', error: 'A conversion is already running.' }
  const list = components.filter((c) => NAME_RE.test(c.name) && (!only || c.name === only) && !readSpec(root, id, c.name) && (c.files ?? []).some((f) => /\.(tsx|jsx)$/.test(f) && !/\.(stories|test|spec)\./.test(f)))
  if (!list.length) return { state: 'failed', error: only ? `${only} has no hand-written code to convert.` : 'Nothing to convert.' }
  running.add(id)
  const report = { state: 'running', items: list.map((c) => ({ name: c.name, status: 'waiting' })) }
  write(root, id, report)
  ;(async () => {
    const work = join(root, 'raw/repos', id, 'component-work'); mkdirSync(work, { recursive: true })
    let baseline = null
    for (const [i, c] of list.entries()) {
      const item = report.items[i]; item.status = 'working'; write(root, id, report)
      try {
        if (!capture && !allowBlind) { item.status = 'code-first'; item.reason = 'Start the preview first: the look is compared before and after, and nothing is changed without that.'; continue }
        const own = sourceFiles(dir, c), globalRules = globalRulesFor(dir, own.filter((f) => /\.(s?css)$/.test(f.path)).map((f) => (/\.scss$/.test(f.path) ? compiledScss(dir, f.path) ?? '' : f.content)).join('\n'), own.map((f) => f.path)), compiled = own.filter((f) => /\.scss$/.test(f.path)).map((f) => ({ path: `${f.path} (compiled to CSS, mixins worked out)`, content: compiledScss(dir, f.path) })).filter((f) => f.content).map((f) => ({ ...f, context: true })), files = [...own, ...compiled, ...(globalRules ? [{ path: 'other stylesheets that also style this component (applied later, so they win)', content: globalRules.slice(0, 12000), context: true }] : []), ...contextFor(dir, own)], folder = posix.dirname(files.find((f) => /\.(tsx|jsx)$/.test(f.path))?.path ?? c.files[0])
        if (files.find((f) => /\.(tsx|jsx)$/.test(f.path) && isGenerated(f.content))) { item.status = 'already'; continue }
        const place = (paths) => paths.map((p) => ({ path: posix.join(folder, p.path), content: p.content }))
        // Every story of the preview is drawn before and after, not only this component's: its consumers (a button drawing a Clickable) are what a hidden difference would break.
        // A conversion that passes is identical everywhere, so the "before" drawing stays true for the next component.
        const only = null
        if (capture && !baseline) baseline = await capture(only)
        const before = baseline
        // Every CSS declaration the original had must still be there, including the ones no story shows (focus rings, disabled looks, media queries).
        const ownCss = own.filter((f) => /\.(s?css)$/.test(f.path)).map((f) => (/\.scss$/.test(f.path) ? compiledScss(dir, f.path) : f.content) ?? '').join('\n'), beforeCss = `${ownCss}\n${globalRules}`
        const styleCheck = (paths) => (beforeCss.trim() ? cssLost(beforeCss, paths.filter((p) => /\.module\.s?css$/.test(p.path)).map((p) => p.content).join('\n')).map((l) => `The original's style is lost: ${l}`) : [])
        const compare = async (paths) => {
          const lines = styleCheck(paths); if (lines.length || !capture) return lines
          return await lookCompare(paths)
        }
        const lookCompare = capture ? async (paths) => {
          if (!Object.keys(before ?? {}).length) return ['No story draws this component, so how it looks cannot be compared.']
          const placed = place(paths), old = placed.map((f) => [f.path, existsSync(join(dir, f.path)) ? readFileSync(join(dir, f.path)) : null])
          try { for (const f of placed) { mkdirSync(dirname(join(dir, f.path)), { recursive: true }); writeFileSync(join(dir, f.path), f.content) } await sleep(settleMs); return diffCaptures(before, await capture(only)) }
          finally { for (const [p, o] of old) o == null ? rmSync(join(dir, p), { force: true }) : writeFileSync(join(dir, p), o) }
        } : null
        const r = await convertComponent({ name: c.name, files, own: (pkg) => ownPackage(dir, pkg), generate: (spec) => { const t = new Set(lsFiles(dir)); return { ...nestedFor({ dir, spec, components, tracked: t, folder }), icons: {}, styleExt: styleExtFor([...t]) } }, resolve: resolve ?? ((file, name) => resolvedProps(dir, file, name)), askClaude, command, model, cwd: work, verify: async (paths) => {
          const r = (await verify(dir, [...place(paths), ...testsOf(dir, folder)])).problems, real = r.filter((p) => !onlySnapshots(p))
          if (r.length && !real.length) item.note = 'Snapshot tests need updating: the markup differs by design.'
          if (real.length) return real
          // Packages that use this component must still type-check: only errors the change adds count.
          const deps = dependentsOf(dir, folder), base = new Map(await Promise.all(deps.map(async (d) => [d, await tscErrors(dir, d)])))
          const placed = place(paths), old = placed.map((f) => [f.path, existsSync(join(dir, f.path)) ? readFileSync(join(dir, f.path)) : null]), added = []
          try {
            for (const f of placed) { mkdirSync(dirname(join(dir, f.path)), { recursive: true }); writeFileSync(join(dir, f.path), f.content) }
            for (const d of deps) { const now = await tscErrors(dir, d), was = new Set(base.get(d) ?? []); if (now) added.push(...now.filter((e) => !was.has(e))) }
          } finally { for (const [pth, o] of old) o == null ? rmSync(join(dir, pth), { force: true }) : writeFileSync(join(dir, pth), o) }
          return added.slice(0, 6).map((e) => `A package that uses this component no longer type-checks: ${e}`)
        }, compare })
        if (r.status !== 'converted') { item.status = 'code-first'; item.reason = r.reason; if (r.last) try { writeFileSync(join(work, `convert-last-${c.name}.json`), JSON.stringify(r.last, null, 1)) } catch {} continue }
        const out = place([...r.files.filter((f) => !/\.stories\./.test(f.name)).map((f) => ({ path: f.name, content: f.content })), ...(r.logic ? [{ path: `${c.name}.logic.ts`, content: r.logic }] : [])])
        for (const f of out) { mkdirSync(dirname(join(dir, f.path)), { recursive: true }); writeFileSync(join(dir, f.path), f.content) }
        try { execFileSync('git', ['-C', dir, 'add', '-N', '--', ...out.map((f) => f.path)]) } catch {}
        saveSpec(root, id, r.spec)
        item.status = 'converted'; item.files = out.map((f) => f.path)
      } catch (e) { item.status = 'code-first'; item.reason = `Not converted: ${String(e?.message ?? e).slice(0, 200)}` }
      finally { write(root, id, report) }
    }
    report.state = 'done'; write(root, id, report); running.delete(id)
  })().catch((e) => { report.state = 'failed'; report.error = String(e?.message ?? e).slice(0, 200); write(root, id, report); running.delete(id) })
  return { state: 'running' }
}
