// Finds every CSS variable declaration in a CSS or SCSS file, with where it sits, so a save can replace
// just that text and leave everything else as it was written.

/** The text with comments and strings blanked (same length), so braces and semicolons inside them don't count. */
function mask(text) {
  const out = [...text]
  const blank = (from, to) => { for (let i = from; i < to; i++) if (out[i] !== '\n') out[i] = ' ' }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      const stop = end < 0 ? text.length : end + 2
      blank(i, stop); i = stop - 1
    } else if (c === '/' && text[i + 1] === '/' && (i === 0 || /[\s;{}]/.test(text[i - 1]))) {
      const end = text.indexOf('\n', i)
      const stop = end < 0 ? text.length : end
      blank(i, stop); i = stop - 1
    } else if (c === '"' || c === "'") {
      let j = i + 1
      while (j < text.length && text[j] !== c && text[j] !== '\n') j += text[j] === '\\' ? 2 : 1
      for (let k = i + 1; k < j && k < text.length; k++) out[k] = '_'
      i = j
    } else if (c === '#' && text[i + 1] === '{') {
      // Sass interpolation: its braces are not a block.
      let depth = 1, j = i + 2
      while (j < text.length && depth) { if (text[j] === '{') depth++; if (text[j] === '}') depth--; j++ }
      for (let k = i; k < j; k++) if (out[k] !== '\n') out[k] = '_'
      i = j - 1
    }
  }
  return out.join('')
}

/**
 * { blocks: [{ path: [selector or at-rule, …], close }], decls: [{ name, value, start, end, from, to, block }] }
 * `start`–`end` is the value's text; `from`–`to` is the whole declaration with its semicolon.
 */
export function scan(text) {
  const m = mask(text)
  const blocks = [], decls = [], stack = []
  let mark = 0
  const statement = (end, semicolon) => {
    const found = m.slice(mark, end).match(/^(\s*)--([\w-]+)\s*:/)
    if (!found || !stack.length) return
    const from = mark + found[1].length
    let start = mark + found[0].length, stop = end
    while (start < stop && /\s/.test(text[start])) start++
    while (stop > start && /\s/.test(m[stop - 1])) stop--
    decls.push({ name: found[2], value: text.slice(start, stop), start, end: stop, from, to: semicolon ? end + 1 : stop, block: stack.at(-1) })
  }
  for (let i = 0; i < m.length; i++) {
    if (m[i] === '{') {
      const prelude = text.slice(mark, i).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '').trim().replace(/\s+/g, ' ')
      blocks.push({ path: [...(stack.length ? blocks[stack.at(-1)].path : []), prelude], close: text.length })
      stack.push(blocks.length - 1)
      mark = i + 1
    } else if (m[i] === '}') {
      statement(i, false)
      const b = stack.pop()
      if (b !== undefined) blocks[b].close = i
      mark = i + 1
    } else if (m[i] === ';') {
      statement(i, true)
      mark = i + 1
    }
  }
  return { blocks, decls }
}
