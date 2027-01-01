// Calculations in a size field: `{size-8} / 2`, `({space.a} + 4px) * 2`, `calc(var(--size-8) / 2)`.
// Links are written {name} or var(--name). The result is kept as text with {name} links; nothing here reads or writes a file.

export class ExprError extends Error {}
const fail = (m) => { throw new ExprError(m) }

export const EXPR_HELP = 'Enter a calculation such as {size-8} / 2 or ({space.a} + 4px) * 2. Links go in braces; use + - * / and brackets.'
const UNIT = /^(px|rem|em|%|vh|vw)/i

function tokens(text) {
  const out = []
  let i = 0
  const t = String(text)
  while (i < t.length) {
    const c = t[i]
    if (/\s/.test(c)) { i++; continue }
    if ('+-*/()'.includes(c)) { out.push({ k: c }); i++; continue }
    if (c === '{') {
      const end = t.indexOf('}', i)
      const id = end < 0 ? '' : t.slice(i + 1, end)
      if (!id || /[{}"\s]/.test(id)) fail(EXPR_HELP)
      out.push({ k: 'ref', id }); i = end + 1; continue
    }
    const v = t.slice(i).match(/^var\(\s*--([\w-]+)\s*\)/)
    if (v) { out.push({ k: 'ref', id: v[1] }); i += v[0].length; continue }
    const calc = t.slice(i).match(/^calc\s*\(/i)
    if (calc) { out.push({ k: '(' }); i += calc[0].length; continue }
    const n = t.slice(i).match(/^(\d+\.?\d*|\.\d+)/)
    if (n) {
      i += n[0].length
      const u = t.slice(i).match(UNIT)
      if (u) i += u[0].length
      out.push({ k: 'num', n: Number(n[0]), unit: u ? u[0].toLowerCase() : '' }); continue
    }
    fail(EXPR_HELP)
  }
  return out
}

/** The tree for a calculation. Throws ExprError when the text is not a well-formed calculation. */
export function parseTree(text) {
  const tk = tokens(text)
  let at = 0
  const peek = () => tk[at]?.k
  const expr = () => {
    let l = term()
    while (peek() === '+' || peek() === '-') { const op = tk[at++].k; l = { t: 'bin', op, l, r: term() } }
    return l
  }
  const term = () => {
    let l = factor()
    while (peek() === '*' || peek() === '/') { const op = tk[at++].k; l = { t: 'bin', op, l, r: factor() } }
    return l
  }
  const factor = () => {
    const x = tk[at++]
    if (!x) fail(EXPR_HELP)
    if (x.k === '-') return { t: 'neg', e: factor() }
    if (x.k === 'num') return { t: 'num', n: x.n, unit: x.unit }
    if (x.k === 'ref') return { t: 'ref', id: x.id }
    if (x.k === '(') { const e = expr(); if (tk[at++]?.k !== ')') fail(EXPR_HELP); return { t: 'group', e } }
    return fail(EXPR_HELP)
  }
  const tree = expr()
  if (at !== tk.length) fail(EXPR_HELP)
  return tree
}

const bare = (n) => (n.t === 'group' ? bare(n.e) : n)
/**
 * The calculation a field holds, or null when the text is an ordinary value (a size, a single link).
 * Text that looks like a calculation but is not well formed throws.
 */
export function parseExpr(text) {
  const t = String(text).trim()
  const looks = /[+*/()]|\s-\s|\}\s*-|-\s*\{|calc/i.test(t)
  if (!looks) return null
  const tree = parseTree(t)
  const root = bare(tree)
  return root.t === 'num' || root.t === 'ref' ? null : tree
}

const prec = { '+': 1, '-': 1, '*': 2, '/': 2 }
/** Text with {links}, with only the brackets the order of the sums needs. */
export function exprText(n, link = (id) => `{${id}}`, parent = 0, right = false) {
  if (n.t === 'group') return exprText(n.e, link, parent, right)
  if (n.t === 'num') return `${n.n}${n.unit}`
  if (n.t === 'ref') return link(n.id)
  if (n.t === 'neg') return `-${exprText(n.e, link, 3)}`
  const p = prec[n.op]
  const s = `${exprText(n.l, link, p, false)} ${n.op} ${exprText(n.r, link, p, true)}`
  return p < parent || (p === parent && right && (n.op === '-' || n.op === '/')) ? `(${s})` : s
}
/** The CSS the calculation is written as. `name(id)` gives the variable name, with its dashes. */
export const exprCss = (n, name) => `calc(${exprText(n, (id) => `var(${name(id)})`)})`

export const exprRefs = (n) => (n.t === 'ref' ? [n.id] : n.t === 'bin' ? [...exprRefs(n.l), ...exprRefs(n.r)] : n.t === 'group' || n.t === 'neg' ? exprRefs(n.e) : [])
export const mapRefs = (n, f) => (n.t === 'ref' ? { t: 'ref', id: f(n.id) } : n.t === 'bin' ? { ...n, l: mapRefs(n.l, f), r: mapRefs(n.r, f) } : n.t === 'group' || n.t === 'neg' ? { ...n, e: mapRefs(n.e, f) } : n)

/** Work it out. `value(id)` gives {n, unit} for a link, or undefined. Returns {n, unit}, or {error}. */
export function evalExpr(n, value) {
  const go = (x) => {
    if (x.t === 'group') return go(x.e)
    if (x.t === 'num') return { n: x.n, unit: x.unit }
    if (x.t === 'ref') { const v = value(x.id); if (!v) throw new ExprError(`There is no value for ${x.id}.`); return v }
    if (x.t === 'neg') { const v = go(x.e); return { n: -v.n, unit: v.unit } }
    const a = go(x.l), b = go(x.r)
    if (x.op === '+' || x.op === '-') {
      const unit = a.unit || b.unit
      if ((a.unit && b.unit && a.unit !== b.unit) || (a.unit !== b.unit && !(a.unit ? b.n === 0 : a.n === 0))) throw new ExprError('Add and subtract sizes in the same unit.')
      return { n: x.op === '+' ? a.n + b.n : a.n - b.n, unit }
    }
    if (x.op === '*') { if (a.unit && b.unit) throw new ExprError('Only one side of a multiplication can have a unit.'); return { n: a.n * b.n, unit: a.unit || b.unit } }
    if (b.unit) throw new ExprError('Divide by a plain number, not a size.')
    if (b.n === 0) throw new ExprError('Can’t divide by zero.')
    return { n: a.n / b.n, unit: a.unit }
  }
  try { const r = go(n); return { n: Math.round(r.n * 10000) / 10000, unit: r.unit } } catch (e) { if (e instanceof ExprError) return { error: e.message }; throw e }
}

// A formula kept on a token is `{ ref, multiply }` (one link times a number, the older kind) or `{ expr }` (a calculation, written with {links}).
export const formulaRefs = (f) => (f.expr ? exprRefs(parseTree(f.expr)) : [f.ref])
export const formulaText = (f) => (f.expr ? f.expr : `${f.ref} × ${f.multiply}`)
/** The formula with some links renamed. `names` maps old to new. */
export const formulaRenamed = (f, names) => (f.expr ? { expr: exprText(mapRefs(parseTree(f.expr), (id) => names.get(id) ?? id)) } : names.has(f.ref) ? { ...f, ref: names.get(f.ref) } : f)
