// Imports as files: raw/imports/<id>/ holds the job, its captures, scripts and draft. raw/ is not in git.
// While a job runs, only its worker process writes job.json. This file must not load the browser.
import { autoFix } from '../autofix.mjs'
import { completionText, solvedText } from './complete.mjs'
import { readFileSync, writeFileSync, renameSync, mkdirSync, readdirSync, rmSync, existsSync, openSync, closeSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { checkLink, Refused } from './net.mjs'
import { parseRepo } from './repo.mjs'
import { decide as decideDraft, DecisionError, orderable, chosen, label, slotNames, outdated, OUTDATED } from './combine.mjs'
import { build } from '../model.mjs'
import { storeAt } from '../store.mjs'
import { PORT } from '../guard.mjs'

export class ImportError extends Error { constructor(message, field) { super(message); this.field = field } }
export const MAX_LINKS = 8
export const IMPORTED = ['system', 'none', 'repo']
const ID = /^[0-9a-f]{12}$/
const STALE_MS = 30000

export const jobDir = (root, id) => { if (!ID.test(id)) throw new ImportError('That import doesn’t exist.'); return join(root, 'raw/imports', id) }
export function write(path, value) {
  writeFileSync(`${path}.tmp`, JSON.stringify(value, null, 1))
  renameSync(`${path}.tmp`, path)
}
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))
export const readJob = (root, id) => { try { return readJson(join(jobDir(root, id), 'job.json')) } catch (e) { if (e.code === 'ENOENT') throw new ImportError('That import doesn’t exist.'); throw e } }
export const saveJob = (root, job) => write(join(jobDir(root, job.id), 'job.json'), job)
export const readDraft = (root, id) => readJson(join(jobDir(root, id), 'draft.json'))
export const saveDraft = (root, id, draft) => write(join(jobDir(root, id), 'draft.json'), draft)

const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
/** A job that says it is running but has no live worker was stopped, usually with the app. */
function live(job, now = Date.now()) {
  if (job.status !== 'running') return job
  if (job.pid && alive(job.pid) && now - job.heartbeat < STALE_MS) return job
  return { ...job, status: 'stopped', steps: job.steps.map((s) => (s.state === 'running' ? { ...s, state: 'failed', note: 'Stopped before it finished.' } : s)) }
}

export function list(root) {
  let ids = []
  try { ids = readdirSync(join(root, 'raw/imports')).filter((f) => ID.test(f)) } catch {}
  return ids.flatMap((id) => { try { const job = live(readJob(root, id)); return job.status === 'created' ? [] : [job] } catch { return [] } }).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}
export const get = (root, id) => live(readJob(root, id))

const running = (root) => list(root).find((j) => j.status === 'running')
const onlyOne = (root) => { const other = running(root); if (other) throw new ImportError(`“${other.name}” is importing now. One import runs at a time.`) }

/** Test servers (never the user's own, on 3441) may serve pages from this Mac and use a stand-in for the AI. */
export const testOnly = () => (PORT !== 3441
  ? { allow: (process.env.ALCHEMY_TEST_SITES ?? '').split(',').filter(Boolean), command: process.env.ALCHEMY_AI || undefined, repos: Object.fromEntries((process.env.ALCHEMY_TEST_REPOS ?? '').split(',').filter(Boolean).map((p) => p.split('='))) }
  : { allow: [], command: undefined, repos: {} })

export function startWorker(root, job, appDir = process.cwd()) {
  const log = openSync(join(jobDir(root, job.id), 'worker.log'), 'a')
  const env = Object.fromEntries(['HOME', 'PATH', 'USER', 'ALCHEMY_PORT', 'ALCHEMY_TEST_SITES', 'ALCHEMY_TEST_REPOS', 'ALCHEMY_AI', 'PLAYWRIGHT_BROWSERS_PATH', 'ELECTRON_RUN_AS_NODE'].filter((k) => process.env[k]).map((k) => [k, process.env[k]]))
  // Its own process group, so Cancel can stop the browser and Claude Code with it.
  const child = spawn(process.execPath, [join(/*turbopackIgnore: true*/ appDir, 'lib/import/worker.mjs'), root, job.id], { detached: true, stdio: ['ignore', log, log], env: { ...env, ALCHEMY_PARENT: String(process.pid) } })
  closeSync(log)
  child.unref()
  return child.pid
}

