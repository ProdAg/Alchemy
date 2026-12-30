// A public GitHub repository, read as text. The archive is downloaded and read in memory: nothing is unpacked,
// installed or run, and no file from it is ever written under its own name.
import https from 'node:https'
import { gunzipSync } from 'node:zlib'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { checkHost } from './net.mjs'
import { variablesOf } from './capture.mjs'
import { classify, KINDS, READ_ORDER } from './repo-kinds.mjs'
import { clean } from './secrets.mjs'

const HOSTS = ['github.com', 'codeload.github.com']
export const LIMITS = { archive: 150e6, unpacked: 600e6, file: 200e3, text: 14e6, files: 3000, entries: 60000 }
const NOT_FOUND = 'not found, or private: only public GitHub repositories work for now'

/** { owner, name, ref } for https://github.com/owner/name[.git][/tree/ref], or null for any other link. */
export function parseRepo(link) {
  let url
  try { url = new URL(String(link).trim()) } catch { return null }
  if (url.protocol !== 'https:' || url.hostname.replace(/^www\./, '') !== 'github.com') return null
  const m = url.pathname.match(/^\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?(?:\/tree\/([A-Za-z0-9._\/-]{1,200}?))?\/?$/)
  if (!m || ['orgs', 'features', 'topics', 'marketplace', 'sponsors', 'settings', 'collections'].includes(m[1]) || /^\.+$/.test(m[2]) || m[3]?.split('/').some((p) => !p || /^\.+$/.test(p))) return null
  return { owner: m[1], name: m[2], ref: m[3] ?? null }
}
export const archiveUrl = ({ owner, name, ref }) => `https://codeload.github.com/${owner}/${name}/tar.gz/${ref ? ref.split('/').map(encodeURIComponent).join('/') : 'HEAD'}`

/** One request without any sign-in, to GitHub only, connecting to the address that was checked. */
async function request(link, method, { lookup } = {}) {
  const url = new URL(link)
  if (url.protocol !== 'https:' || !HOSTS.includes(url.hostname) || url.port) throw new Error('the download led somewhere other than GitHub')
  const address = await checkHost(url.hostname, 443, lookup ? { lookup } : {})
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method, headers: { 'user-agent': 'alchemy-2' }, lookup: (_h, o, done) => (o?.all ? done(null, [{ address, family: address.includes(':') ? 6 : 4 }]) : done(null, address, address.includes(':') ? 6 : 4)) }, resolve)
    req.setTimeout(60000, () => req.destroy(new Error('GitHub took too long to answer')))
    req.on('error', reject)
    req.end()
  })
}

async function follow(link, method, send = request) {
  for (let hop = 0; hop < 5; hop++) {
    const res = await send(link, method)
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.resume?.(); link = new URL(res.headers.location, link).href; continue }
    return res
  }
  throw new Error('too many redirects')
}

export async function download(link, { send, onBytes = () => {} } = {}) {
  const res = await follow(link, 'GET', send)
  if (res.statusCode === 404) { res.resume?.(); throw new Error(NOT_FOUND) }
  if (res.statusCode !== 200) { res.resume?.(); throw new Error(`GitHub answered with an error (${res.statusCode})`) }
  const parts = []
  let size = 0
  for await (const chunk of res) {
    if ((size += chunk.length) > LIMITS.archive) { res.destroy?.(); throw new Error(`the repository is too large: more than ${LIMITS.archive / 1e6} MB compressed`) }
    parts.push(chunk)
    onBytes(size)
  }
  return Buffer.concat(parts)
}

export async function checkRepo(repo, { send } = {}) {
  const res = await follow(archiveUrl(repo), 'HEAD', send)
  res.resume?.()
  if (res.statusCode === 404) throw new Error(NOT_FOUND)
  if (res.statusCode !== 200) throw new Error(`GitHub answered with an error (${res.statusCode})`)
}

const field = (block, at, length) => block.subarray(at, at + length).toString('utf8').replace(/\0.*$/s, '')

