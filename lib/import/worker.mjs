// Runs one phase of an import, as its own process, so leaving the screen doesn't interrupt it.
// Usage: node lib/import/worker.mjs <store folder> <job id>
import { readFileSync, writeFileSync, existsSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { jobDir, readJob, saveJob, readDraft, saveDraft, write, testOnly, IMPORTED } from './jobs.mjs'
import { startGate } from './net.mjs'
import { lookAt, captureSite, pageKey, sameSite } from './capture.mjs'
import { parseRepo, checkRepo, captureRepository } from './repo.mjs'
import { writeDigest } from './digest.mjs'
import { extractSource, TRIES } from './extract.mjs'
import { ask, jsonBlock } from './ai.mjs'
import { merge, ownDisputes, allDisputes, matchPrompt, compact, decidePrompt, applyAi, defaultOrder, label } from './combine.mjs'
import { missedColours, indexOf } from './verify.mjs'
import { completePrompt, applyCompletion, solvePrompt, applySolutions } from './complete.mjs'
import { componentsPrompt, checkComponents } from './components.mjs'

const [root, id] = process.argv.slice(2)
const dir = jobDir(root, id), captures = join(dir, 'captures')
const test = testOnly()
const job = readJob(root, id)
job.pid = process.pid

const save = () => { job.heartbeat = Date.now(); saveJob(root, job) }
setInterval(save, 2000).unref()
// If the app stops, the import stops with it (and can be retried).
const parent = Number(process.env.ALCHEMY_PARENT)
if (parent) setInterval(() => { try { process.kill(parent, 0) } catch { try { process.kill(-process.pid, 'SIGKILL') } catch { process.exit(1) } } }, 1000).unref()

/** One line on the progress page. */
function step(key, label_, text) {
  for (const s of job.steps) if (s.state === 'running') s.state = 'done'
  let s = job.steps.find((x) => x.key === key)
  if (!s) { s = { key, label: label_, text }; job.steps.push(s) }
  Object.assign(s, { label: label_, text, state: 'running', note: '', startedAt: Date.now(), updatedAt: Date.now() })
  save()
  return s
}
const note = (s, text) => { if (s.note !== text) { s.note = text; s.updatedAt = Date.now(); save() } }
const finish = (s, text = s.note, state = 'done') => { Object.assign(s, { state, note: text, updatedAt: Date.now() }); save() }
const end = (status, need = null) => { for (const s of job.steps) if (s.state === 'running') s.state = 'done'; Object.assign(job, { status, need }); save() }
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

async function check(gate) {
  const s = step('check', 'Checking your links', 'Opens each link’s first page to confirm it loads.')
  for (const [i, source] of job.sources.entries()) {
    note(s, `Link ${i + 1} of ${job.sources.length}: ${label(source.url)}`)
    try {
      if (source.type === 'repo') {
        const repo = parseRepo(source.url)
        if (!test.repos[`${repo.owner}/${repo.name}`]) await checkRepo(repo)
        delete source.error
        Object.assign(source, { title: `${repo.owner}/${repo.name}`, suggested: 'repo', why: repo.ref ? `Branch or tag: ${repo.ref}.` : 'A public GitHub repository.' })
        continue
      }
      const seen = await lookAt(source.url, gate.port)
      delete source.error
      source.title = seen.title
      source.suggested = seen.variables >= 20 || seen.mentions ? 'system' : 'none'
      source.why = source.suggested === 'system' ? (seen.mentions ? 'It links to pages about a design system or tokens.' : `Its styles define ${seen.variables} named values.`) : 'No sign of a design system on the first page.'
    } catch (e) { source.error = String(e.message).split('\n')[0].slice(0, 300) }
  }
  if (job.sources.every((x) => x.error)) throw new Error(`No link could be read. ${job.sources.map((x) => `${x.url}: ${x.error}`).join(' ')}`)
  finish(s, `${plural(job.sources.filter((x) => !x.error).length, 'link')} can be read`)
  end('needs-you', 'confirm')
}

// The harness's best-practice notes, copied beside the captures because the AI can read nothing else.
// They ship with the app (copies of the harness's notes in design-system-harness/knowledge; update them here when those change).
const KNOWLEDGE = join(import.meta.dirname, 'knowledge')
function giveBestPractice() {
  for (const name of ['token-naming-and-layers.md', 'token-format.md', 'styles.md']) copyFileSync(join(KNOWLEDGE, name), join(captures, `best-practice-${name}`))
}

async function readSource(source, gate) {
  const resultPath = join(dir, `${source.id}-result.json`), dataPath = join(captures, `${source.id}-data.json`)
  if (existsSync(resultPath)) return JSON.parse(readFileSync(resultPath, 'utf8'))
  const name = label(source.url)
  let data, skipped = [], repo = null
  const foundPath = join(dir, `${source.id}-found.json`)
  if (existsSync(dataPath) && existsSync(join(dir, `${source.id}-skipped.json`))) {
    data = JSON.parse(readFileSync(dataPath, 'utf8'))
    skipped = JSON.parse(readFileSync(join(dir, `${source.id}-skipped.json`), 'utf8'))
    if (existsSync(foundPath)) repo = JSON.parse(readFileSync(foundPath, 'utf8'))
  } else if (source.kind === 'repo') {
    const s = step(`collect-${source.id}`, `Downloading the repository: ${name}`, 'Downloads files as text. Runs nothing. Skips files that may hold passwords.')
    const got = await captureRepository({ id: source.id, url: source.url, dir: captures, test: test.repos, onBytes: (n) => note(s, `Downloaded ${(n / 1e6).toFixed(1)} MB`) })
    data = got.data
    skipped = got.skipped
    repo = { files: got.files, read: got.read, groups: got.found }
    write(foundPath, repo)
    write(join(dir, `${source.id}-skipped.json`), skipped)
    finish(s, `${plural(got.files, 'file')} found; ${got.read} read`)
  } else {
    const s = step(`collect-${source.id}`, `Collecting pages: ${name}`, 'Reads pages and records colours, sizes, type and states. Sends nothing.')
    const got = await captureSite({ id: source.id, url: source.url, dir: captures, gatePort: gate.port, delay: test.allow.length ? 0 : 700, onPage: (n, of, url) => note(s, `Read ${n} of ${of} pages found so far: ${new URL(url).pathname}`) })
    data = got.data
    skipped = got.skipped
    write(join(dir, `${source.id}-skipped.json`), skipped)
    finish(s, `${plural(got.pages, 'page')} and ${plural(got.stylesheets, 'stylesheet')} read${skipped.length ? `; ${skipped.length} not read` : ''}`)
  }
  const look = step(`look-${source.id}`, `Looking at what was collected: ${name}`, source.kind === 'repo' ? 'Sorts files and lists named style values for Claude.' : 'Summarises values in use and named style values for Claude.')
  writeDigest(data, captures)
  giveBestPractice()
  finish(look, `${plural(data.variables.length, 'named style value')} found`)

  let s = step(`approach-${source.id}`, `Choosing an approach: ${name}`, 'Claude picks how to read this source: a script, judgement, or both.')
  let current = 0
  const phase = (key, title, text) => { if (s.key !== key) s = step(key, title, text) }
  const morePages = async (urls) => {
    const wanted = urls.filter((u) => typeof u === 'string' && /^https?:/.test(u) && sameSite(u, source.url) && !data.pages.some((p) => pageKey(p.url) === pageKey(u))).slice(0, 10)
    let added = 0
    for (const url of wanted) {
      note(s, `Collecting a page Claude asked for: ${new URL(url).pathname}`)
      try {
        const one = await captureSite({ id: source.id, url, dir: join(dir, 'extra'), gatePort: gate.port, maxPages: 1, delay: 0, statePages: 0 })
        for (const p of one.data.pages) data.pages.push({ ...p, id: `${source.id}-page-${String(data.pages.length + 1).padStart(3, '0')}` })
        added++
      } catch (e) { skipped.push(`${url}: ${e.message}`) }
    }
    writeFileSync(dataPath, JSON.stringify(data))
    writeDigest(data, captures)
    return `${plural(added, 'more page')} collected; the files are updated. Now reply with an alchemy-script or alchemy-result block.`
  }
  const result = await extractSource({
    source, data, cwd: captures, model: job.model, command: test.command, morePages: source.kind === 'repo' ? undefined : morePages,
    saveScript: (n, code) => writeFileSync(join(dir, `${source.id}-script-${n}.js`), code),
    on: (kind, info) => {
      current = info.try
      if (kind === 'running') phase(`run-${source.id}-${current}`, `Running Claude’s script, try ${current} of ${TRIES}: ${name}`, 'Runs in a locked-down page: no internet, no file access.')
      else if (kind === 'checking') phase(`values-${source.id}-${current}`, `Checking values, try ${current} of ${TRIES}: ${name}`, 'Confirms each value appears in the collected pages.')
      else {
        if (current > 1) phase(`improve-${source.id}-${current}`, `Improving the result, try ${current} of ${TRIES}: ${name}`, 'Claude reviews what passed, failed or is missing, then retries or accepts.')
        if (kind === 'reading') note(s, `Reading ${String(info.detail || 'the captures').split('/').pop()}`)
        else if (kind === 'searching') note(s, 'Searching the collected pages')
        else if (kind === 'writing') note(s, 'Writing its reply')
      }
    },
  })
  finish(s, `${plural(result.tokens.length, 'token')} passed the check; ${result.rejected.length} left out`)
  const out = { ...result, pages: data.pages.length, skipped, repo }
  write(resultPath, out)
  return out
}

async function runImport(gate) {
  const chosenSources = job.sources.filter((s) => IMPORTED.includes(s.kind))
  const read = [], unread = job.sources.filter((s) => s.error).map((s) => `${s.url}: ${s.error}`)
  for (const source of chosenSources) {
    delete source.failed
    try { read.push({ ...source, ...(await readSource(source, gate)) }) } catch (e) {
      const why = String(e.message).split('\n')[0].slice(0, 400)
      source.failed = why
      unread.push(`${source.url}: ${why}`)
      const s = job.steps.findLast((x) => x.state === 'running') ?? step(`failed-${source.id}`, `Reading ${label(source.url)}`, '')
      finish(s, why, 'failed')
    }
  }
  if (!read.length) throw new Error(`Nothing could be imported. ${unread.join(' ')}`)
  let matches = [], themeNote = null
  let problems = []
  if (read.length > 1) {
    const s = step('combine', 'Combining the sources', 'Claude matches tokens with the same job. Disagreements are recorded.')
    for (const source of read) write(join(captures, `combine-${source.id}.json`), compact(source))
    try {
      const turn = await ask({ cwd: captures, command: test.command, model: job.model, text: matchPrompt(read), onActivity: (kind, d) => note(s, kind === 'reading' ? `Reading ${String(d || '').split('/').pop()}` : 'Matching tokens') })
      const reply = jsonBlock(turn.reply, 'alchemy-matches')
      if (!reply) throw new Error('Claude gave no list of matches.')
      matches = reply.matches
      themeNote = typeof reply.themes === 'string' && reply.themes.trim() ? reply.themes.slice(0, 400) : null
    } catch (e) {
      // Without matches the sources are only placed side by side. Say so plainly: that isn't combining.
      throw new Error(`The sources couldn’t be combined: ${e.message}`)
    }
  }
  const combined = merge(read, matches)
  if (read.length > 1) finish(job.steps.find((x) => x.key === 'combine'), `${plural(combined.matched, 'token')} matched across sources`)
  // Completion mode: Claude fills what is missing and the app checks it. Notes it settles are never shown.
  let completion = null
  const settled = new Set()
  if (job.complete) {
    const notes = []
    for (const source of read) for (const kind of ['problems', 'gaps']) for (const n of source[kind]) { n.key = `n${notes.length + 1}`; notes.push({ id: n.key, text: n.text }) }
    const s = step('complete', 'Completing the system', 'Claude fills gaps and links tokens from the site and best practice. Every addition is checked.')
    try {
      write(join(captures, 'complete-tokens.json'), compact({ tokens: combined.tokens }))
      const turn = await ask({ cwd: captures, command: test.command, model: job.model, text: completePrompt(read, notes), onActivity: (kind, d) => note(s, kind === 'reading' ? `Reading ${String(d || '').split('/').pop()}` : 'Working out what is missing') })
      const reply = jsonBlock(turn.reply, 'alchemy-complete')
      if (!reply) throw new Error('Claude gave no completion.')
      const indexes = read.map((source) => indexOf(JSON.parse(readFileSync(join(captures, `${source.id}-data.json`), 'utf8'))))
      const done = applyCompletion({ tokens: combined.tokens, reply, indexes, source: 'completed by the import' })
      combined.tokens = done.tokens
      for (const k of done.resolved) settled.add(k)
      completion = { added: done.added, linked: done.linked, settled: done.resolved.length }
      finish(s, `${plural(done.added.length, 'token')} added, ${plural(done.linked.length, 'link')} made`)
    } catch (e) {
      // Completion is a bonus: if it fails the import goes on without it.
      finish(s, `Skipped: ${String(e.message).split('\n')[0].slice(0, 200)}`, 'failed')
    }
  }
  // Components: only from a repository, and only when asked for. Claude lists them; the app keeps what holds up (Change 13).
  let components = [], componentGaps = [], componentProblems = []
  if (job.components) {
    for (const source of read.filter((x) => x.kind === 'repo')) {
      const s = step(`components-${source.id}`, `Finding the components: ${label(source.url)}`, 'Claude reads the component code and lists what each one uses. Every use is checked against the tokens.')
      try {
        write(join(captures, 'complete-tokens.json'), compact({ tokens: combined.tokens }))
        const turn = await ask({ cwd: captures, command: test.command, model: job.model, text: componentsPrompt(source, combined.tokens.length), onActivity: (kind, d) => note(s, kind === 'reading' ? `Reading ${String(d || '').split('/').pop()}` : 'Listing components') })
        const reply = jsonBlock(turn.reply, 'alchemy-components')
        if (!reply) throw new Error('Claude gave no list of components.')
        const data = JSON.parse(readFileSync(join(captures, `${source.id}-data.json`), 'utf8'))
        const got = checkComponents(reply, { tokens: new Set(combined.tokens.map((t) => t.id)), files: data.files ? new Set(data.files.map((f) => f.path)) : null })
        components.push(...got.components.filter((c) => !components.some((x) => x.id === c.id)))
        componentProblems.push(...got.problems)
        componentGaps.push(...got.gaps, ...(got.notImported.length ? [{ text: `${plural(got.notImported.length, 'more component')} not imported (the first import is limited to ${components.length}): ${got.notImported.join(', ')}.`, tokens: [] }] : []))
        finish(s, `${plural(got.components.length, 'component')} found`)
      } catch (e) {
        finish(s, `Skipped: ${String(e.message).split('\n')[0].slice(0, 200)}`, 'failed')
      }
    }
  }
  const prep = step('prepare', 'Preparing the review', 'Gathers tokens, disagreements, gaps and unreadable items.')
  const own = read.flatMap((source) => {
    const unused = []
    const found = ownDisputes(source, JSON.parse(readFileSync(join(captures, `${source.id}-data.json`), 'utf8')), combined.tokens, combined.names, undefined, unused)
    problems.push(...unused.map((n) => (read.length > 1 ? { ...n, text: `${label(source.url)}: ${n.text}` } : n)))
    return found
  })
  const disputes = allDisputes(combined.disputes, own, problems)
  const rename = (source, { key, ...n }) => ({ ...n, text: read.length > 1 ? `${label(source.url)}: ${n.text}` : n.text, tokens: n.tokens.map((t) => combined.names.get(source.id).get(t) ?? t).filter((t) => combined.tokens.some((x) => x.id === t)) })
  let gaps = []
  for (const source of read) {
    problems.push(...source.problems.filter((n) => !settled.has(n.key)).map((n) => rename(source, n)))
    gaps.push(...source.gaps.filter((n) => !settled.has(n.key)).map((n) => rename(source, n)))
    const data = JSON.parse(readFileSync(join(captures, `${source.id}-data.json`), 'utf8'))
    const missed = missedColours(combined.tokens, data)
    if (missed.length && !job.complete) problems.push({ text: `${label(source.url)}: colours in use that no token holds: ${missed.map((m) => `${m.value} (${m.count} elements)`).join(', ')}.`, tokens: [] })
    if (source.rejected.length && !job.complete) problems.push({ text: `${label(source.url)}: ${plural(source.rejected.length, 'proposed token')} left out because the check couldn’t find ${source.rejected.length === 1 ? 'it' : 'them'} in the source. They are missing from this system. The report lists them: add any you need by hand.`, tokens: [] })
    if (source.skipped.length) unread.push(...source.skipped.slice(0, 40))
  }
  // Completion mode: Claude decides each remaining problem and gap itself. Each solution is checked and applied whole or not at all.
  let solved = []
  if (job.complete && (problems.length || gaps.length)) {
    const s = step('solve', 'Solving the problems', 'Claude decides each open problem from the evidence. Every change is checked; ones that fail stay listed.')
    try {
      const list = [...problems.map((n, i) => ({ id: `p${i + 1}`, kind: 'problem', text: n.text, tokens: n.tokens })), ...gaps.map((n, i) => ({ id: `g${i + 1}`, kind: 'gap', text: n.text, tokens: n.tokens }))]
      write(join(captures, 'complete-tokens.json'), compact({ tokens: combined.tokens }))
      const turn = await ask({ cwd: captures, command: test.command, model: job.model, text: solvePrompt(read, list), onActivity: (kind, d) => note(s, kind === 'reading' ? `Reading ${String(d || '').split('/').pop()}` : 'Deciding') })
      const reply = jsonBlock(turn.reply, 'alchemy-solutions')
      if (!reply) throw new Error('Claude gave no solutions.')
      const indexes = read.map((source) => indexOf(JSON.parse(readFileSync(join(captures, `${source.id}-data.json`), 'utf8'))))
      const done = applySolutions({ tokens: combined.tokens, reply, indexes, source: 'completed by the import', held: new Set(disputes.map((d) => d.token)) })
      combined.tokens = done.tokens
      const byId = new Map(list.map((n) => [n.id, n]))
      solved = done.solved.map((x) => ({ ...x, problem: byId.get(x.note).text, tokens: byId.get(x.note).tokens ?? [], kind: byId.get(x.note).kind }))
      const gone = new Set(done.solved.map((x) => x.note))
      problems = problems.filter((_, i) => !gone.has(`p${i + 1}`))
      gaps = gaps.filter((_, i) => !gone.has(`g${i + 1}`))
      finish(s, `${plural(done.solved.length, 'problem')} solved, ${plural(list.length - done.solved.length, 'problem')} left`)
    } catch (e) {
      finish(s, `Skipped: ${String(e.message).split('\n')[0].slice(0, 200)}`, 'failed')
    }
  }
  saveDraft(root, id, {
    sources: read.map((s) => ({ id: s.id, url: s.url, kind: s.kind, pages: s.pages, files: s.repo?.files, read: s.repo?.read, tokenCount: s.tokens.length, method: s.method, tries: s.tries })),
    found: read.filter((s) => s.repo).map((s) => ({ id: s.id, url: s.url, groups: s.repo.groups })),
    tokens: combined.tokens, disputes, order: defaultOrder(read), themeNote, matched: combined.matched,
    questions: read.flatMap((s) => (s.questions ?? []).map((q) => ({ ...q, url: s.url }))).filter((q, i, all) => all.findIndex((x) => x.set === q.set) === i).map((q, i) => ({ ...q, id: `q${i + 1}`, answer: null })),
    problems: [...problems, ...componentProblems], gaps: [...gaps, ...componentGaps], components, unread, completion, solved, rejected: read.flatMap((s) => s.rejected.map((r) => ({ ...r, id: read.length > 1 ? `${label(s.url)} ${r.id}` : r.id }))),
  })
  finish(prep, `${plural(combined.tokens.length, 'token')}, ${plural(disputes.length, 'disputed value')}`)
  if (disputes.length && job.complete) { await decideByAi(); return }
  if (disputes.length) end('needs-you', 'disputes')
  else end('review')
}

async function decideByAi() {
  const draft = readDraft(root, id)
  const pending = draft.disputes.filter((d) => d.choice === null)
  const s = step(`decide-${Date.now()}`, 'Claude is deciding the disputed values', 'Claude picks values found in your sources. Unclear ones stay yours.')
  const turn = await ask({ cwd: captures, command: test.command, model: job.model, text: decidePrompt(draft, pending), onActivity: (kind, d) => note(s, kind === 'reading' ? `Reading ${String(d || '').split('/').pop()}` : 'Writing its decisions') })
  const next = applyAi(draft, jsonBlock(turn.reply, 'alchemy-decisions'))
  saveDraft(root, id, next)
  let left = next.disputes.filter((d) => d.choice === null).length
  // In completion mode nothing is left for the user: the first listed value stands, and the choice says so.
  if (left && job.complete) { next.disputes = next.disputes.map((d) => (d.choice === null ? { ...d, choice: 0, by: 'ai', reason: 'Chosen automatically: the evidence didn’t settle it.', theme: null } : d)); saveDraft(root, id, next); left = 0 }
  finish(s, `${plural(pending.length - left, 'value')} decided; ${left} left for you`)
  if (left) end('needs-you', 'disputes')
  else end('review')
}

let gate
try {
  save()
  if (job.phase === 'decide') await decideByAi()
  else {
    gate = await startGate({ allow: test.allow })
    if (job.phase === 'check') await check(gate)
    else await runImport(gate)
  }
} catch (e) {
  console.error(e)
  const why = String(e.message).split('\n')[0].slice(0, 600)
  const s = job.steps.findLast((x) => x.state === 'running')
  if (s) Object.assign(s, { state: 'failed', note: why })
  if (job.phase === 'decide') Object.assign(job, { status: 'needs-you', need: 'disputes', error: `Claude couldn’t decide: ${why}` })
  else Object.assign(job, { status: 'failed', error: why })
  save()
} finally {
  gate?.close()
}
process.exit(0)