function begin(root, job, phase, start) {
  const next = { ...job, status: 'running', phase, need: null, error: null, heartbeat: Date.now() }
  // Written once before the worker exists, so its own writes always come after.
  saveJob(root, { ...next, pid: process.pid })
  const pid = start(root, next)
  const now = readJob(root, job.id)
  if (now.status === 'running' && now.pid === process.pid) saveJob(root, { ...now, pid })
  return get(root, job.id)
}

export async function create(root, { name, links, model, complete, components }, { start = startWorker, ...net } = {}) {
  const title = String(name ?? '').trim()
  if (!title || title.length > 60 || /[\u0000-\u001f]/.test(title)) throw new ImportError('Name the system, using up to 60 characters.', 'name')
  const typed = (Array.isArray(links) ? links : []).map((l, field) => ({ link: String(l).trim(), field: `link${field}` })).filter((l) => l.link)
  if (!typed.length) throw new ImportError('Add at least one link.', 'link0')
  if (typed.length > MAX_LINKS) throw new ImportError(`${MAX_LINKS} links is the most for one import. Remove some.`)
  const clean = []
  for (const { link, field } of typed) {
    const repo = parseRepo(link)
    if (repo) {
      const url = `https://github.com/${repo.owner}/${repo.name}${repo.ref ? `/tree/${repo.ref}` : ''}`
      if (!clean.includes(url)) clean.push(url)
      continue
    }
    try { const url = await checkLink(link, { allow: testOnly().allow, ...net }); if (!clean.includes(url)) clean.push(url) } catch (e) {
      if (!(e instanceof Refused)) throw e
      throw new ImportError(`${e.message[0].toUpperCase()}${e.message.slice(1)}.`, field)
    }
  }
  onlyOne(root) // no await between this and the start, so two requests can't both pass
  const id = randomBytes(6).toString('hex')
  mkdirSync(join(jobDir(root, id), 'captures'), { recursive: true })
  const job = { id, name: title, model: ['sonnet', 'opus', 'haiku'].includes(model) ? model : 'sonnet', createdAt: new Date().toISOString(), complete: complete === true, components: components === true, status: 'running', sources: clean.map((url, i) => ({ id: `s${i + 1}`, url, kind: null, ...(parseRepo(url) ? { type: 'repo' } : {}) })), steps: [] }
  return begin(root, job, 'check', start)
}

const must = (job, test, message) => { if (!test) throw new ImportError(message) }

export function confirm(root, id, kinds, { start = startWorker } = {}) {
  const job = get(root, id)
  must(job, job.status === 'needs-you' && job.need === 'confirm', 'This import isn’t waiting for you to check its links.')
  const sources = job.sources.map((s) => ({ ...s, kind: s.error ? null : kinds?.[s.id] }))
  // A repository can only be a repository, and a website only a website.
  must(job, sources.every((s) => s.error || (s.type === 'repo' ? ['repo', 'skip'] : ['system', 'none', 'skip']).includes(s.kind)), 'Say what each link is.')
  must(job, sources.some((s) => IMPORTED.includes(s.kind)), 'At least one link must be imported.')
  onlyOne(root)
  return begin(root, { ...job, sources }, 'run', start)
}

const settled = (draft) => draft.disputes.every((d) => d.choice !== null)

export function decide(root, id, action, { start = startWorker } = {}) {
  const job = get(root, id)
  must(job, (job.status === 'needs-you' && job.need === 'disputes') || job.status === 'review', 'This import has no disputed values to choose now.')
  if (action?.mode === 'ai') {
    must(job, !outdated(readDraft(root, id)), OUTDATED)
    must(job, !settled(readDraft(root, id)), 'Every disputed value already has a choice.')
    onlyOne(root)
    return begin(root, job, 'decide', start)
  }
  let draft
  try { draft = decideDraft(readDraft(root, id), action ?? {}) } catch (e) { if (e instanceof DecisionError) throw new ImportError(e.message); throw e }
  saveDraft(root, id, draft)
  // Naming a screen size doesn't change whether disputes are settled.
  const next = settled(draft) ? { ...job, status: 'review', need: null } : { ...job, status: 'needs-you', need: 'disputes' }
  saveJob(root, next)
  return next
}

