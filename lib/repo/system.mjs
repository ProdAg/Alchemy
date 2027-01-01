// A system that is a working copy. The files are the truth: every look reads them again, and every edit is
// written into them. Undo writes the earlier text back. Nothing is replayed on top.
//   .alchemy/system.json (in the working copy): what CSS can't hold, such as groups and section names.
//   raw/repos/<id>/history.json (this Mac only): the undo steps since the last commit.
import { MODEL_VERSION } from '../model.mjs'
import { readFileSync, writeFileSync, renameSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readdirSync, statSync } from 'node:fs'
import { refusedPath } from '../code-proposals.mjs'
import { compose, applyEdit, themesOf, sectionsOf, orderAsMove, slotIn, placeAfterMove, EditError } from '../edits.mjs'
import { inGroup, layout, defaultGroup, groupWords } from '../view.mjs'
import { changeEntry, travelEntry, describe } from '../log.mjs'
import { readRepo, readText } from './read.mjs'
import { changesFor, writeInside } from './write.mjs'
import { readCache, usesOf, findComponents, saveCache } from './components.mjs'
import { repairBroken, problemsFrom } from './links.mjs'
import { readGuidelines, writeGuidelines, writeComponentGuidelines, notesFor, editNote } from './guidelines.mjs'
import { readExamplePages } from './guidelines-pages.mjs'
import { readCache as readDocsCache, rewriteDocs, baselineDocs, hashesPath } from './docs.mjs'
import { publicUrl } from './branch.mjs'
import { generatedFiles } from './run.mjs'
import { tidy, readCache as readTidyCache } from './tidy.mjs'
import { styleFiles } from './read.mjs'
import { liveGaps } from './gaps.mjs'
import { readIcons } from '../icons.mjs'
import { planCode } from './code-edits.mjs'
import { ruleAt } from './rule-of.mjs'
import { clean } from '../import/secrets.mjs'

const META = '.alchemy/system.json'
// These change how tokens are listed, which CSS has no way to say.
const LISTING = ['group', 'regroup', 'move', 'section', 'resolve', 'groupmove', 'sectionorder', 'sectionadd', 'sectiondelete']
const fail = (m) => { throw new EditError(m) }
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6)

function writeSafely(path, text) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(`${path}.tmp`, text)
  renameSync(`${path}.tmp`, path)
}
const readJson = (path, otherwise) => {
  try { return JSON.parse(readFileSync(path, 'utf8')) } catch (e) { if (e.code === 'ENOENT') return otherwise; throw e }
}

