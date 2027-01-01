// Files: imports/<id>.json (never edited), edits/<id>.json (the user's changes), data/systems/<id>/system.json (both combined).
import { readFileSync, writeFileSync, renameSync, mkdirSync, readdirSync, rmSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { compose, replay, applyEdit, themesOf, sectionsOf, orderAsMove, placeAfterMove, EditError } from './edits.mjs'
import { inGroup, layout } from './view.mjs'
import { changeEntry, pushEntry, travelEntry, describe } from './log.mjs'
import { repoSystems } from './repo/system.mjs'
import { iconFiles } from './icons.mjs'
import { createHash } from 'node:crypto'
import { prepare, changesSince, nothingChanged, isBreaking, changeNote, verify, checkOptions, DEFAULT_OPTIONS } from './export.mjs'

/** Write beside the file, then swap it in, so a crash can't leave half a file. */
function writeSafely(path, text) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(`${path}.tmp`, text)
  renameSync(`${path}.tmp`, path)
}

// What a token means to anything using it. A new section heading alone changes none of this.
const meaning = (t) => JSON.stringify([t.status, t.value, t.written, Object.entries(t.themes).map(([n, v]) => [n, v.status, v.value, v.written])])
/** How many tokens, other than the ones being changed, come out differently: a new value, link or broken state. */
function affected(before, after, isTarget) {
  const targets = new Set(before.tokens.filter(isTarget).map((t) => t.importedId))
  const was = new Map(before.tokens.map((t) => [t.importedId, meaning(t)]))
  return after.tokens.filter((t) => !targets.has(t.importedId) && was.get(t.importedId) !== meaning(t)).length
}

