// A system's icon library. Icons are SVG files. For a working copy, the library is a folder already inside the repository
// (it ships with the repository, nothing is copied). For any other system the files are kept in data/systems/<id>/icons/
// and are written into the pushed folder as icons/<name>.svg with an icons/icons.json index, the usual way to ship plain icons.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, realpathSync } from 'node:fs'
import { join, relative, sep, basename } from 'node:path'
import { EditError } from './edits.mjs'

export const MAX_ICONS = 3000, MAX_SVG = 100_000
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'coverage', '.storybook-static'])

/** The SVG as safe text, or null when it isn't a plain SVG: scripts, event handlers, foreign content and outside links are removed. */
export function cleanSvg(text) {
  let s = String(text ?? '').replace(/^﻿/, '').trim()
  if (s.length > MAX_SVG) return null
  s = s.replace(/<\?xml[\s\S]*?\?>/g, '').replace(/<!DOCTYPE[\s\S]*?>/gi, '').replace(/<!--[\s\S]*?-->/g, '').trim()
  if (!/^<svg[\s>]/i.test(s) || !/<\/svg>\s*$/i.test(s) && !/\/>\s*$/.test(s)) return null
  s = s.replace(/<(script|foreignObject|iframe|object|embed|style)\b[\s\S]*?<\/\1\s*>/gi, '').replace(/<(script|foreignObject|iframe|object|embed)\b[^>]*\/>/gi, '')
  s = s.replace(/\s(on\w+)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
  s = s.replace(/\s(?:xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '')
  return s
}

export const iconName = (file) => basename(String(file)).replace(/\.svg$/i, '').replace(/[^\w.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80)

const dirOf = (root, id) => join(root, 'data/systems', id, 'icons')
const sysDir = (root, id) => join(root, 'data/systems', id)
const safeId = (id) => { if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) throw new EditError('That system doesn’t exist.') }

function readJson(p) { try { return JSON.parse(readFileSync(p, 'utf8')) } catch { return null } }

/** The svg files directly inside `dir`, as { name, svg } (cleaned; unreadable or unsafe files are skipped). */
function readFolder(dir) {
  const out = []
  let names = []
  try { names = readdirSync(dir).filter((f) => /\.svg$/i.test(f)).sort() } catch { return out }
  const seen = new Set()
  for (const f of names.slice(0, MAX_ICONS)) {
    let svg
    try { if (statSync(join(dir, f)).size > MAX_SVG) continue; svg = cleanSvg(readFileSync(join(dir, f), 'utf8')) } catch { continue }
    const name = iconName(f)
    if (svg && name && !seen.has(name)) { seen.add(name); out.push({ name, svg }) }
  }
  return out
}

/** Folders of the working copy that hold several svg files, most first: { dir (relative), count }. */
export function scanForIcons(repoDir) {
  const found = []
  const walk = (dir, depth) => {
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    const count = entries.filter((e) => e.isFile() && /\.svg$/i.test(e.name)).length
    if (count >= 5) found.push({ dir: relative(repoDir, dir) || '.', count })
    if (depth < 7) for (const e of entries) if (e.isDirectory() && !SKIP.has(e.name) && !e.name.startsWith('.')) walk(join(dir, e.name), depth + 1)
  }
  walk(repoDir, 0)
  return found.sort((a, b) => b.count - a.count).slice(0, 12)
}

/** { library: { name, source: 'repo'|'files', dir? } | null, icons: [{ name, svg }] } */
export function readIcons({ root, id, repoDir = null }) {
  safeId(id)
  const lib = readJson(join(sysDir(root, id), 'icons.json'))
  if (!lib) return { library: null, icons: [] }
  if (lib.source === 'repo') {
    if (!repoDir) return { library: lib, icons: [] }
    const dir = join(repoDir, lib.dir)
    return { library: lib, icons: readFolder(dir) }
  }
  return { library: lib, icons: readFolder(dirOf(root, id)) }
}

export const SHIPS = ['files', 'sprite', 'both', 'link']

/** A link to a hosted library: https only. */
function cleanLink(link) {
  try { const u = new URL(String(link)); if (u.protocol === 'https:' && String(link).length <= 300) return u.href } catch {}
  throw new EditError('Enter the link as a full https address, such as https://unpkg.com/your-icons.')
}

/** Keep these files (adding to what is there). `files` is [{ name, text }]. `ship` is how the library goes out with the system. */
export function saveFiles({ root, id, files, library, ship = 'files', link }) {
  if (!SHIPS.includes(ship)) throw new EditError('Choose how the icons are sent out.')
  const href = ship === 'link' ? cleanLink(link) : null
  safeId(id)
  if (!Array.isArray(files) || !files.length) throw new EditError('Choose some SVG files.')
  const dir = dirOf(root, id)
  mkdirSync(dir, { recursive: true })
  let kept = 0, skipped = 0
  const have = new Set(readdirSync(dir))
  for (const f of files.slice(0, MAX_ICONS)) {
    const svg = cleanSvg(f?.text), name = iconName(f?.name)
    if (!svg || !name || !/\.svg$/i.test(String(f?.name ?? ''))) { skipped++; continue }
    writeFileSync(join(dir, `${name}.svg`), svg); have.add(`${name}.svg`); kept++
  }
  if (!kept) throw new EditError(`None of those files could be used as icons (${skipped} skipped). They need to be plain SVG files.`)
  rmSync(join(sysDir(root, id), 'icons.none'), { force: true })
  writeFileSync(join(sysDir(root, id), 'icons.json'), JSON.stringify({ name: String(library || 'Icons').slice(0, 80), source: 'files', ship, ...(href ? { link: href } : {}), at: new Date().toISOString() }))
  return { kept, skipped }
}

/** Use a folder of the working copy as the library. It stays where it is; it ships with the repository. */
export function useRepoFolder({ root, id, repoDir, dir, library }) {
  safeId(id)
  const abs = join(repoDir, String(dir ?? ''))
  let real
  try { real = realpathSync(abs) } catch { throw new EditError('That folder isn’t there.') }
  const base = realpathSync(repoDir)
  if (real !== base && !real.startsWith(base + sep)) throw new EditError('That folder is outside the repository.')
  const rel = relative(base, real) || '.'
  if (!readFolder(real).length) throw new EditError('That folder has no usable SVG files.')
  mkdirSync(sysDir(root, id), { recursive: true })
  writeFileSync(join(sysDir(root, id), 'icons.json'), JSON.stringify({ name: String(library || basename(real) || 'Icons').slice(0, 80), source: 'repo', dir: rel, at: new Date().toISOString() }))
  return { dir: rel }
}

/** A working copy with no library yet: the folder with the most SVG files becomes it. Looked for once; removing the library (or finding none) stops it looking again. */
export function autoLoad({ root, id, repoDir }) {
  safeId(id)
  const sys = sysDir(root, id)
  if (existsSync(join(sys, 'icons.json')) || existsSync(join(sys, 'icons.none'))) return false
  const best = scanForIcons(repoDir)[0]
  mkdirSync(sys, { recursive: true })
  if (!best) { writeFileSync(join(sys, 'icons.none'), ''); return false }
  try { useRepoFolder({ root, id, repoDir, dir: best.dir, library: 'Icons' }); return true } catch { writeFileSync(join(sys, 'icons.none'), ''); return false }
}

export function removeLibrary({ root, id }) {
  safeId(id)
  mkdirSync(sysDir(root, id), { recursive: true })
  writeFileSync(join(sysDir(root, id), 'icons.none'), '')
  rmSync(join(sysDir(root, id), 'icons.json'), { force: true })
  rmSync(dirOf(root, id), { recursive: true, force: true })
}

/** One SVG holding every icon as a <symbol id=name>, used with <use href="icons/sprite.svg#name">. Icons without a viewBox are left out. */
export function sprite(icons) {
  const symbols = [], left = []
  for (const i of icons) {
    const root = i.svg.match(/^<svg\b([^>]*)>/i)?.[1] ?? '', inner = i.svg.replace(/^<svg\b[^>]*>/i, '').replace(/<\/svg>\s*$/i, '')
    const vb = root.match(/\bviewBox\s*=\s*"([^"]+)"/i)?.[1] ?? (() => { const w = root.match(/\bwidth\s*=\s*"(\d+(?:\.\d+)?)/i)?.[1], h = root.match(/\bheight\s*=\s*"(\d+(?:\.\d+)?)/i)?.[1]; return w && h ? `0 0 ${w} ${h}` : null })()
    if (!vb || /\bid\s*=/.test(inner)) { left.push(i.name); continue } // an id inside an icon could clash with another icon's
    symbols.push(`<symbol id="${i.name}" viewBox="${vb}">${inner}</symbol>`)
  }
  return { text: `<svg xmlns="http://www.w3.org/2000/svg" style="display:none">\n${symbols.join('\n')}\n</svg>\n`, count: symbols.length, left }
}

/** What a push writes for the library, by how it ships: icons/<name>.svg, icons/sprite.svg, an icons/icons.json index, or only a link. */
export function iconFiles({ root, id }) {
  const lib = readJson(join(sysDir(root, id), 'icons.json'))
  if (!lib || lib.source !== 'files') return {}
  const icons = readFolder(dirOf(root, id))
  if (!icons.length) return {}
  const ship = lib.ship ?? 'files', files = {}
  if (ship === 'files' || ship === 'both') for (const i of icons) files[`icons/${i.name}.svg`] = `${i.svg}\n`
  const sp = ship === 'sprite' || ship === 'both' ? sprite(icons) : null
  if (sp) files['icons/sprite.svg'] = sp.text
  const index = { name: lib.name, ship, ...(lib.link ? { link: lib.link } : {}), icons: icons.map((i) => ({ name: i.name, ...(ship === 'files' || ship === 'both' ? { file: `${i.name}.svg` } : {}), ...(sp && !sp.left.includes(i.name) ? { sprite: `sprite.svg#${i.name}` } : {}) })) }
  files['icons/icons.json'] = `${JSON.stringify(index, null, 2)}\n`
  return files
}
