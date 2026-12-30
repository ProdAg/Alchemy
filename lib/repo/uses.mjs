// Change 36 (E13): where a nested component is used, so the Build tab can say how many places an edit to it changes.
import { relativeTargets } from './own-imports.mjs'

const NOT_USE = /(\.(stories|story|test|spec)\.[jt]sx?$|(^|\/)(__tests__|__mocks__)\/)/

/** Places (JSX uses) of the component defined in `file`, found in the other source files given. `read(path)` gives a file's text. */
export function usesOf({ file, name, files, read }) {
  const ctx = { packages: [], files: new Set(files), read }
  const tag = new RegExp(`<${name.replace(/[^\w$]/g, '')}(?=[\\s/>])`, 'g')
  let places = 0; const by = []
  for (const f of files) {
    if (f === file || !/\.[jt]sx?$/.test(f) || NOT_USE.test(f)) continue
    const text = read(f); if (text == null || !relativeTargets(ctx, f, text).includes(file)) continue
    const n = (text.match(tag) ?? []).length
    if (n) { places += n; by.push(f) }
  }
  return { places, files: by }
}
