// The system's own documentation (Change 20, Adam 2026-12-13). Claude writes each page from facts the app can prove about the
// repository, the old text of the page is only a reference, and plain code checks the result: it never names where the system
// was imported from, links to other sites, shows other people's badges or installs things that aren't here.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, renameSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { createHash } from 'node:crypto'
import { block, ask } from '../import/ai.mjs'
import { clean } from '../import/secrets.mjs'
import { publicUrl } from './branch.mjs'

const MAX = { packages: 25, reference: 24000 }
const BUILTIN = new Set(['install', 'i', 'add', 'remove', 'test', 'start', 'init', 'ci', 'publish', 'pack', 'exec', 'dlx', 'workspace', 'workspaces', 'run', 'create', 'link', 'up', 'update', 'upgrade', 'why', 'info', 'config', 'cache', 'audit', 'outdated', 'version', 'help', 'dev', 'build'])
// A repository called one of these says nothing about where a system came from, and the word appears in any page.
const GENERIC = new Set(['design', 'system', 'design-system', 'designsystem', 'ui', 'components', 'component', 'core', 'styles', 'tokens', 'web', 'app', 'kit', 'library', 'lib', 'docs', 'website', 'frontend'])
const INSTALL = /\b(?:npm i(?:nstall)?|yarn add|pnpm (?:add|i(?:nstall)?))\b([^\n`]*)/g
const json = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')) } catch { return null } }
const tracked = (dir) => execFileSync('git', ['-C', dir, 'ls-files', '-z'], { maxBuffer: 5e7 }).toString().split('\0').filter(Boolean)
const hostsOf = (text) => [...String(text).matchAll(/https?:\/\/([^\s/)>"'\]]+)/g)].map((m) => m[1].toLowerCase().replace(/^www\./, ''))

/** What the app can prove about the repository. Nothing here comes from the old documentation. */
export function factsOf(dir, { name, link, components = [] }) {
  const files = tracked(dir)
  const root = json(join(dir, 'package.json')) ?? {}
  const packages = files.filter((f) => /(^|\/)package\.json$/.test(f) && f !== 'package.json' && f.split('/').length <= 4 && !/node_modules|\/(test|tests|examples?|fixtures?)\//.test(f))
    .slice(0, 80).map((f) => ({ folder: dirname(f), pkg: json(join(dir, f)) })).filter((p) => p.pkg?.name)
    .map(({ folder, pkg }) => ({ folder, name: pkg.name, private: pkg.private === true, description: pkg.description ?? '', scripts: Object.keys(pkg.scripts ?? {}), hasReadme: files.some((f) => f.toLowerCase() === `${folder}/readme.md`) }))
  const rootFolders = [...new Set(files.filter((f) => f.includes('/')).map((f) => f.split('/')[0]))].filter((f) => !f.startsWith('.')).sort()
  return {
    name, repositoryLink: link ?? null,
    root: { packageName: root.name ?? null, private: root.private === true, workspaces: root.workspaces ?? null, scripts: root.scripts ?? {}, license: root.license ?? null, engines: root.engines ?? null, packageManager: root.packageManager ?? null },
    licenseFile: files.find((f) => /^licen[cs]e(\.\w+)?$/i.test(f)) ?? null,
    lockfile: ['yarn.lock', 'package-lock.json', 'pnpm-lock.yaml'].find((f) => files.includes(f)) ?? null,
    folders: rootFolders, packages, components: components.map((c) => ({ name: c.name, purpose: c.purpose })).slice(0, 80),
    hasStorybook: files.some((f) => /(^|\/)\.storybook\//.test(f)),
  }
}

/** The pages to write from scratch: root README, CONTRIBUTING and other root pages, and each package's README. */
export function targetsOf(dir) {
  const files = tracked(dir)
  const rootDocs = files.filter((f) => !f.includes('/') && /\.(md|markdown)$/i.test(f) && !/^(licen[cs]e|changelog|security|code_of_conduct)/i.test(f))
  if (!rootDocs.some((f) => /^readme\.md$/i.test(f))) rootDocs.unshift('README.md')
  const pk = files.filter((f) => /^packages\/[^/]+(\/[^/]+)?\/readme\.md$/i.test(f)).sort().slice(0, MAX.packages)
  return [...rootDocs.map((path) => ({ path, kind: /^readme/i.test(path) ? 'readme' : /^contributing/i.test(path) ? 'contributing' : /^(claude|agents)\.md$/i.test(path) ? 'agent' : 'page' })), ...pk.map((path) => ({ path, kind: 'package' }))]
}

/** Plain checks on a page. Returns what is wrong; an empty list means it holds. */
export function checkDoc(text, { link, terms = [], packageNames = new Set(), scripts = new Set(), own = [] }) {
  const bad = []
  // The system's own name and the repository's own package names are true whatever they contain ("vibe-repo-test-5", "@vibe/core").
  const ok = [...own, ...packageNames].map((x) => String(x).toLowerCase()).filter(Boolean).sort((a, b) => b.length - a.length)
  let lower = text.toLowerCase()
  for (const o of ok) lower = lower.split(o).join(' ')
  if (/!\[[^\]]*\]\(\s*https?:/i.test(text) || /<img[^>]+src\s*=\s*["']?https?:/i.test(text)) bad.push('It shows an image from another site. Use no images, or only files in the repository.')
  for (const m of text.matchAll(/https?:\/\/[^\s)>"'\]]+/g)) {
    const url = m[0].replace(/[.,;]+$/, '')
    if (!link || !(url === link || url.startsWith(`${link}/`) || url.startsWith(`${link}#`) || url.startsWith(`${link}.git`))) bad.push(`It links to another site: ${url}. Link only to the repository itself.`)
  }
  for (const t of terms) if (t && new RegExp(`(^|[^a-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(lower)) bad.push(`It mentions "${t}", which names where the system came from. Remove it.`)
  for (const m of text.matchAll(INSTALL)) for (const w of m[1].trim().split(/\s+/)) {
    const pkg = w.replace(/[`'",;]+$/, '')
    if (!pkg || pkg.startsWith('-') || pkg.startsWith('#') || pkg.startsWith('$') || pkg.startsWith('<')) continue
    if (pkg.startsWith('github:') && link && pkg.startsWith(`github:${link.replace('https://github.com/', '')}`)) continue
    if (!packageNames.has(pkg)) bad.push(`The install command names "${pkg}", which isn't a package in this repository.`)
  }
  for (const m of text.matchAll(/\b(?:npm run|yarn|pnpm(?: run)?) ([\w:.-]+)/g)) {
    const s = m[1]
    if (!scripts.has(s) && !(BUILTIN.has(s) && !/ run /.test(m[0]) && !m[0].startsWith('npm run'))) bad.push(`It runs "${m[0]}", but no script "${s}" exists.`)
  }
  // An example that imports a package by its name only works if that package is published to a registry, which Alchemy can't promise.
  for (const m of text.matchAll(/(?:\bfrom\s+|\bimport\s+|\brequire\(\s*)["']([^"']+)["']/g)) {
    const spec = m[1]
    if ([...packageNames].some((n) => spec === n || spec.startsWith(`${n}/`))) bad.push(`The example imports "${spec}" by package name. This repository isn't published, so refer to the folder instead, or leave the example out.`)
  }
  if (/\d+(\.\d+)?k?\s*(downloads|stars)|downloads\/(month|week)|shields\.io|bundlephobia|img\.shields/i.test(text)) bad.push('It shows download, version or star counts or badges. Remove them.')
  if (/\b(imported from|forked from|originally (?:from|created|built)|based on the (?:original|upstream)|upstream|this copy|was edited with)\b/i.test(text)) bad.push('It says where the system came from. Remove that sentence.')
  return [...new Set(bad)].slice(0, 12)
}

const GUIDE = {
  readme: 'the main README: what the system is in two sentences, what is in it (tokens, components, packages), how to get it and set it up, how to run the preview if there is a Storybook, how to contribute (point to CONTRIBUTING.md if that page exists), and the licence.',
  contributing: 'a contributing guide: how to set up the repository, the scripts that exist for checking and testing, how to work on a change (a branch and a pull request), and the licence. Keep only practices the repository shows.',
  package: 'the README of one package in the repository: what it is (from its description and folder), how to build and test it with its own scripts, and that it is part of this repository. Do not tell people to install it by its package name.',
  agent: 'guidance for an AI assistant working in this repository: how it is laid out, which scripts build, test and check it, and what a change should include. Only what the repository shows; no rules of any other organisation.',
  page: 'a documentation page for this repository. Keep it short and true.',
}

export function docPrompt({ name, path, kind, hasReference }) {
  return `You write the documentation page \`${path}\` for the design system "${name}".

Files in this folder: facts.json (what is known to be true about the repository, as computed by the app)${hasReference ? ' and reference.md (the previous text of this page)' : ''}.

The page is ${GUIDE[kind] ?? GUIDE.page}

Rules, all checked by a program afterwards:
- Call the system "${name}" everywhere. Never write the name or address of any other project, company, product or site.
- State only what facts.json confirms. ${hasReference ? 'reference.md is a source of structure and wording only: keep a statement from it only if facts.json confirms it, and drop everything else. ' : ''}Never write download counts, versions, star counts, badges, logos, hosted documentation or playground links, or that the system is published to npm.
- The only web address you may use is repositoryLink in facts.json, and only if it is not null. If it is null, do not give any address; say to clone the repository.
- Get started: from the repository root, use the package manager named in facts.json (or npm if none) and the scripts listed there. Never invent a script. Do not tell people to install a package by name from a registry. If the repository is one public package at its root, "npm install github:owner/name" using repositoryLink is allowed; otherwise say clone, install and build.
- Do not show code that imports a package by its package name (for example import "@scope/pkg"): that only works if the package is published, which is not known. Describe where the code lives in the repository instead.
- Never describe where the system came from, that it was imported, copied, forked or modified, or who made the original. The licence section says only "See ${'`'}${'LICENSE'}${'`'}" (the real file name is licenseFile; if null, omit the section).
- Do not state counts (of tokens, components or files): they go out of date. Describe what is there, not how many.
- Plain, direct writing. No marketing language. Markdown only; no images.

Reply with exactly one block and nothing else:
\`\`\`alchemy-doc
(the full Markdown of the page)
\`\`\``
}

const sha = (t) => createHash('sha1').update(t).digest('hex')
/** What a page depends on. A page is rewritten only when this changes, so token edits never cost a call. */
export const pageHash = (page, facts) => sha(JSON.stringify(page.kind === 'package'
  ? { v: 1, name: facts.name, link: facts.repositoryLink, pkg: facts.packages.find((p) => p.folder === dirname(page.path)) ?? null, root: facts.root.packageName, license: facts.licenseFile }
  : { v: 1, ...facts, components: facts.components.map((c) => c.name) }))
export const hashesPath = (root, id) => join(root, 'raw/repos', id, 'docs-hashes.json')
const readHashes = (root, id) => json(hashesPath(root, id)) ?? {}
const readFileHash = (dir, path) => { try { return sha(readFileSync(join(dir, path), 'utf8')) } catch { return null } }

export const cachePath = (root, id) => join(root, 'raw/repos', id, 'docs.json')
const STALE = 30 * 60 * 1000
export function readCache(root, id) {
  try {
    const c = JSON.parse(readFileSync(cachePath(root, id), 'utf8'))
    if (c.state === 'running' && Date.now() - Date.parse(c.at) > STALE) return { ...c, state: 'failed', error: 'It stopped before it finished.' }
    return c
  } catch (e) { if (e.code === 'ENOENT') return null; throw e }
}
const save = (root, id, c) => { const p = cachePath(root, id); mkdirSync(dirname(p), { recursive: true }); writeFileSync(`${p}.tmp`, JSON.stringify(c)); renameSync(`${p}.tmp`, p) }

/** Terms that would give the origin away: its owner and name, and every site the old pages linked to (unless they are the system's own). */
export function originTerms({ source, name, link, references }) {
  const terms = new Set()
  const m = /github\.com[/:]([^/]+)\/([^/.]+)/i.exec(source ?? '')
  const own = /github\.com\/([^/]+)\/([^/]+)/i.exec(link ?? '')
  if (m) {
    const [, owner, repo] = m
    if (owner.length > 2 && owner.toLowerCase() !== own?.[1].toLowerCase()) terms.add(owner.toLowerCase())
    if (repo.length > 2 && !GENERIC.has(repo.toLowerCase()) && repo.toLowerCase() !== name.toLowerCase() && repo.toLowerCase() !== own?.[2].toLowerCase()) terms.add(repo.toLowerCase())
  }
  for (const h of references.flatMap(hostsOf)) if (h !== 'github.com' && !h.endsWith('githubusercontent.com') && h !== own?.[0]) terms.add(h)
  return [...terms]
}

/**
 * Write each page, check it, ask again once with what failed, and write it only if it holds. Pages that could not be made true are
 * left as they were and listed. Writes the cache as it goes so the screen can follow.
 */
/** Keep code base: the pages that exist are the developers' own. Record them as they are, so only pages whose facts change later are rewritten. */
export function baselineDocs({ root, id, dir, name, link, components }) {
  const facts = factsOf(dir, { name, link, components }), hashes = {}
  for (const p of targetsOf(dir)) hashes[p.path] = { facts: pageHash(p, facts), file: readFileHash(dir, p.path) }
  mkdirSync(dirname(hashesPath(root, id)), { recursive: true }); writeFileSync(hashesPath(root, id), JSON.stringify(hashes))
  return Object.keys(hashes).length
}

export async function rewriteDocs({ root, id, dir, name, source, link, components, model = 'sonnet', command, askClaude = ask, force = false }) {
  if (readCache(root, id)?.state === 'running') return
  let facts, hashes, all, pages
  const handEdited = []
  try {
    facts = factsOf(dir, { name, link, components })
    hashes = readHashes(root, id)
    // Which pages need writing: never written, or their facts changed. A page edited by hand since is left alone (unless forced).
    all = targetsOf(dir)
    pages = all.filter((p) => {
      const h = hashes[p.path], ph = pageHash(p, facts)
      if (!force && h && h.facts === ph) return false
      if (!force && h && h.file !== readFileHash(dir, p.path)) { handEdited.push(p.path); return false }
      return true
    })
  } catch { return { upToDate: true, handEdited } } // the folder is gone or unreadable: nothing to write
  if (!pages.length) return { upToDate: true, handEdited }
  const progress = { state: 'running', at: new Date().toISOString(), total: pages.length, done: 0, written: [], failed: [], handEdited }
  save(root, id, progress)
  try {
    const work = join(root, 'raw/repos', id, 'docs-work')
    const references = pages.map((p) => { try { return readFileSync(join(dir, p.path), 'utf8') } catch { return '' } })
    const terms = originTerms({ source, name, link, references })
    const ctx = { link, terms, own: [name, link?.split('/').at(-1)], packageNames: new Set(facts.packages.map((p) => p.name).concat(facts.root.packageName ?? [])), scripts: new Set([...Object.keys(facts.root.scripts), ...facts.packages.flatMap((p) => p.scripts)]) }
    for (const [i, page] of pages.entries()) {
      rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true })
      const pageFacts = page.kind === 'package' ? { ...facts, thisPackage: facts.packages.find((p) => p.folder === dirname(page.path)) ?? null } : facts
      writeFileSync(join(work, 'facts.json'), JSON.stringify(pageFacts, null, 1))
      const ref = clean(references[i].slice(0, MAX.reference), page.path).text
      if (ref) writeFileSync(join(work, 'reference.md'), ref)
      let problems = [], text = null
      for (let attempt = 0; attempt < 2; attempt++) {
        const extra = attempt ? `\n\nYour previous version was rejected:\n${problems.map((p) => `- ${p}`).join('\n')}\nWrite the page again without these problems.` : ''
        const turn = await askClaude({ cwd: work, command, model, text: docPrompt({ name, path: page.path, kind: page.kind, hasReference: !!ref }) + extra })
        text = block(turn.reply, 'alchemy-doc')
        problems = text === null ? ['The reply had no page.'] : text.trim().length < 40 ? ['The page was empty.'] : checkDoc(text, ctx)
        if (!problems.length) break
      }
      if (problems.length) progress.failed.push({ path: page.path, problems })
      else {
        const to = join(dir, page.path); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, `${text.trim()}\n`); progress.written.push(page.path)
        // A page that is new to git is marked as an addition, so Changes lists it and Commit and push includes it.
        try { execFileSync('git', ['-C', dir, 'add', '-N', '--', page.path], { stdio: 'ignore' }) } catch {}
        hashes[page.path] = { facts: pageHash(page, facts), file: readFileHash(dir, page.path) }
        mkdirSync(dirname(hashesPath(root, id)), { recursive: true }); writeFileSync(hashesPath(root, id), JSON.stringify(hashes))
      }
      progress.done = i + 1
      save(root, id, progress)
    }
    // Every other page is only checked, not rewritten (Vibe has hundreds): the ones that still say something false are listed.
    const rest = tracked(dir).filter((f) => /\.(md|mdx)$/i.test(f) && !all.some((p) => p.path === f) && !/(^|\/)(licen[cs]e|changelog|node_modules)/i.test(f)).slice(0, 400)
    const stale = []
    for (const f of rest) {
      try { if (statSync(join(dir, f)).size > 300000) continue } catch { continue }
      const t = readFileSync(join(dir, f), 'utf8')
      const lower = t.toLowerCase()
      if (ctx.terms.some((x) => lower.includes(x)) || checkDoc(t, { ...ctx, packageNames: new Set(), scripts: new Set([...ctx.scripts, ...BUILTIN]) }).some((p) => /another site|came from|counts or badges/.test(p))) stale.push(f)
    }
    save(root, id, { ...progress, state: 'done', at: new Date().toISOString(), kept: rest.length - stale.length, stale })
  } catch (e) {
    save(root, id, { ...progress, state: 'failed', error: String(e.message).split('\n')[0].slice(0, 300) })
  } finally { rmSync(join(root, 'raw/repos', id, 'docs-work'), { recursive: true, force: true }) }
}