/** Ordinary files only: links, devices and folders are never followed or made. */
export function* readTar(tar) {
  let long = null, pax = {}
  for (let at = 0, count = 0; at + 512 <= tar.length; count++) {
    if (count > LIMITS.entries) throw new Error('the repository holds too many files')
    const head = tar.subarray(at, at + 512)
    if (!head[0]) break
    const type = String.fromCharCode(head[156] || 48)
    const octal = field(head, 124, 12).trim()
    const size = pax.size !== undefined ? Number(pax.size) : parseInt(octal || '0', 8)
    if (!Number.isInteger(size) || size < 0 || at + 512 + size > tar.length) throw new Error('the archive is damaged')
    const body = tar.subarray(at + 512, at + 512 + size)
    at += 512 + Math.ceil(size / 512) * 512
    if (type === 'x') { pax = Object.fromEntries([...body.toString('utf8').matchAll(/\d+ ([^=\n]+)=([^\n]*)\n/g)].map((m) => [m[1], m[2]])); continue }
    if (type === 'g') continue
    if (type === 'L') { long = body.toString('utf8').replace(/\0.*$/s, ''); continue }
    const prefix = field(head, 257, 5) === 'ustar' ? field(head, 345, 155) : ''
    const full = pax.path ?? long ?? (prefix ? `${prefix}/${field(head, 0, 100)}` : field(head, 0, 100))
    long = null; pax = {}
    if (type !== '0' && type !== '7') { if (type === '1' || type === '2') yield { path: strip(full), link: true, size: 0 } ; continue }
    const path = strip(full)
    if (path) yield { path, size, body }
  }
}
// The archive wraps everything in one folder. A path that could climb out is dropped.
const strip = (full) => { const parts = full.split('/').slice(1); return parts.some((p) => p === '..' || p === '.') || full.startsWith('/') ? '' : parts.join('/') }

/** Sorts every file, keeps the text of those worth reading, and records what happened to the rest. */
export function readRepository({ id, url, archive }) {
  const found = [], candidates = []
  let secretsRemoved = []
  for (const entry of readTar(gunzipSync(archive, { maxOutputLength: LIMITS.unpacked }))) {
    if (!entry.path) continue
    if (entry.link) { found.push({ path: entry.path, kind: 'link' }); continue }
    const kind = classify(entry.path)
    const item = { path: entry.path, kind }
    found.push(item)
    if (!KINDS[kind].read) continue
    if (entry.body.subarray(0, 8000).includes(0)) { item.note = 'not text'; continue }
    candidates.push({ item, body: entry.body })
  }
  if (!found.length) throw new Error('the repository is empty')
  candidates.sort((a, b) => READ_ORDER.indexOf(a.item.kind) - READ_ORDER.indexOf(b.item.kind) || a.item.path.split('/').length - b.item.path.split('/').length || a.item.path.localeCompare(b.item.path))
  const files = []
  let total = 0
  for (const { item, body } of candidates) {
    if (files.length >= LIMITS.files || total >= LIMITS.text) { item.note = 'not read: the limit for one repository was reached'; continue }
    let text = body.subarray(0, LIMITS.file).toString('utf8')
    if (body.length > LIMITS.file) item.note = 'only the first part was read: the file is very large'
    const safe = clean(text, item.path)
    text = safe.text
    if (safe.removed) secretsRemoved.push(item.path)
    total += text.length
    const fileId = `${id}-file-${String(files.length + 1).padStart(4, '0')}`
    item.file = fileId
    files.push({ id: fileId, path: item.path, kind: item.kind, text })
  }
  const css = files.filter((f) => /\.(css|scss|sass|less)$/i.test(f.path)).map((f) => ({ id: f.id, url: f.path, text: f.text }))
  const data = { id, url, repo: true, pages: [], css, variables: variablesOf(css), files }
  return { data, found, secretsRemoved }
}

/** What was found, grouped by kind, with what happens to each group (adopt/source-contents.md). */
export function inventory(found) {
  return Object.keys(KINDS).flatMap((kind) => {
    const items = found.filter((f) => f.kind === kind)
    if (!items.length) return []
    const { label, outcome, how } = KINDS[kind]
    return [{ kind, label, outcome, how, count: items.length, examples: items.slice(0, 40).map((i) => (i.note ? `${i.path} (${i.note})` : i.path)) }]
  })
}

/** Downloads, reads and saves one repository. `test` maps "owner/name" to a local archive, on test servers only. */
export async function captureRepository({ id, url, dir, test = {}, onBytes }) {
  const repo = parseRepo(url)
  if (!repo) throw new Error('that is not a GitHub repository link')
  const local = test[`${repo.owner}/${repo.name}`]
  const archive = local ? readFileSync(local) : await download(archiveUrl(repo), { onBytes })
  const got = readRepository({ id, url, archive })
  mkdirSync(join(dir, `${id}-files`), { recursive: true })
  for (const f of got.data.files) writeFileSync(join(dir, `${id}-files`, `${f.id}.txt`), f.text)
  writeFileSync(join(dir, `${id}-data.json`), JSON.stringify(got.data))
  const over = got.found.filter((f) => f.note)
  const skipped = over.slice(0, 30).map((f) => `${url} ${f.path}: ${f.note}`)
  if (over.length > 30) skipped.push(`${url}: ${over.length - 30} more files were not read in full`)
  if (got.secretsRemoved.length) skipped.push(`${url}: things that look like passwords or keys were removed from ${got.secretsRemoved.length} files: ${got.secretsRemoved.slice(0, 10).join(', ')}`)
  return { data: got.data, found: inventory(got.found), skipped, files: got.found.length, read: got.data.files.length }
}
