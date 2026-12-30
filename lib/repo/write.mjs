// Turns one edit into changes to the files' text. Only the text that has to change is touched.
import { realpathSync, lstatSync, writeFileSync, renameSync, mkdirSync } from 'node:fs'
import { join, dirname, sep } from 'node:path'
import { toInput, stemOf, EditError } from '../edits.mjs'
import { styleFiles, readText } from './read.mjs'
import { LAYER } from '../model.mjs'

const fail = (m) => { throw new EditError(m) }
const SIZE = /^sets\.breakpoint_/

/** Replace spans, last first, so earlier positions stay right. */
const splice = (text, spans) => [...spans].sort((a, b) => b.start - a.start).reduce((t, s) => t.slice(0, s.start) + s.with + t.slice(s.end), text)

/** A new declaration on its own line, after the one at `after`, indented the same way. */
function insertion(text, after, name, value) {
  const lineStart = text.lastIndexOf('\n', after - 2) + 1
  const indent = text.slice(lineStart).match(/^[ \t]*/)[0] || '  '
  // After the whole line, so a comment beside the neighbour stays with it. A block written on one line stays on it.
  const newline = text.indexOf('\n', after)
  const at = newline < 0 ? after : newline
  if (text.slice(after, at).includes('}')) return { start: after, end: after, with: ` --${name}: ${value};` }
  return { start: at, end: at, with: `\n${indent}--${name}: ${value};` }
}

/** Remove a whole declaration, and its line if nothing else is on it. */
function removal(text, { from, to }) {
  const lineStart = text.lastIndexOf('\n', from - 1) + 1
  const newline = text.indexOf('\n', to)
  const lineEnd = newline < 0 ? text.length : newline
  return !text.slice(lineStart, from).trim() && !text.slice(to, lineEnd).trim()
    ? { start: lineStart, end: Math.min(lineEnd + 1, text.length), with: '' }
    : { start: from, end: to, with: '' }
}

const placesOf = (read, id) => [...read.where].filter(([k]) => k.slice(0, k.lastIndexOf('|')) === id).map(([, v]) => v)

/**
 * `done` is the checked edit: { edit, entries (after it), names (old to new) }.
 * Returns Map file -> new text, for the files that change.
 */
export function changesFor(dir, read, { edit, entries, names }) {
  const spans = new Map()
  const add = (file, span) => (spans.get(file) ?? spans.set(file, []).get(file)).push(span)
  const text = (file) => read.texts.get(file)

  if (edit.field === 'value') {
    const theme = edit.theme || ''
    const value = toInput(theme ? entries.find((e) => e.id === edit.token).themes[theme] : entries.find((e) => e.id === edit.token).raw)
    const at = read.where.get(`${edit.token}|${theme}`)
    if (at) add(at.file, { start: at.start, end: at.end, with: value })
    else {
      if (edit.token.startsWith('sets.')) fail('This value isn’t written in that theme yet. Add it in the file.')
      const block = read.blocks.get(`|${theme}`) ?? fail('That theme has no block to add the value to.')
      add(block.file, insertion(text(block.file), block.after, edit.token, value))
    }
  } else if (edit.field === 'add') {
    const entry = entries.find((e) => e.id === edit.token)
    const stem = stemOf(edit.token)
    const near = [...read.where].filter(([k]) => k.endsWith('|') && !k.startsWith('sets.'))
    const beside = near.filter(([k]) => stem && stemOf(k.slice(0, -1)) === stem).at(-1) ?? near.at(-1)
    if (beside) add(beside[1].file, insertion(text(beside[1].file), beside[1].to, edit.token, toInput(entry.raw)))
    else if (read.empty) add(read.empty.file, { start: read.empty.close, end: read.empty.close, with: `  --${edit.token}: ${toInput(entry.raw)};\n` })
    else fail('There is no default block to add it to.')
  } else if (edit.field === 'delete' || edit.field === 'deletegroup') {
    const left = new Set(entries.map((e) => e.id))
    for (const t of read.base.tokens.filter((e) => !left.has(e.id))) for (const p of placesOf(read, t.id)) add(p.file, removal(text(p.file), p))
  } else if (edit.field === 'name') {
    // The new name replaces the old one everywhere in the styles: where it is declared and every var() that uses it.
    const css = new Map([...names].filter(([from]) => !LAYER.test(from) && !SIZE.test(from)))
    const out = new Map()
    for (const file of styleFiles(dir)) {
      const before = readText(dir, file)
      if (before === null) continue
      let after = before
      for (const [from, to] of css) after = after.replace(new RegExp(`(?<![\\w-])--${from}(?![\\w-])`, 'g'), `--${to}`)
      if (after !== before) out.set(file, after)
    }
    if (!out.size) fail('This name couldn’t be found in the files.')
    return out
  }
  return new Map([...spans].map(([file, list]) => [file, splice(text(file), list)]))
}

/** Write inside the working copy only, never through a shortcut. */
export function writeInside(dir, file, content) {
  const root = realpathSync(dir)
  const path = join(root, file)
  mkdirSync(dirname(path), { recursive: true })
  if (!(realpathSync(dirname(path)) + sep).startsWith(root + sep) || !(path + sep).startsWith(root + sep)) fail(`${file} is outside the working copy, so it wasn’t written.`)
  try { if (lstatSync(path).isSymbolicLink()) fail(`${file} is a shortcut to another place, so it wasn’t written.`) } catch (e) { if (e.code !== 'ENOENT') throw e }
  writeFileSync(`${path}.alchemy-tmp`, content, { flag: 'w' })
  renameSync(`${path}.alchemy-tmp`, path)
}