export function cancel(root, id) {
  const job = get(root, id)
  must(job, job.status === 'running', 'This import isn’t running.')
  if (job.pid && job.pid !== process.pid) { try { process.kill(-job.pid, 'SIGKILL') } catch {} }
  const stopped = { ...job, status: 'stopped', steps: job.steps.map((s) => (s.state === 'running' ? { ...s, state: 'failed', note: 'Cancelled.' } : s)) }
  saveJob(root, stopped)
  return stopped
}

export function retry(root, id, { start = startWorker } = {}) {
  const job = get(root, id)
  must(job, ['stopped', 'failed'].includes(job.status), 'This import doesn’t need a retry.')
  onlyOne(root)
  return begin(root, job, job.phase, start)
}

export function discard(root, id) {
  const job = get(root, id)
  must(job, job.status !== 'running', 'Cancel the import before discarding it.')
  must(job, job.status !== 'created', 'This import is already a system.')
  rmSync(jobDir(root, id), { recursive: true, force: true })
}

/** What the screens show for disputes and review. */
export function view(root, id) {
  const job = get(root, id)
  if (!existsSync(join(jobDir(root, id), 'draft.json')) || job.status === 'running') return { job, draft: null }
  const draft = readDraft(root, id)
  const tokens = build(chosen(draft))
  const count = (key) => tokens.reduce((a, t) => ({ ...a, [t[key]]: (a[t[key]] ?? 0) + 1 }), {})
  return {
    job,
    draft: {
      disputes: draft.disputes.map(({ options, ...d }) => ({ ...d, orderable: orderable({ options }), options: options.map(({ set, ...o }) => o) })),
      outdated: outdated(draft) ? OUTDATED : null, order: draft.order, themeNote: draft.themeNote, questions: (draft.questions ?? []).map((q) => ({ ...q, name: label(q.url) })),
      sources: draft.sources.map((s) => ({ id: s.id, url: s.url, kind: s.kind, name: label(s.url), pages: s.pages, files: s.files, read: s.read, tokens: s.tokenCount, method: s.method, tries: s.tries })),
      found: (draft.found ?? []).map((f) => ({ ...f, name: label(f.url) })),
      total: tokens.length, types: count('type'), origins: count('origin'), matched: draft.matched, completion: draft.completion ?? null, solved: draft.solved ?? [], components: draft.components ?? [],
      low: tokens.filter((t) => t.confidence === 'low').map((t) => ({ id: t.id, type: t.type, swatch: t.swatch, value: t.value || t.written })),
      broken: tokens.filter((t) => t.status !== 'ok' && t.status !== 'theme-only').map((t) => ({ id: t.id, type: t.type, value: t.written })),
      tokens: tokens.map((t) => ({ id: t.id, type: t.type, value: t.value, written: t.written, swatch: t.swatch, origin: t.origin })),
      problems: draft.problems, gaps: draft.gaps, unread: draft.unread, rejected: draft.rejected,
    },
  }
}

const slug = (text) => text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'system'

/** Turn a reviewed draft into a system. Only now does it join the others. */
/** What a note about a screen size links to: its tokens, and its section (where it can be renamed). */
const screenSize = (tokens, set) => {
  const own = tokens.filter((t) => { const seg = t.id.split('.')[0] === 'sets' ? t.id.split('.')[1] : ''; return seg === set || seg.endsWith(`_${set}`) })
  return { tokens: own.map((t) => t.id).slice(0, 8), ...(own[0] ? { section: `Sizes ${own[0].id.split('.')[1].replace(/_/g, ' ')}` } : {}) }
}