export function storeAt(root) {
  const importPath = (id) => join(root, 'imports', `${id}.json`)
  const editsPath = (id) => join(root, 'edits', `${id}.json`)
  const logPath = (id) => join(root, 'log', `${id}.json`)
  const dataDir = (id) => join(root, 'data/systems', id)
  const ids = () => { try { return readdirSync(join(root, 'imports')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)) } catch { return [] } }
  const readImport = (id) => JSON.parse(readFileSync(importPath(id), 'utf8'))
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  /**
   * Every edit ever made, each pointing at the one before it (`parent`), with `head` the last one in force and
   * `tip` how far forward redo can go. Undo and restore only move `head`, so nothing is ever lost.
   */
  function readState(id) {
    let text
    try { text = readFileSync(editsPath(id), 'utf8') } catch (e) { if (e.code === 'ENOENT') return { all: [], head: null, tip: null }; throw e }
    // A damaged file must stop here: carrying on would overwrite the user's edits with nothing.
    const j = JSON.parse(text)
    if (!Array.isArray(j.edits)) throw new Error(`${editsPath(id)} is not a list of edits`)
    // Edits saved before history existed ran in a line: give each a name and the one before it as its parent.
    const all = j.edits.some((e) => !e.id) ? j.edits.map((e, i) => (e.id ? e : { ...e, id: `e${i}`, parent: i ? `e${i - 1}` : null })) : j.edits
    const head = j.head !== undefined ? j.head : all.at(-1)?.id ?? null
    return { all, head, tip: j.tip !== undefined ? j.tip : head }
  }
  const byIdOf = (all) => new Map(all.map((e) => [e.id, e]))
  /** The edits in force: from the first one up to `head`. */
  function chain(all, head) {
    const by = byIdOf(all), out = []
    for (let id = head; id; id = by.get(id)?.parent ?? null) {
      const e = by.get(id)
      if (!e) throw new Error('The edit history is damaged: an edit points at one that is missing.')
      out.unshift(e)
    }
    return out
  }
  const readEdits = (id) => { const { all, head } = readState(id); return chain(all, head) }
  const writeState = (id, state) => writeSafely(editsPath(id), JSON.stringify({ edits: state.all, head: state.head, tip: state.tip }, null, 1))
  /** What Undo and Redo would do, so the screens can say so. */
  function historyOf({ all, head, tip }) {
    const by = byIdOf(all)
    const next = tip !== head ? chain(all, tip).find((e) => (e.parent ?? null) === head) : null
    return { head, undo: head ? describe(by.get(head)) : null, redo: next ? describe(next) : null }
  }
  const shown = (system, state) => ({ ...system, history: historyOf(state) })
  function readLog(id) {
    try { const entries = JSON.parse(readFileSync(logPath(id), 'utf8')).entries; return Array.isArray(entries) ? entries : [] } catch (e) { if (e.code === 'ENOENT') return []; throw e }
  }
  /** The log never blocks a save: the edit is already kept, so a log that can't be written is only reported. */
  function addToLog(id, entry) {
    try { writeSafely(logPath(id), JSON.stringify({ entries: [...readLog(id), entry] }, null, 1)) } catch (e) { console.error(`log for ${id} not written: ${e.message}`) }
  }
  const writeData = (id, system) => writeSafely(join(dataDir(id), 'system.json'), JSON.stringify(system, null, 1))
  const publishedDir = (id) => join(root, 'published', id)
  const readRelease = (id) => {
    try { return JSON.parse(readFileSync(join(publishedDir(id), 'release.json'), 'utf8')) } catch (e) { if (e.code === 'ENOENT') return null; throw e }
  }
  const deletedDir = (id) => join(root, 'deleted', id)
  const known = (id) => { if (!ids().includes(id)) throw new EditError('That system doesn’t exist.') }
  /** What deleting would move. A damaged edits file must not stop a delete, so its count is then unknown. */
  function deletion(id) {
    known(id)
    let edits = null
    try { edits = readEdits(id).length } catch {}
    return { edits, published: existsSync(publishedDir(id)) }
  }
  /**
   * Erase a system's import, edits, log, screen data and everything the app kept for it in raw/repos (preview, Storybook, captures, the
   * pushed-copy checkout). Pushed code (published/) is left alone. Only a small note stays in deleted/<id>/ so a rebuild does not bring it back.
   */
  function remove(id, now = new Date().toISOString()) {
    known(id) // the id is matched against known imports before it builds any path
    const to = deletedDir(id)
    mkdirSync(to, { recursive: true })
    writeFileSync(join(to, 'deleted.json'), JSON.stringify({ id, at: now }))
    // The import goes last: until it is gone the system still exists.
    for (const p of [dataDir(id), editsPath(id), logPath(id), join(root, 'raw/repos', id), join(root, 'raw/repos', `${id}~published`), importPath(id)]) rmSync(p, { recursive: true, force: true })
    return to
  }
  /** Whether the user deleted it, so a rebuild must not bring it back. */
  const isDeleted = (id) => !ids().includes(id) && existsSync(deletedDir(id))
  /** What a push would do now. Without options, the ones used at the last push (or the defaults). */
  function plan(systemId, options, now = new Date().toISOString()) {
    if (!ids().includes(systemId)) throw new EditError('That system doesn’t exist.')
    const base = readImport(systemId)
    const edits = readEdits(systemId)
    const system = compose(base, edits)
    const previous = readRelease(systemId)
    const prepared = prepare({ ...system, id: systemId }, replay(base, edits), options ? checkOptions(options) : previous?.options ?? DEFAULT_OPTIONS)
    // The system's own icon library goes out with it: icons/<name>.svg and icons/icons.json.
    const icons = iconFiles({ root, id: systemId })
    if (Object.keys(icons).length) {
      prepared.files = { ...prepared.files, ...icons }
      for (const [n, t] of Object.entries(icons)) prepared.counts[n] = n.endsWith('.json') ? Object.keys(icons).length - 1 : ''
      prepared.fingerprint = createHash('sha256').update(JSON.stringify([prepared.files, prepared.omitted])).digest('hex')
    }
    // Releases made before files were recorded: what is in the folder is what was pushed.
    if (previous && !previous.files) previous.files = readdirSync(publishedDir(systemId)).filter((f) => !f.startsWith('.') && !['CHANGES.md', 'release.json'].includes(f))
    const changes = changesSince(previous, prepared.snapshot, Object.keys(prepared.files))
    const version = (previous?.version ?? 0) + 1
    const unchanged = !!previous && nothingChanged(changes)
    let history = ''
    if (previous) { try { history = readFileSync(join(publishedDir(systemId), 'CHANGES.md'), 'utf8').replace(/^# Changes\n\n/, '') } catch (e) { if (e.code !== 'ENOENT') throw e } }
    const note = unchanged ? '' : changeNote(version, now, system, changes, prepared.omitted, prepared.warnings)
    // Exactly what a push would write; with nothing to push, the change note as it already is.
    const changeLog = `# Changes\n\n${note}${note && history ? '\n' : ''}${history}`
    return { system, prepared, previous, changes, version, unchanged, changeLog }
  }
  const summary = ({ prepared, previous, changes, version, unchanged, changeLog }, systemId) => ({
    version, lastVersion: previous?.version ?? null, changes, breaking: !!previous && isBreaking(changes), unchanged,
    options: prepared.options, omitted: prepared.omitted, warnings: prepared.warnings, total: prepared.total, included: prepared.included,
    folder: publishedDir(systemId), files: [...Object.keys(prepared.files), 'CHANGES.md', 'release.json'], fingerprint: prepared.fingerprint,
    preview: [{ name: 'CHANGES.md', count: '', text: changeLog }, ...Object.entries(prepared.files).map(([name, text]) => ({ name, count: prepared.counts[name], text }))],
  })
  /** Write a release. `fingerprint` is what the user was shown, so nothing else can be pushed by surprise. */
  function push(systemId, fingerprint, options, now = new Date().toISOString()) {
    const p = plan(systemId, options, now)
    if (p.prepared.fingerprint !== fingerprint) throw new EditError('The system changed after the summary was shown. Check the new summary, then continue.')
    if (p.unchanged) throw new EditError(`Nothing has changed since version ${p.previous.version}.`)
    const dir = publishedDir(systemId), next = `${dir}.next`, old = `${dir}.old`
    rmSync(next, { recursive: true, force: true })
    mkdirSync(next, { recursive: true })
    try {
      const all = { ...p.prepared.files, 'CHANGES.md': p.changeLog, 'release.json': JSON.stringify({ version: p.version, at: now, options: p.prepared.options, files: Object.keys(p.prepared.files), snapshot: p.prepared.snapshot }, null, 1) }
      for (const [name, text] of Object.entries(all)) { mkdirSync(dirname(join(next, name)), { recursive: true }); writeFileSync(join(next, name), text) }
      // Check what is really on disk before it replaces the previous release.
      const onDisk = Object.fromEntries(Object.keys(p.prepared.files).map((n) => [n, readFileSync(join(next, n), 'utf8')]))
      verify(p.system, { files: onDisk, rows: p.prepared.rows, sizeFiles: p.prepared.sizeFiles })
      rmSync(old, { recursive: true, force: true })
      if (existsSync(dir)) renameSync(dir, old)
      try { renameSync(next, dir) } catch (e) { if (existsSync(old)) renameSync(old, dir); throw e }
      rmSync(old, { recursive: true, force: true })
    } finally {
      rmSync(next, { recursive: true, force: true }) // already gone after a good push
    }
    addToLog(systemId, pushEntry(p.version, now))
    return summary(p, systemId)
  }
  /** Move the head, rebuild, and record it in the log. `pick` says where to and why, or refuses. */
  function travel(systemId, kind, now = new Date().toISOString(), pick) {
    const { base, edits, state } = load(systemId)
    const { head, tip, text } = pick(state)
    const next = { all: state.all, head, tip }
    const system = shown(compose(base, chain(next.all, head)), next)
    writeState(systemId, next)
    writeData(systemId, system)
    addToLog(systemId, travelEntry({ kind, text, head, n: chain(next.all, head).length, before: compose(base, edits), after: system, at: now }))
    return { system }
  }
  function load(systemId) {
    // The id is only ever matched against known imports; it never builds a path before that.
    if (!ids().includes(systemId)) throw new EditError('That system doesn’t exist.')
    const state = readState(systemId)
    return { base: readImport(systemId), edits: chain(state.all, state.head), state }
  }
  /** Check one change against the import plus `edits`. Returns the edit to record, or none if nothing would change. */
  function step(base, edits, { tokenId, field, value, theme, type, hand, group: inGroupName, section: inSection }, now) {
    const current = compose(base, edits)
    // Chat asks for a place in the group; it becomes the same move a drag makes.
    if (field === 'order') return step(base, edits, { ...orderAsMove(current.tokens, tokenId, value), field: 'groupmove' }, now)
    if (field === 'add') {
      let entries = base.tokens.map((e) => ({ ...e }))
      const ctx = { css: base.css, themes: themesOf(base.tokens), bases: base.themeBases, sections: sectionsOf(base.tokens) }
      for (const e of edits) { try { entries = applyEdit(entries, e, ctx).entries } catch (err) { if (!(err instanceof EditError)) throw err } }
      const edit = { token: tokenId, field: 'add', type: String(type), to: String(value), ...(hand ? { hand: true } : {}), ...(inGroupName ? { group: String(inGroupName) } : {}), ...(inSection ? { heading: String(inSection) } : {}), at: now }
      applyEdit(entries, edit, ctx)
      const system = compose(base, [...edits, edit])
      const brokenBefore = new Set(current.tokens.filter((t) => t.status === 'broken').map((t) => t.id))
      return { system, tokenId, edit, from: '', before: current, affects: system.tokens.filter((t) => brokenBefore.has(t.id) && t.status !== 'broken').length }
    }
    if (field === 'delete' || field === 'deletegroup') {
      const isGroup = field === 'deletegroup'
      const gone = current.tokens.filter((t) => (isGroup ? inGroup(t, tokenId) : t.id === tokenId))
      if (!gone.length) throw new EditError(`That ${isGroup ? 'group' : 'token'} no longer exists. Reload the page.`)
      let entries = base.tokens.map((e) => ({ ...e }))
      const ctx = { css: base.css, themes: themesOf(base.tokens), bases: base.themeBases, sections: sectionsOf(base.tokens) }
      for (const e of edits) { try { entries = applyEdit(entries, e, ctx).entries } catch (err) { if (!(err instanceof EditError)) throw err } }
      const edit = { token: tokenId, field, to: '', at: now }
      applyEdit(entries, edit, ctx)
      const system = compose(base, [...edits, edit])
      const ids = new Set(gone.map((t) => t.importedId))
      return { system, tokenId, edit, from: isGroup ? `${gone.length} tokens` : gone[0].input ?? '', before: current, affects: affected(current, system, (t) => ids.has(t.importedId)) }
    }
    if (field === 'resolve') {
      const note = current.problems.find((n) => n.id === tokenId)
      if (!note) throw new EditError('That problem no longer exists. Reload the page.')
      if (note.fixed) return { system: current, tokenId, edit: null, from: '', before: current, affects: 0 }
      const edit = { token: tokenId, field: 'resolve', to: 'fixed', at: now }
      return { system: compose(base, [...edits, edit]), tokenId, edit, from: '', before: current, affects: 0 }
    }
    // Putting groups and sections in order changes only how tokens are listed. Nothing to compare a value with; no edit if the listing would not change.
    if (field === 'groupmove' || field === 'sectionorder' || field === 'sectionadd' || field === 'sectiondelete') {
      let entries = base.tokens.map((e) => ({ ...e }))
      const ctx = { css: base.css, themes: themesOf(base.tokens), bases: base.themeBases, sections: sectionsOf(base.tokens) }
      for (const e of edits) { try { entries = applyEdit(entries, e, ctx).entries } catch (err) { if (!(err instanceof EditError)) throw err } }
      const edit = { token: tokenId, field, to: String(value), at: now }
      applyEdit(entries, edit, ctx)
      const system = compose(base, [...edits, edit])
      const listing = (x) => JSON.stringify([layout(x.tokens, x.tokens, x.sectionOrder, x.emptySections).map((n) => n.name), x.tokens.map((t) => [t.id, t.heading, !!t.colStart])]) // as listed, so the same order saved another way is no change
      if (listing(system) === listing(current)) return { system: current, tokenId, edit: null, from: '', affects: 0 }
      return { system, tokenId, edit, from: '', before: current, affects: 0 }
    }
    const group = field === 'group', section = field === 'section'
    const token = current.tokens.find((t) => (group ? inGroup(t, tokenId) : section ? t.heading === tokenId : t.id === tokenId))
    if (!token) throw new EditError(`That ${group ? 'group' : section ? 'section' : 'token'} no longer exists. Reload the page.`)
    // Replay to get the entries as they are now, then check the new edit against them.
    let entries = base.tokens.map((e) => ({ ...e }))
    const ctx = { css: base.css, themes: themesOf(base.tokens), bases: base.themeBases, sections: sectionsOf(base.tokens) }
    for (const e of edits) { try { entries = applyEdit(entries, e, ctx).entries } catch (err) { if (!(err instanceof EditError)) throw err } }
    const edit = { token: tokenId, field, to: String(value), ...(field === 'value' && theme ? { theme } : {}), ...(field === 'regroup' && inSection ? { heading: String(inSection) } : {}), at: now }
    const showing = edit.theme ? token.themes[edit.theme]?.input ?? token.input : token.input
    // A broken field already reads as the link it asks for, so choosing that same text is still a change: it connects it.
    const works = (edit.theme ? token.themes[edit.theme]?.status ?? token.status : token.status) !== 'broken'
    const from = field === 'value' ? showing : field === 'move' ? token.heading : field === 'regroup' ? token.group : section ? tokenId : base.css ? tokenId : tokenId.split('.').at(-1)
    const same = field === 'value' ? works && edit.to.trim() === showing : edit.to.trim() === from && !(field === 'regroup' && edit.heading && edit.heading !== token.heading)
    if (same) return { system: current, tokenId, edit: null, from, affects: 0 }
    const done = applyEdit(entries, edit, ctx)
    let system = compose(base, [...edits, edit])
    // A token moved to another group or section is listed last there, or in number order, beside its new group mates.
    if (field === 'move' || field === 'regroup') {
      const place = placeAfterMove(system, tokenId)
      if (place) { edit.place = place; system = compose(base, [...edits, edit]) }
    }
    return { system, tokenId: done.id, edit, from, before: current, affects: affected(current, system, (t) => (group ? inGroup(t, tokenId) : !section && t.id === tokenId)) }
  }
  // A system that is a working copy keeps its truth in its files, so saving and undo work differently.
  const repo = repoSystems({ root, readImport, dataDir, addToLog, readLog })
  const isRepo = (id) => ids().includes(id) && !!readImport(id).repo
  const local = {
    dataDir, ids, addToLog, readEdits, readLog: (id) => { known(id); return readLog(id) }, publishedDir, push, deletion, remove, isDeleted,
    preview: (systemId, options) => summary(plan(systemId, options), systemId),
    readImport,
    writeImport: (id, base) => writeSafely(importPath(id), JSON.stringify(base, null, 1)),
    rebuild(id) { const state = readState(id); const system = shown(compose(readImport(id), chain(state.all, state.head)), state); writeData(id, system); return system },
    /** Synchronous on purpose: one save finishes before the next one starts. */
    save(request, now = new Date().toISOString()) {
      const { systemId } = request
      const { base, edits, state } = load(systemId)
      const done = step(base, edits, request, now)
      if (!done.edit) return { system: shown(done.system, state), tokenId: done.tokenId }
      // A new change goes after the head; anything that had been undone stays in the file but is no longer ahead.
      const edit = { ...done.edit, id: newId(), parent: state.head }
      const next = { all: [...state.all, edit], head: edit.id, tip: edit.id }
      const system = shown(done.system, next)
      writeState(systemId, next)
      writeData(systemId, system)
      addToLog(systemId, changeEntry({ edit, from: done.from, id: done.tokenId, before: done.before, after: system, n: edits.length + 1, auto: request.auto === true }))
      return { system, tokenId: done.tokenId }
    },
    /** Undo the last change, redo it, or go back to how things stood at a log entry. Only the head moves. */
    undo: (systemId, now) => travel(systemId, 'undo', now, (s) => {
      if (!s.head) throw new EditError('Nothing to undo.')
      const last = s.all.find((e) => e.id === s.head)
      return { head: last.parent ?? null, tip: s.tip === s.head ? s.head : s.tip, text: `Undid: ${describe(last)}` }
    }),
    redo: (systemId, now) => travel(systemId, 'redo', now, (s) => {
      const next = s.tip !== s.head ? chain(s.all, s.tip).find((e) => (e.parent ?? null) === s.head) : null
      if (!next) throw new EditError('Nothing to redo.')
      return { head: next.id, tip: s.tip, text: `Redid: ${describe(next)}` }
    }),
    restore: (systemId, index, now) => travel(systemId, 'restore', now, (s) => {
      const entry = readLog(systemId)[index]
      if (!entry) throw new EditError('That log entry no longer exists. Reload the page.')
      // Entries from before undo existed ran in a line, so their count says which edit was last.
      const head = entry.head !== undefined ? entry.head : entry.n ? s.all[entry.n - 1]?.id : null
      if (head === undefined || (head && !s.all.some((e) => e.id === head))) throw new EditError('This entry can’t be restored: the edits it needs are not there.')
      if (head === s.head) throw new EditError('It is already like that.')
      // Redo can bring back where it was only if that is further along the same line.
      const ahead = s.head ? chain(s.all, s.head).some((e) => e.id === head) : false
      return { head, tip: ahead ? s.head : head, text: `Restored to: ${entry.text}` }
    }),
    /** What a list of changes would do, one after another, if each were saved. Writes nothing. */
    check(systemId, requests, now = new Date().toISOString()) {
      const { base, edits } = load(systemId)
      let soFar = edits
      return requests.map((request) => {
        try {
          const done = step(base, soFar, { ...request, systemId }, now)
          if (done.edit) soFar = [...soFar, done.edit]
          return { ok: true, from: done.from, unchanged: !done.edit, affects: done.affects }
        } catch (e) {
          if (!(e instanceof EditError)) throw e
          return { ok: false, error: e.message }
        }
      })
    },
  }
  const notRepo = () => { throw new EditError('This system is a working copy: use Commit and push.') }
  return {
    ...local, repo, isRepo, writeData,
    preview: (id, options) => (isRepo(id) ? notRepo() : local.preview(id, options)),
    push: (id, ...rest) => (isRepo(id) ? notRepo() : local.push(id, ...rest)),
    rebuild: (id) => (isRepo(id) ? repo.sync(id).system : local.rebuild(id)),
    save: (request, now) => (isRepo(request.systemId) ? repo.save(request, now) : local.save(request, now)),
    check: (id, requests, now) => (isRepo(id) ? repo.check(id, requests, now) : local.check(id, requests, now)),
    undo: (id, now) => (isRepo(id) ? repo.travel(id, 'undo', undefined, now) : local.undo(id, now)),
    redo: (id, now) => (isRepo(id) ? repo.travel(id, 'redo', undefined, now) : local.redo(id, now)),
    restore: (id, index, now) => (isRepo(id) ? repo.travel(id, 'restore', index, now) : local.restore(id, index, now)),
  }
}
