// Copy-paste code for a story, taken from the story's own file in the working copy: the component it draws, with the
// imports it needs. Imports that point at the repository's own story helpers (relative paths) are left out.

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '')

/** The index just past the bracket that closes the one at `i`, skipping strings, template text and comments. */
function close(s, i) {
  const pairs = { '(': ')', '{': '}', '[': ']' }
  const stack = []
  for (; i < s.length; i++) {
    const c = s[i]
    if (c === '"' || c === "'" || c === '`') { for (i++; i < s.length && s[i] !== c; i++) if (s[i] === '\\') i++; continue }
    if (c === '/' && s[i + 1] === '/') { while (i < s.length && s[i] !== '\n') i++; continue }
    if (c === '/' && s[i + 1] === '*') { i = s.indexOf('*/', i + 2); if (i < 0) return -1; i++; continue }
    if (pairs[c]) stack.push(pairs[c])
    else if (c === stack[stack.length - 1]) { stack.pop(); if (!stack.length) return i + 1 }
  }
  return -1
}

const dedent = (t) => {
  const lines = t.replace(/^\n+|\s+$/g, '').split('\n')
  const pad = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length))
  return lines.map((l) => l.slice(Number.isFinite(pad) ? pad : 0)).join('\n')
}

const imports = (text) => [...text.matchAll(/^import\s+(?:type\s+)?([^'"]*?)\s+from\s+["']([^"']+)["'];?\s*$/gm)].map((m) => {
  const clause = m[1], names = []
  const def = clause.match(/^([\w$]+)\s*(?:,|$)/); if (def) names.push({ local: def[1], def: true })
  const ns = clause.match(/\*\s+as\s+([\w$]+)/); if (ns) names.push({ local: ns[1], ns: true })
  for (const n of (clause.match(/\{([^}]*)\}/)?.[1] ?? '').split(',').map((x) => x.trim()).filter((x) => x && !/^type\s/.test(x))) names.push({ local: n.split(/\s+as\s+/).pop(), spec: n })
  return { from: m[2], names }
})

/**
 * `{ code, notes }` for a story, or null. The export is found by Storybook's id ("...--icon-story" is `IconStory`, even when the
 * story's displayed name is "Icon"), else by its displayed name ("Button kinds" is `ButtonKinds`).
 */
export function storyCode(text, name, id = '') {
  const exports = [...text.matchAll(/^export\s+const\s+(\w+)\b[^=]*=\s*(\{|(?=(?:\([^)]*\)|[\w$]+)\s*=>))/gm)] // a story is an object, or a function that draws it
  const suffix = String(id).split('--').slice(1).join('--')
  const m = (suffix && exports.find((x) => norm(x[1]) === norm(suffix))) || exports.find((x) => norm(x[1]) === norm(name))
  if (!m) return null
  let block
  if (m[2] === '{') {
    const open = m.index + m[0].length - 1, end = close(text, open)
    if (end < 0) return null
    block = text.slice(open, end)
  } else {
    const at = m.index + m[0].length, arrow = text.slice(at).match(/^(?:\([^)]*\)|[\w$]+)\s*=>\s*/)
    const start = at + arrow[0].length, end = '({'.includes(text[start]) ? close(text, start) : -1
    if (end < 0) return null
    block = `{ render: ${text.slice(at, end)} }`
  }
  const r = block.match(/\brender\s*:\s*/)
  if (!r || /^[\w$.]+\.bind\(/.test(block.slice(r.index + r[0].length))) return fromArgs(text, block, m[1])
  const at = r.index + r[0].length + (block.slice(r.index + r[0].length).match(/^(?:\s*\/\/.*\n|\s*\/\*[\s\S]*?\*\/)*\s*/)?.[0].length ?? 0)
  const arrow = block.slice(at).match(/^(?:\(\s*\)|\([^)]*\)|[\w$]+)\s*(?:=>)\s*/)
  const fn = block.slice(at).match(/^function\s*\w*\s*\([^)]*\)\s*/)
  if (!arrow && !fn) return null
  const head = (arrow ?? fn)[0], start = at + head.length
  let body
  if (block[start] === '(') body = `return (\n${dedent(block.slice(start + 1, close(block, start) - 1)).replace(/^/gm, '  ')}\n);`
  else if (block[start] === '[') body = `return ${dedent(block.slice(start, close(block, start)))};`
  else if (block[start] === '{') body = block.slice(start + 1, close(block, start) - 1)
  else if (block[start] === '<') { let e = start; for (const ch of block.slice(start)) { if (ch === ',' ) break; e++ } body = `return (${block.slice(start, e).trim()});` } // ponytail: bare JSX with a comma inside is cut at it; rare
  else return null
  const fnBody = dedent(body)
  const used = (id) => new RegExp(`(^|[^\\w$.])${id.replace(/\$/g, '\\$')}([^\\w$]|$)`).test(fnBody)
  const lines = [], left = []
  for (const imp of imports(text)) {
    const keep = imp.names.filter((n) => used(n.local))
    if (!keep.length) continue
    if (imp.from.startsWith('.')) { left.push(...keep.map((n) => n.local)); continue }
    const def = keep.find((n) => n.def), ns = keep.find((n) => n.ns), named = keep.filter((n) => n.spec)
    lines.push(`import ${[def?.local, ns && `* as ${ns.local}`, named.length && `{ ${named.map((n) => n.spec).join(', ')} }`].filter(Boolean).join(', ')} from "${imp.from}";`)
  }
  const title = m[1].replace(/^./, (c) => c.toUpperCase())
  const code = `${lines.join('\n')}${lines.length ? '\n\n' : ''}export function ${title}() {\n${fnBody.split('\n').map((l) => (l ? `  ${l}` : l)).join('\n')}\n}\n`
  return { code, notes: left.length ? [`${[...new Set(left)].join(', ')} come from this repository's story helpers, so they are not in the code above.`] : [] }
}