export function createSystem(root, id, now = new Date().toISOString()) {
  const job = get(root, id)
  must(job, job.status === 'review', 'Review the import first.')
  const draft = readDraft(root, id)
  must(job, !outdated(draft), OUTDATED)
  must(job, settled(draft), 'Choose every disputed value first.')
  const store = storeAt(root)
  const used = (name) => store.ids().includes(name) || existsSync(join(root, 'deleted', name)) || existsSync(join(root, 'edits', `${name}.json`)) || existsSync(join(root, 'published', name))
  let systemId = slug(job.name)
  for (let n = 2; used(systemId); n++) systemId = `${slug(job.name)}-${n}`
  const sources = draft.sources.map((s) => label(s.url))
  const choices = draft.disputes.map((d) => ({ text: `Disputed: ${d.token} (${slotNames(d.slots)}). ${d.options.map((o) => `${o.value} (${o.sources.map((s) => label(draft.sources.find((x) => x.id === s).url)).join(', ')}${o.where ? `: ${o.where}` : ''})`).join(' or ')}. Chosen: ${d.options[d.choice].value}, by ${{ you: 'you', ai: 'AI', order: 'source order' }[d.by]}${d.reason ? ` (${d.reason})` : ''}. If the other value is right, change it in the token’s drawer.`, tokens: [d.token] }))
  const run = `Imported from ${job.sources.filter((s) => IMPORTED.includes(s.kind)).length === 1 ? sources[0] : `${draft.sources.length} links`}`
  const made = chosen(draft)
  const base = {
    id: systemId, name: job.name, run, captured: now.slice(0, 10), summary: `${run}: ${sources.join(', ')}.`, css: false,
    tokens: made, components: draft.components ?? [], problems: [...(job.complete ? [] : choices), ...(job.complete ? [] : draft.questions ?? []).filter((q) => !q.answer).map((q) => ({ text: `Unanswered: ${q.text} The screen size was kept as ${q.set}, at low confidence. Check that name against your source.`, ...screenSize(made, q.set) })), ...draft.problems], gaps: draft.gaps,
  }
  store.writeImport(systemId, base)
  // Fixes the import states and the app can make safely are made now, and logged; the rest stay as problems.
  if (draft.completion && (draft.completion.added.length || draft.completion.linked.length)) store.addToLog(systemId, { at: now, kind: 'create', n: 0, text: completionText(draft.completion), tokens: [...draft.completion.added.map((a) => a.id), ...draft.completion.linked.map((l) => l.id)], fixed: [] })
  // In completion mode the decisions made for the user are in the log, not in Problems.
  if (job.complete) {
    const made = [
      ...(draft.solved ?? []).map((x) => ({ text: solvedText(x), tokens: [...x.tokens, ...x.added.map((a) => a.id), ...x.changed], fixed: [{ text: x.problem, tokens: x.tokens }] })),
      ...choices.map((c, i) => ({ text: `Solved by AI: chose ${draft.disputes[i].options[draft.disputes[i].choice].value} for ${draft.disputes[i].token}${draft.disputes[i].reason ? ` (${draft.disputes[i].reason})` : ''}`, tokens: c.tokens, fixed: [{ text: c.text, tokens: c.tokens }] })),
    ]
    for (const m of made) store.addToLog(systemId, { at: now, kind: 'resolve', n: 0, ...m })
  }
  let autoFixed = []
  try { autoFixed = autoFix(store, systemId, now) } catch (e) { console.error(`automatic fixes for ${systemId} stopped: ${e.message}`) }
  const system = store.rebuild(systemId)
  const section = (title, lines) => (lines.length ? `\n## ${title}\n${lines.map((l) => `- ${l}`).join('\n')}\n` : '')
  const report = `# ${job.name}: ${run}\n` +
    section('Sources', draft.sources.map((s) => `${s.url} (${{ system: 'has a design system', none: 'no design system', repo: 'code repository' }[s.kind]}): ${s.kind === 'repo' ? `${s.files} files found, ${s.read} read` : `${s.pages} pages`}, ${s.tokenCount} tokens, by ${s.method === 'script' ? 'a script the AI wrote' : 'AI judgement'}, ${s.tries} ${s.tries === 1 ? 'try' : 'tries'}`)) +
    section('Counts', [`${system.tokens.length} tokens`, `${draft.matched} matched across sources`, `${draft.disputes.length} disputed`]) +
    section('Components', (draft.components ?? []).map((c) => `${c.name}: ${c.uses.length} token uses`)) +
    section('Fixed automatically', autoFixed) +
    section('Completed', draft.completion ? [completionText(draft.completion)] : []) +
    section('Disputed values', choices.map((c) => c.text)) +
    (draft.found ?? []).map((f) => section(`What was found in ${label(f.url)}`, f.groups.map((g) => `${g.label}: ${g.count}. ${g.outcome}. ${g.how}`))).join('') +
    (draft.found?.length ? '\nThe files kept as reference stay with this import in `raw/imports/` on this computer.\n' : '') +
    section('Not read', draft.unread) +
    section('Left out by the check', draft.rejected.map((r) => `${r.id}: ${r.why}`))
  writeFileSync(join(store.dataDir(systemId), 'report.md'), report)
  saveJob(root, { ...job, status: 'created', systemId })
  return { systemId, system: { ...system, id: systemId, report } }
}
