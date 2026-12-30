// Checks and plans the code changes chat proposes (Change 23). Nothing here writes: it returns what each file would become.
import { execFileSync } from 'node:child_process'
import { clean } from '../import/secrets.mjs'
import { MAX_FILE, refusedPath } from '../code-proposals.mjs'
import { readText } from './read.mjs'

/** A short view of one edit: the lines taken out and the lines put in. */
const lines = (t) => t.split('\n').slice(0, 40).map((l) => l.slice(0, 240))

/**
 * `allowed` is the set of files chat may change (a component's own files and the style files). Edits are applied in order to a copy
 * of each file, so a later edit sees an earlier one. Returns { rows, files }: one row per edit ({ ok, file, removed, added } or
 * { ok: false, file, error }) and, only when every edit is fine, `files`: { path: [before, after] }.
 */
export function planCode({ dir, allowed, edits }) {
  const tracked = new Set(execFileSync('git', ['-C', dir, 'ls-files', '-z'], { maxBuffer: 5e7 }).toString().split('\0').filter(Boolean))
  const now = new Map(), start = new Map()
  const rows = edits.map((e) => {
    const why = refusedPath(e.file)
    if (why) return { ok: false, file: e.file, error: why }
    if (!allowed.has(e.file) || !tracked.has(e.file)) return { ok: false, file: e.file, error: `${e.file} is not one of this system's component or style files.` }
    if (!now.has(e.file)) {
      const text = readText(dir, e.file)
      if (text === null) return { ok: false, file: e.file, error: `${e.file} can't be read.` }
      if (text.length > MAX_FILE) return { ok: false, file: e.file, error: `${e.file} is too large to change from chat.` }
      start.set(e.file, text); now.set(e.file, text)
    }
    const text = now.get(e.file)
    const first = text.indexOf(e.find)
    if (first < 0) return { ok: false, file: e.file, error: 'That text is not in the file (it may have changed). Ask again.' }
    if (text.indexOf(e.find, first + 1) >= 0) return { ok: false, file: e.file, error: 'That text appears more than once, so it is not clear which to change. Ask for more of the surrounding lines.' }
    if (clean(e.replace, e.file).removed) return { ok: false, file: e.file, error: 'The new text looks like it holds a secret, so it was refused.' }
    now.set(e.file, text.slice(0, first) + e.replace + text.slice(first + e.find.length))
    return { ok: true, file: e.file, removed: lines(e.find), added: lines(e.replace) }
  })
  const good = rows.every((r) => r.ok)
  return { rows, files: good ? Object.fromEntries([...now].map(([f, after]) => [f, [start.get(f), after]]).filter(([, [b, a]]) => b !== a)) : null }
}
