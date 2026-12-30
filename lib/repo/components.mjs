// Components of a working copy. Claude lists them (name, purpose, files, props, variants) from the code, in the
// same restricted way as the import: reading tools only, a copy of the files. The tokens each one uses are then
// worked out by the app from the style text, so they follow renames and edits and cost no more Claude usage.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync, readFileSync, rmSync, renameSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { classify, KINDS } from '../import/repo-kinds.mjs'
import { clean } from '../import/secrets.mjs'
import { componentsPrompt, checkComponents } from '../import/components.mjs'
import { ask, jsonBlock } from '../import/ai.mjs'
import { readText } from './read.mjs'

const KEEP = ['components', 'styles', 'tokens', 'types', 'stories', 'package']
const LIMITS = { files: 1500, text: 8e6, file: 100e3 }
const STALE = 20 * 60 * 1000

/** A copy of the files Claude needs, with likely secrets removed, in the layout the prompt describes. */
export function prepare(dir, to, tokens) {
  rmSync(to, { recursive: true, force: true })
  mkdirSync(join(to, 's1-files'), { recursive: true })
  const tracked = execFileSync('git', ['-C', dir, 'ls-files', '-z'], { maxBuffer: 5e7 }).toString().split('\0').filter(Boolean)
  const found = [], paths = new Set()
  let total = 0
  for (const path of tracked) {
    const kind = classify(path)
    if (!KEEP.includes(kind) || !KINDS[kind].read || found.length >= LIMITS.files || total >= LIMITS.text) continue
    const text = readText(dir, path)
    if (text === null || text.slice(0, 4000).includes('\0')) continue
    const saved = `s1-file-${String(found.length + 1).padStart(4, '0')}`
    const safe = clean(text.slice(0, LIMITS.file), path).text
    total += safe.length
    writeFileSync(join(to, 's1-files', `${saved}.txt`), safe)
    found.push(`${kind}\t${path}\ts1-files/${saved}.txt`)
    paths.add(path)
  }
  writeFileSync(join(to, 's1-found.txt'), found.join('\n'))
  writeFileSync(join(to, 'complete-tokens.json'), JSON.stringify({ tokens: tokens.map((t) => ({ id: t.id, type: t.type, value: t.written })) }))
  return paths
}

/** Where in a style a token is used: the property's job. */
const WHERE = [[/^(background|fill)/, 'background'], [/^(color|caret-color|text-decoration-color)$/, 'text'], [/^(border|outline)[\w-]*radius|radius/, 'radius'], [/^(border|outline|stroke)/, 'border'],
  [/^(padding|margin|gap|row-gap|column-gap|inset|top|left|right|bottom)/, 'spacing'], [/shadow/, 'shadow'], [/^(width|height|min-|max-)/, 'size'], [/^(font|line-height|letter-spacing|text-)/, 'type'], [/^(transition|animation)/, 'motion']]
const whereOf = (prop) => WHERE.find(([re]) => re.test(prop))?.[1] ?? prop

/** The tokens a component's styles use, found in the text of its own files and the style sheets beside them. */
export function usesOf(dir, component, tokenIds, tracked) {
  const files = new Set(component.files)
  for (const f of component.files) for (const t of tracked) if (dirname(t) === dirname(f) && /\.(css|scss)$/.test(t)) files.add(t)
  const uses = [], seen = new Set()
  for (const file of files) {
    const text = readText(dir, file)
    if (text === null) continue
    for (const [, prop, name] of text.matchAll(/([\w-]+)\s*:[^;{}]*?var\(\s*--([\w-]+)/g)) {
      const where = whereOf(prop.toLowerCase())
      if (tokenIds.has(name) && !seen.has(`${name}|${where}`)) { seen.add(`${name}|${where}`); uses.push({ token: name, where }) }
    }
  }
  return uses
}

export const cachePath = (root, id) => join(root, 'raw/repos', id, 'components.json')
export function readCache(root, id) {
  try {
    const c = JSON.parse(readFileSync(cachePath(root, id), 'utf8'))
    // A run that never finished (the app stopped) isn't still running.
    if (c.state === 'running' && Date.now() - Date.parse(c.at) > STALE) return { ...c, state: 'failed', error: 'It stopped before it finished.' }
    return c
  } catch (e) { if (e.code === 'ENOENT') return null; throw e }
}
export const saveCache = (root, id, c) => { const p = cachePath(root, id); mkdirSync(dirname(p), { recursive: true }); writeFileSync(`${p}.tmp`, JSON.stringify(c)); renameSync(`${p}.tmp`, p) }

/** Ask Claude for the list and keep what holds up. Writes the cache as it goes, so the screen can follow. */
export async function findComponents({ root, id, dir, tokens, model = 'sonnet', command, askClaude = ask }) {
  if (readCache(root, id)?.state === 'running') return
  saveCache(root, id, { state: 'running', at: new Date().toISOString() })
  try {
    const captures = join(root, 'raw/repos', id, 'captures')
    const paths = prepare(dir, captures, tokens)
    const turn = await askClaude({ cwd: captures, command, model, text: componentsPrompt({ id: 's1', url: dir.split('/').pop() }, tokens.length) })
    const reply = jsonBlock(turn.reply, 'alchemy-components')
    if (!reply) throw new Error('Claude gave no list of components.')
    const got = checkComponents(reply, { tokens: new Set(tokens.map((t) => t.id)), files: paths })
    saveCache(root, id, { state: 'done', at: new Date().toISOString(), components: got.components.map(({ uses, ...c }) => c), gaps: got.gaps, notImported: got.notImported })
  } catch (e) {
    saveCache(root, id, { state: 'failed', at: new Date().toISOString(), error: String(e.message).split('\n')[0].slice(0, 300) })
  }
}