/**
 * Where a story's file is in the repository. Storybook gives its import path relative to the Storybook package
 * ("./src/pages/Button.stories.tsx" inside packages/docs), not to the repository. Null for anything that isn't a stories file
 * or that leaves the repository.
 */
export function storyPath(importPath, pkgDir = '') {
  const parts = []
  for (const p of `${pkgDir}/${String(importPath ?? '')}`.split('/')) {
    if (p === '' || p === '.') continue
    if (p === '..') { if (!parts.length) return null; parts.pop() } else parts.push(p)
  }
  const path = parts.join('/')
  return /\.stories\.[cm]?[jt]sx?$/.test(path) && !String(importPath).startsWith('/') ? path : null
}

/** The top-level `key: value` pairs of an object literal's text, values as written. */
function pairs(obj) {
  const out = []
  let i = 1
  while (i < obj.length - 1) {
    const k = obj.slice(i).match(/^\s*(?:"([^"]+)"|'([^']+)'|([\w$]+))\s*:\s*/)
    if (!k) { const c = obj.indexOf(',', i); if (c < 0) break; i = c + 1; continue }
    const vs = i + k[0].length
    let e = vs
    while (e < obj.length - 1) {
      const c = obj[e]
      if (c === ',') break
      if ('([{`"\''.includes(c)) { const end = '`"\''.includes(c) ? (() => { let j = e + 1; while (j < obj.length && obj[j] !== c) { if (obj[j] === '\\') j++; j++ } return j + 1 })() : close(obj, e); if (end < 0) return out; e = end } else e++
    }
    out.push([k[1] ?? k[2] ?? k[3], obj.slice(vs, e).trim()])
    i = e + 1
  }
  return out
}

/** A story that draws the component from its `args` (the render is a shared template): the component with those props. */
function fromArgs(text, block, exportName) {
  const a = block.match(/\bargs\s*:\s*\{/)
  const comp = (text.match(/^export\s+default\s*\{[\s\S]*?\bcomponent\s*:\s*([A-Z][\w$.]*)/m) ?? text.match(/\bcomponent\s*:\s*([A-Z][\w$.]*)/))?.[1]
  if (!comp) return null
  const open = a ? a.index + a[0].length - 1 : -1, end = a ? close(block, open) : -1
  if (a && end < 0) return null
  let children = null
  const attrs = []
  for (const [k, v] of a ? pairs(block.slice(open, end)) : []) {
    if (k === 'children') { children = /^(["'`])([^]*)\1$/.test(v) && !v.includes('${') ? { text: v.slice(1, -1) } : { expr: v.replace(/^\(\s*([\s\S]*?)\s*\)$/, '$1') }; continue }
    if (!/^[\w$-]+$/.test(k)) continue
    if (/^"[^"]*"$/.test(v)) attrs.push(`${k}=${v}`)
    else if (/^'[^'"]*'$/.test(v)) attrs.push(`${k}="${v.slice(1, -1)}"`)
    else if (v === 'true') attrs.push(k)
    else attrs.push(`${k}={${v}}`)
  }
  const root = comp.split('.')[0]
  const imp = imports(text).find((i) => i.names.some((n) => n.local === root))
  const open_ = `<${comp}${attrs.length ? ` ${attrs.join(' ')}` : ''}`
  const jsx = !children ? `${open_} />` : `${open_}>${'text' in children ? children.text : (/^</.test(children.expr) ? children.expr : `{${children.expr}}`)}</${comp}>`
  const named = imp?.names.find((n) => n.local === root)
  const line = imp && !imp.from.startsWith('.') ? `import ${named.def ? root : named.ns ? `* as ${root}` : `{ ${named.spec} }`} from "${imp.from}";\n\n` : ''
  const title = exportName.replace(/^./, (c) => c.toUpperCase())
  return { code: `${line}export function ${title}() {\n  return (\n    ${jsx}\n  );\n}\n`, notes: ['This story draws the component from its settings, so the code is the component with those settings.', ...(imp && imp.from.startsWith('.') ? [`${root} comes from this repository's story helpers.`] : [])] }
}
