/** The selector of the rule a piece of a stylesheet sits in, nesting worked out (`.a { .b { color } }` gives `.a .b`; `&:hover` joins its parent). Plain text scan, for CSS and SCSS. */
export function ruleAt(text, index) {
  // Comments are blanked (same length) so braces and semicolons inside them don't count.
  const src = String(text).replace(/\/\*[\s\S]*?\*\//g, (m) => ' '.repeat(m.length)).replace(/(^|[^:])\/\/[^\n]*/g, (m, p) => p + ' '.repeat(m.length - p.length))
  const stack = []
  let from = 0
  for (let i = 0; i < Math.min(index, src.length); i++) {
    const c = src[i]
    if (c === '{') { stack.push(src.slice(from, i).trim()); from = i + 1 }
    else if (c === '}') { stack.pop(); from = i + 1 }
    else if (c === ';') from = i + 1
  }
  let out = ''
  for (const raw of stack) {
    if (!raw || raw.startsWith('@')) continue // @media and the like don't change which element is styled
    const sel = raw.split(',')[0].trim()
    out = !out ? sel : sel.includes('&') ? sel.replace(/&/g, out) : `${out} ${sel}`
  }
  return out
}