/** The GitHub address of the working copy's own remote (read from .git/config, no git call: the screen re-reads every 3 s). */
function originOf(dir) {
  try {
    const m = readFileSync(join(dir, '.git/config'), 'utf8').match(/\[remote "origin"\][^[]*?url\s*=\s*(\S+)/)
    const u = m ? publicUrl(m[1]) : ''
    return /^https:\/\/github\.com\/[^/]+\/[^/]+/i.test(u) ? u.replace(/\.git$/, '') : null
  } catch { return null }
}

export function repoSystems({ root, readImport, dataDir, addToLog, readLog }) {
  const historyPath = (id) => join(root, 'raw/repos', id, 'history.json')
  // Gaps the user applied chat's fix for. Kept only for the component list they were made from: listing the components again starts clean.
  const gapsFile = (id) => join(root, 'raw/repos', id, 'gaps-resolved.json')
  const readGaps = (id) => { try { return JSON.parse(readFileSync(gapsFile(id), 'utf8')) } catch { return { at: '', texts: [] } } }
  const history = (id) => readJson(historyPath(id), { steps: [], at: 0 })
  const writeHistory = (id, h) => writeSafely(historyPath(id), JSON.stringify(h))

  function metaOf(dir) {
    const text = readText(dir, META)
    if (text === null) return { edits: [], problems: [] }
    const j = JSON.parse(text)
    return { edits: Array.isArray(j.edits) ? j.edits : [], problems: Array.isArray(j.problems) ? j.problems : [] }
  }

  /** The system as the files stand now. */
  function look(id) {
    const { name, repo } = readImport(id)
    if (!existsSync(join(repo.dir, '.git'))) fail(`The working copy is missing: ${repo.dir}`)
    const read = readRepo(repo.dir, { id, name, url: repo.url })
    const meta = metaOf(repo.dir)
    read.base.problems = meta.problems.map((p) => ({ text: String(p.text), tokens: Array.isArray(p.tokens) ? p.tokens : [] }))
    // Why a link is broken, found at import (Change 31); shown only while the name is still missing.
    const rep = readJson(join(root, 'raw/repos', id, 'repairs.json'), null)
    if (rep?.links?.length) read.base.problems.push(...problemsFrom(rep.links, new Set(rep.links.map((d) => d.name)), (n) => !read.base.tokens.some((t) => t.id === n)))
    // Components: Claude's list, with the tokens each uses worked out from the files as they are now.
    const cache = readCache(root, id)
    if (cache?.state === 'done') {
      const ids = new Set(read.base.tokens.map((t) => t.id)), tracked = styleFiles(repo.dir)
      read.base.components = cache.components.map((c) => ({ ...c, uses: usesOf(repo.dir, c, ids, tracked) }))
      read.base.gaps = [...read.base.gaps, ...liveGaps(cache.gaps, { dir: repo.dir, components: read.base.components, ids, resolved: new Set(readGaps(id).at === cache.at ? readGaps(id).texts : []) }), ...(cache.notImported?.length ? [{ text: `${cache.notImported.length} more components not imported (the first import is limited to ${cache.components.length}): ${cache.notImported.join(', ')}.`, tokens: [] }] : [])]
    }
    const composed = compose(read.base, meta.edits)
    // A saved grouping for a token that has since gone from the code is not a problem to show.
    composed.problems = composed.problems.filter((p) => !p.text.startsWith('Your saved edit to '))
    const h = history(id)
    const fingerprint = createHash('sha1').update(`model${MODEL_VERSION}` + read.fingerprint + JSON.stringify(meta) + JSON.stringify(cache) + JSON.stringify(readDocsCache(root, id)) + JSON.stringify(readTidyCache(root, id)) + JSON.stringify(readGaps(id))).digest('hex')
    const system = {
      ...composed, repo: { dir: repo.dir, url: repo.url, mode: repo.mode ?? null, remote: originOf(repo.dir) }, sources: read.sources, left: read.left, docs: read.docs, fingerprint, generated: generatedFiles(root, id, repo.dir), docsState: readDocsCache(root, id), tidyState: readTidyCache(root, id), componentsState: cache ? { state: cache.state, error: cache.error ?? null } : null,
      history: { head: h.steps[h.at - 1]?.id ?? null, undo: h.steps[h.at - 1]?.text ?? null, redo: h.steps[h.at]?.text ?? null },
    }
    return { dir: repo.dir, read, meta, system }
  }
  const dataPath = (id) => join(dataDir(id), 'system.json')
  const save = (id, system) => writeSafely(dataPath(id), JSON.stringify(system, null, 1))
  /** Read the files again and update what the screens and chat read, if anything differs. */
  function sync(id) {
    const { system } = look(id)
    const shown = readJson(dataPath(id), null)
    const changed = shown?.fingerprint !== system.fingerprint || JSON.stringify(shown?.history) !== JSON.stringify(system.history)
    if (changed) save(id, system)
    return { system, changed }
  }

  /** Check one change against the files as they are. Returns what to write, or nothing if nothing would change. */
  function plan(state, { tokenId, field, value, theme, type, hand, group, section }, now) {
    const { read, meta, system } = state
    if (field === 'order') return plan(state, { ...orderAsMove(system.tokens, tokenId, value), field: 'groupmove' }, now)
    const edit = field === 'add'
      ? { token: tokenId, field, type: String(type), to: String(value), ...(hand ? { hand: true } : {}), at: now }
      : { token: tokenId, field, to: String(value ?? ''), ...(field === 'value' && theme ? { theme } : {}), ...(field === 'regroup' && section ? { heading: String(section) } : {}), at: now }
    const token = system.tokens.find((t) => t.id === tokenId)
    if (field === 'value' && token) {
      const was = theme ? token.themes[theme]?.input : token.input
      if (was !== undefined && edit.to.trim() === was) return null
    }
    const ctx = { css: true, themes: themesOf(read.base.tokens), bases: undefined, sections: sectionsOf(read.base.tokens) }
    let entries = read.base.tokens.map((e) => ({ ...e }))
    // Listing changes see the listing as it is now; changes to the code are checked against the code.
    for (const e of meta.edits) { try { entries = applyEdit(entries, e, ctx).entries } catch (err) { if (!(err instanceof EditError)) throw err } }
    if (edit.token.startsWith('sets.') && field === 'name') fail('Rename the normal token, and this follows.')
    if (field === 'resolve') {
      if (!system.problems.some((p) => p.id === tokenId)) fail('That problem no longer exists. Reload the page.')
    }
    const done = applyEdit(entries, edit, ctx)
    const listing = LISTING.includes(field)
    if (field === 'add') Object.assign(edit, group ? { group: String(group) } : {}, section ? { heading: String(section) } : {})
    const files = listing ? new Map() : changesFor(state.dir, read, { edit, entries: done.entries, names: done.names ?? new Map() })
    let edits = meta.edits
    if (listing && (field === 'groupmove' || field === 'sectionorder')) {
      // A move that changes nothing is not saved (the same rule the imports follow).
      // As listed (section order, groups, each token's section), so the same order saved another way is no change.
      const listed = (x) => JSON.stringify([layout(x.tokens, x.tokens, x.sectionOrder, x.emptySections).map((n) => n.name), x.tokens.map((t) => [t.id, t.heading, !!t.colStart])])
      if (listed(compose(read.base, [...meta.edits, edit])) === listed(compose(read.base, meta.edits))) return null
    }
    // A token moved to another group or section is listed last there, or in number order, beside its new group mates (`place` on the edit).
    if ((field === 'move' || field === 'regroup') && token) {
      const moved = { ...token, ...(field === 'regroup' ? { group: edit.to } : { heading: edit.to }), ...(field === 'regroup' && edit.heading ? { heading: edit.heading } : {}) }
      const place = placeAfterMove({ tokens: system.tokens.map((t) => (t.id === tokenId ? moved : t)) }, tokenId)
      if (place) edit.place = place
    }
    if (listing) edits = [...edits, edit]
    // A listing kept for a renamed token follows it.
    if (field === 'name') {
      edits = edits.map((e) => {
        const one = done.names.has(e.token) ? { ...e, token: done.names.get(e.token) } : e
        if (e.field !== 'groupmove') return one
        // A saved move names its tokens inside its text, so those follow the rename too. A group comes from the names, so a renamed token may no longer sit in the group the move was made for; the app sets `renamed`, a request never can.
        try {
          const m = JSON.parse(e.to)
          const f = (i) => done.names.get(i) ?? i
          return { ...one, renamed: true, to: JSON.stringify({ ...m, ids: m.ids.map(f), before: m.before == null ? null : f(m.before), ...(m.heads ? { heads: m.heads.map(f) } : {}) }) }
        } catch { return one }
      })
    }
    if (field === 'add' && !tokenId.startsWith('sets.')) {
      if (group) edits = [...edits, { token: tokenId, field: 'regroup', to: String(group), at: now }]
      if (section) edits = [...edits, { token: tokenId, field: 'move', to: String(section), at: now }]
      // In number order among the group, or at the bottom of it.
      const g = group ? String(group) : defaultGroup(tokenId, groupWords(system.tokens))
      let mates = system.tokens.filter((t) => (t.group ?? '') === g)
      const home = section ? String(section) : mates.at(-1)?.heading
      mates = mates.filter((t) => t.heading === home)
      if (mates.length) {
        const where = slotIn(mates.map((t) => t.id), tokenId)
        edits = [...edits, { token: g, field: 'groupmove', to: JSON.stringify({ ids: [tokenId], section: home, within: true, ...where }), at: now }]
      }
    }
    if (edits !== meta.edits && JSON.stringify(edits) !== JSON.stringify(meta.edits)) files.set(META, `${JSON.stringify({ edits, problems: meta.problems }, null, 1)}\n`)
    return { edit, id: done.id ?? tokenId, files }
  }

  function apply(dir, files, side) {
    for (const [file, pair] of Object.entries(files)) {
      if (pair[side] === null) rmSync(join(dir, file), { force: true })
      else writeInside(dir, file, pair[side])
    }
  }

  return {
    look, sync,
    /** Start listing components in the background. One at a time; the screen follows through its cache. */
    async findComponents(id, model) {
      const { dir, system } = look(id)
      if (system.componentsState?.state === 'running') return
      // Loaded here, not at the top: it reads the port when first loaded, and tests set the port after the store loads.
      const { testOnly } = await import('../import/jobs.mjs')
      return findComponents({ root, id, dir, tokens: system.tokens, model, command: testOnly().command })
    },
    /** Remove the original's own tooling and write the replacements (Change 21). */
    tidy(id) { const { dir } = look(id); return tidy({ root, id, dir }) },
    /** Write the system's own documentation in the background (Change 20). One at a time; the screen follows through its cache. */
    async rewriteDocs(id, model, force = false) {
      const { dir, system } = look(id)
      if (readDocsCache(root, id)?.state === 'running') return
      const { testOnly } = await import('../import/jobs.mjs')
      let remote = ''
      try { remote = execFileSync('git', ['-C', dir, 'remote', 'get-url', 'origin'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch {}
      // The link only counts as the system's own once it differs from where it was imported from.
      const same = (a, b) => publicUrl(a).toLowerCase() === publicUrl(b).toLowerCase()
      const imp = readImport(id).repo, source = imp.url, kept = imp.mode === 'kept'
      // Keep: the repository is the system's own, so its link is the system's link. Until the pages are recorded as they are, nothing is rewritten.
      if (kept && !existsSync(hashesPath(root, id))) return
      const link = remote && (kept || !(source && same(remote, source))) && /^https:\/\/github\.com\//i.test(publicUrl(remote)) ? publicUrl(remote) : null
      return rewriteDocs({ root, id, dir, name: system.name, source, link, components: system.components ?? [], model, force, command: testOnly().command })
    },
    /** Write the usage guidelines in the background (Change 26): after the components are listed. One at a time; the screen follows through the record. */
    async writeGuidelines(id, model) {
      const { dir, system } = look(id)
      if (readGuidelines(root, id)?.state === 'running' || !(system.components ?? []).length) return
      const { testOnly } = await import('../import/jobs.mjs')
      let icons = null
      try { const { readIcons } = await import('../icons.mjs'); const r = readIcons({ root, id, repoDir: dir }); icons = r.library ? r.icons.map((i) => i.name) : null } catch {}
      return writeGuidelines({ root, id, dir, name: system.name, system, extra: readImport(id).repo?.extra ?? [], model, command: testOnly().command, readPages: readExamplePages, icons })
    },
    /** Guidelines for a component just made in the builder (background, after Save). */
    async guideNew(id, spec) {
      const { dir, system } = look(id)
      const { testOnly } = await import('../import/jobs.mjs')
      let icons = null
      try { const { readIcons } = await import('../icons.mjs'); const r = readIcons({ root, id, repoDir: dir }); icons = r.library ? r.icons.map((i) => i.name) : null } catch {}
      return writeComponentGuidelines({ root, id, dir, system, spec, command: testOnly().command, icons })
    },
    guidelines: (id) => readGuidelines(root, id),
    notesFor(id, kind, name) { const { dir, system } = look(id); return notesFor({ root, id, dir, system, kind, name }) },
    editNote(id, noteId, text) { const { dir, system } = look(id); return editNote({ root, id, dir, system, noteId, text }) },
    /** Keep code base: after the components are listed, record the documentation as it is. */
    adoptDocs(id) { const { dir, system } = look(id); let remote = ''; try { remote = execFileSync('git', ['-C', dir, 'remote', 'get-url', 'origin'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch {} return baselineDocs({ root, id, dir, name: system.name, link: remote && /^https:\/\/github\.com\//i.test(publicUrl(remote)) ? publicUrl(remote) : null, components: system.components ?? [] }) },
    forget: (id) => rmSync(join(root, 'raw/repos', id), { recursive: true, force: true }),
    /** The user applied the fix chat suggested for this gap: it leaves the list (and stays gone until the components are listed again). */
    resolveGap(id, text) {
      look(id) // the system must exist
      const cache = readCache(root, id)
      if (cache?.state !== 'done' || !cache.gaps.some((g) => g.text === text)) return sync(id)
      const old = readGaps(id), texts = old.at === cache.at ? old.texts : []
      writeFileSync(gapsFile(id), JSON.stringify({ at: cache.at, texts: [...new Set([...texts, text])].slice(-200) }))
      return sync(id)
    },
    /** After a commit there is nothing left to undo: git holds the history now. */
    clearHistory(id) { writeHistory(id, { steps: [], at: 0 }); return sync(id) },
    save(request, now = new Date().toISOString()) {
      const id = request.systemId
      const state = look(id)
      const shown = readJson(dataPath(id), null)
      // The screen was showing older files: show the new ones rather than writing over them.
      if (shown && shown.fingerprint !== state.system.fingerprint) {
        save(id, state.system)
        fail('The files changed since this was shown. Reload, check the value, then save again.')
      }
      const p = plan(state, request, now)
      if (!p || !p.files.size) return { system: state.system, tokenId: p?.id ?? request.tokenId }
      const files = Object.fromEntries([...p.files].map(([f, after]) => [f, [readText(state.dir, f), after]]))
      apply(state.dir, files, 1)
      const h = history(id)
      const step = { id: newId(), text: describe(p.edit), files }
      writeHistory(id, { steps: [...h.steps.slice(0, h.at), step], at: h.at + 1 })
      const after = look(id).system
      save(id, after)
      const gone = request.field === 'deletegroup' ? state.system.tokens.filter((t) => inGroup(t, request.tokenId)).length : 0
      const was = state.system.tokens.find((t) => t.id === request.tokenId)
      const from = request.field === 'value' ? (request.theme ? was?.themes[request.theme]?.input : was?.input) ?? '' : gone ? `${gone} tokens` : request.tokenId
      addToLog(id, changeEntry({ edit: { ...p.edit, id: step.id }, from, id: p.id, before: state.system, after, n: h.at + 1, auto: request.auto === true }))
      return { system: after, tokenId: p.id }
    },
    /**
     * Broken things after an import (Change 31): find the cause of each broken link and import; for a Create import, fix what the files support
     * (code first, then Claude, every answer checked). A Keep import is only explained, never edited.
     */
    async repair(id, model, { keep = false } = {}) {
      const { dir, system } = look(id)
      const { testOnly } = await import('../import/jobs.mjs')
      let done
      try { done = await repairBroken({
        root, id, dir, system, model, command: testOnly().command, useAi: !keep,
        allowed: this.codeFiles(id),
        save: (r) => this.save({ systemId: id, auto: true, ...r }),
        applyCode: (edits) => this.applyCode(id, edits),
        rebuild: () => look(id).system,
      }) } catch (e) { done = { links: [], imports: 0, solved: [], left: [], error: String(e.message ?? e).split('\n')[0].slice(0, 200), at: new Date().toISOString() } }
      writeSafely(join(root, 'raw/repos', id, 'repairs.json'), JSON.stringify(done))
      return done
    },
    /** The files chat may change: the system's component files and its style files. */
    codeFiles(id) { const { dir, system } = look(id); return new Set([...(system.components ?? []).flatMap((c) => c.files ?? []), ...styleFiles(dir)]) },
    /** What a list of code changes would do. Writes nothing. */
    /** The rule a proposed edit sits in (its selector), read from the file as it is now. */
    ruleOf(id, file, find) {
      const { dir } = look(id)
      if (refusedPath(file) || !this.codeFiles(id).has(file)) return ''
      const text = readText(dir, file)
      const at = text === null ? -1 : text.indexOf(String(find))
      return at < 0 ? '' : ruleAt(text, at)
    },
    checkCode(id, edits) { const { dir } = look(id); return planCode({ dir, allowed: this.codeFiles(id), edits }).rows },
    /** Apply code changes all or none, as one undo step. */
    applyCode(id, edits, now = new Date().toISOString()) {
      const { dir } = look(id)
      const { rows, files } = planCode({ dir, allowed: this.codeFiles(id), edits })
      const bad = rows.find((r) => !r.ok)
      if (bad) fail(`${bad.file}: ${bad.error}`)
      if (!files || !Object.keys(files).length) return { system: look(id).system, changed: 0 }
      apply(dir, files, 1)
      const h = history(id)
      const names = Object.keys(files).map((f) => f.split('/').pop())
      writeHistory(id, { steps: [...h.steps.slice(0, h.at), { id: newId(), text: `Changed code in ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`, files, at: now }], at: h.at + 1 })
      const after = look(id).system
      save(id, after)
      return { system: after, changed: Object.keys(files).length }
    },
    /** Put a new component's files in the working copy as one undo step, and add it to the component list (Change 27). */
    addComponent(id, { spec, files }, now = new Date().toISOString()) {
      const { dir } = look(id)
      const pairs = Object.fromEntries(files.map((f) => [f.path, [null, f.content]]))
      apply(dir, pairs, 1)
      for (const f of files) { try { execFileSync('git', ['-C', dir, 'add', '-N', '--', f.path], { stdio: 'ignore' }) } catch {} }
      const h = history(id)
      writeHistory(id, { steps: [...h.steps.slice(0, h.at), { id: newId(), text: `Added the ${spec.name} component`, files: pairs, at: now }], at: h.at + 1 })
      const cache = readCache(root, id)
      if (cache) {
        const source = files.map((f) => f.path).filter((p) => !/\.(stories|test|spec)\.|\.d\.ts$|\.(css|scss|less|md|mdx)$/.test(p))
        saveCache(root, id, { ...cache, components: [...(cache.components ?? []).filter((c) => c.name !== spec.name), {
          id: spec.name.toLowerCase(), name: spec.name, purpose: spec.description || `${spec.name}, designed in Alchemy.`, files: [...source, ...files.map((f) => f.path).filter((p) => !source.includes(p))],
          props: [], variants: [],
        }] })
      }
      // Not saved here: the screen's next look at the files sees the change and brings the new component in.
      return { component: spec.name }
    },
    /** Rewrite a component's files after an edit in the builder: its own files may change, new ones may be added; one undo step. */
    updateComponent(id, { spec, files }, now = new Date().toISOString()) {
      const { dir } = look(id)
      const pairs = Object.fromEntries(files.map((f) => { let before = null; try { before = readFileSync(join(dir, f.path), 'utf8') } catch {} return [f.path, [before, f.content]] }))
      apply(dir, pairs, 1)
      for (const f of files) { try { execFileSync('git', ['-C', dir, 'add', '-N', '--', f.path], { stdio: 'ignore' }) } catch {} }
      const h = history(id)
      writeHistory(id, { steps: [...h.steps.slice(0, h.at), { id: newId(), text: `Edited the ${spec.name} component`, files: pairs, at: now }], at: h.at + 1 })
      return { component: spec.name }
    },
    /** Delete a component's files (its own files, and the stories, styles and tests that sit beside it under its name) as one undo step. `dry` only lists them. */
    removeComponent(id, componentId, { dry = false } = {}, now = new Date().toISOString()) {
      const { dir, system } = look(id)
      const c = (system.components ?? []).find((x) => x.id === componentId)
      if (!c) throw new Error('That component is not in the list.')
      const norm = (x) => String(x).toLowerCase().replace(/[^a-z0-9]/g, '')
      const found = new Set((c.files ?? []).filter((f) => existsSync(join(dir, f))))
      for (const d of new Set((c.files ?? []).map((f) => f.split('/').slice(0, -1).join('/')))) {
        let names = []; try { names = readdirSync(join(dir, d)) } catch { continue }
        for (const n of names) { const f = d ? `${d}/${n}` : n; if (norm(n.split('.')[0]) === norm(c.name) && statSync(join(dir, f)).isFile()) found.add(f) }
      }
      if (!found.size) { // the recorded paths are gone (the component was moved or made again): files named after it, in a folder named after it
        const walk = (d, depth) => { let names = []; try { names = readdirSync(join(dir, d), { withFileTypes: true }) } catch { return } for (const e of names) { const f = d ? `${d}/${e.name}` : e.name; if (e.isDirectory()) { if (depth < 6 && !['node_modules', '.git', 'dist', 'build', '.alchemy'].includes(e.name)) walk(f, depth + 1) } else if (norm(d.split('/').pop() ?? '') === norm(c.name) && norm(e.name.split('.')[0]) === norm(c.name)) found.add(f) } }
        walk('', 0)
      }
      const files = [...found].filter((f) => !refusedPath(f) && statSync(join(dir, f)).size < 400_000).sort()
      if (dry) return { files }
      if (!files.length) throw new Error('No files of this component were found.')
      const pairs = Object.fromEntries(files.map((f) => [f, [readFileSync(join(dir, f), 'utf8'), null]]))
      apply(dir, pairs, 1)
      try { execFileSync('git', ['-C', dir, 'reset', '-q', '--', ...files], { stdio: 'ignore' }) } catch {} // drops the "intent to add" of files this app added
      const h = history(id)
      writeHistory(id, { steps: [...h.steps.slice(0, h.at), { id: newId(), text: `Deleted the ${c.name} component`, files: pairs, at: now }], at: h.at + 1 })
      const cache = readCache(root, id)
      if (cache) saveCache(root, id, { ...cache, components: (cache.components ?? []).filter((x) => x.name !== c.name) })
      return { files }
    },
    /** A read-only copy of those files in chat's folder, with secrets removed, so chat can read the code it proposes to change. */
    snapshot(id) {
      const { dir } = look(id)
      const to = join(dataDir(id), 'files')
      rmSync(to, { recursive: true, force: true })
      for (const f of [...this.codeFiles(id)].slice(0, 400)) {
        const text = readText(dir, f)
        if (text === null || text.length > 200 * 1024) continue
        mkdirSync(dirname(join(to, f)), { recursive: true })
        writeFileSync(join(to, f), clean(text, f).text)
      }
      this.chatExtras(id, dir)
    },
    /** What else chat can read about the system, as plain files: every icon (names and the SVGs) and the written guidelines. */
    chatExtras(id, dir) {
      const out = dataDir(id)
      rmSync(join(out, 'icon-drawings'), { recursive: true, force: true }); rmSync(join(out, 'icons.txt'), { force: true }); rmSync(join(out, 'guidelines.md'), { force: true })
      try {
        const { library, icons } = readIcons({ root, id, repoDir: dir })
        if (icons.length) {
          mkdirSync(join(out, 'icon-drawings'), { recursive: true })
          for (const i of icons.slice(0, 1500)) writeFileSync(join(out, 'icon-drawings', `${i.name}.svg`), i.svg)
          let comp = ''
          try { // where the library's React icon components are, so written code imports the real icon instead of drawing one
            const first = icons[0].name, hit = execFileSync('git', ['-C', dir, 'ls-files', '-z', '--', `:(glob)**/${first}.tsx`, `:(glob)**/${first}.jsx`], { maxBuffer: 5e6 }).toString().split('\0').find((f) => f && !/stories|test|node_modules/.test(f))
            if (hit) comp = ` In code, import the icon component by a path from the repository root such as ${hit.replace(first, '<name>').replace(/\.[jt]sx$/, '')} (the page and draft code use ../../ before it), and use it as <Name size={20} />. Never use an emoji or draw an inline svg for an icon.`
          } catch { /* no component folder found */ }
          writeFileSync(join(out, 'icons.txt'), `Icon library "${library?.name ?? 'Icons'}": ${icons.length} icons. Use a name exactly as written. Each is also an SVG in icon-drawings/<name>.svg.${comp}\n\n${icons.map((i) => i.name).join('\n')}\n`)
        }
      } catch { /* chat still works without the icon list */ }
      try {
        const g = readGuidelines(root, id)
        const notes = (g?.notes ?? []).filter((n) => n?.text)
        if (notes.length) writeFileSync(join(out, 'guidelines.md'), `# Guidelines for this system\n\n${notes.map((n) => `- ${n.text}${n.count ? ` (${n.count})` : ''}`).join('\n')}\n`)
      } catch { /* optional */ }
    },
    /** What a list of changes would do. Writes nothing. Each is checked against the files as they are now. */
    check(id, requests, now = new Date().toISOString()) {
      const state = look(id)
      return requests.map((request) => {
        try {
          const p = plan(state, request, now)
          const was = state.system.tokens.find((t) => t.id === request.tokenId)
          return { ok: true, from: (request.theme ? was?.themes[request.theme]?.input : was?.input) ?? '', unchanged: !p, affects: was?.usedBy.length ?? 0 }
        } catch (e) {
          if (!(e instanceof EditError)) throw e
          return { ok: false, error: e.message }
        }
      })
    },
    /** `kind` undo or redo; or restore, to how things stood after the log entry at `index`. */
    travel(id, kind, index, now = new Date().toISOString()) {
      const h = history(id)
      let to = kind === 'undo' ? h.at - 1 : h.at + 1
      let label
      if (kind === 'restore') {
        const entry = readLog(id)[index] ?? fail('That log entry no longer exists. Reload the page.')
        const found = h.steps.findIndex((s) => s.id === entry.head)
        if (entry.head && found < 0) fail('That was before the last commit. Use git to go back further.')
        to = found + 1
        if (to === h.at) fail('It is already like that.')
        label = `Restored to: ${entry.text}`
      } else {
        if (to < 0) fail('Nothing to undo.')
        if (to > h.steps.length) fail('Nothing to redo.')
        label = kind === 'undo' ? `Undid: ${h.steps[to].text}` : `Redid: ${h.steps[h.at].text}`
      }
      const before = look(id)
      const back = to < h.at
      const steps = back ? h.steps.slice(to, h.at).reverse() : h.steps.slice(h.at, to)
      // Work out the end result first, so a file changed elsewhere stops it before anything is written.
      const now_ = new Map(), start = new Map()
      for (const step of steps) {
        for (const [file, pair] of Object.entries(step.files)) {
          if (!now_.has(file)) { now_.set(file, readText(before.dir, file)); start.set(file, now_.get(file)) }
          if (now_.get(file) !== pair[back ? 1 : 0]) fail(`${file} has been changed outside the app since, so this can’t be ${back ? 'undone' : 'redone'}.`)
          now_.set(file, pair[back ? 0 : 1])
        }
      }
      apply(before.dir, Object.fromEntries([...now_].map(([f, t]) => [f, [start.get(f), t]])), 1)
      writeHistory(id, { steps: h.steps, at: to })
      const after = look(id).system
      save(id, after)
      addToLog(id, travelEntry({ kind, text: label, head: h.steps[to - 1]?.id ?? null, n: to, before: before.system, after, at: now }))
      return { system: after }
    },
  }
}
