// Change 36, step 2: the edit engine. Exact edits of a component's JSX, found by the mark the preview puts on each element (source-marks.mjs).
// Each function takes the file's text and the mark (file, line, column) and returns { code } with the edited text, or { error } saying why it
// cannot be done safely (the caller then asks Claude). The result is always checked: if it no longer parses, nothing is returned.
import ts from 'typescript'
import { locate } from './source-marks.mjs'

const parses = (code, file) => {
  const r = ts.transpileModule(code, { fileName: file, reportDiagnostics: true, compilerOptions: { jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ESNext } })
  return !(r.diagnostics ?? []).some((d) => d.category === ts.DiagnosticCategory.Error)
}
const done = (code, file) => (parses(code, file) ? { code } : { error: 'The edit would leave the file unreadable, so it was not made.' })
const inChildren = (el) => ts.isJsxElement(el.parent) || ts.isJsxFragment(el.parent)
const indentOf = (text, pos) => { const ls = text.lastIndexOf('\n', pos - 1) + 1; return /^[ \t]*/.exec(text.slice(ls))[0] }
const find = (code, file, line, col) => locate(code, file, line, col) ?? null
const NOT = { error: 'That element is not in the file any more. Reload the preview.' }

/** The text of an element with its line's own leading space and trailing line break, so removing it leaves no blank line. */
function wholeLines(code, start, end) {
  let s = start, e = end
  while (s > 0 && /[ \t]/.test(code[s - 1])) s--
  const startsLine = s === 0 || code[s - 1] === '\n'
  let e2 = e; while (e2 < code.length && /[ \t]/.test(code[e2])) e2++
  if (startsLine && (e2 >= code.length || code[e2] === '\n')) return [s, e2 < code.length ? e2 + 1 : e2]
  return [start, end]
}

export function removeElement(code, file, line, col) {
  const h = find(code, file, line, col); if (!h) return NOT
  if (!inChildren(h.el)) return { error: 'This element is returned by the component or set by an expression, so it cannot be removed here.' }
  const [s, e] = wholeLines(code, h.el.getStart(h.sf), h.el.end)
  return done(code.slice(0, s) + code.slice(e), file)
}

/** Add `snippet` (JSX text) as a child: where is 'end' or 'start' (inside the element), or 'before' / 'after' it. */
export function addChild(code, file, line, col, snippet, where = 'end') {
  const h = find(code, file, line, col); if (!h) return NOT
  const base = indentOf(code, h.el.getStart(h.sf)), pad = base + '  '
  const block = (ind) => snippet.split('\n').map((l) => ind + l).join('\n')
  const lineHasText = (a, b) => { const ls = code.lastIndexOf('\n', a - 1) + 1, le = code.indexOf('\n', b); return [/\S/.test(code.slice(ls, a)), /\S/.test(code.slice(b, le < 0 ? code.length : le))] }
  if (where === 'before' || where === 'after') {
    if (!inChildren(h.el)) return { error: 'This element is returned by the component, so nothing can be placed beside it. Add inside it instead.' }
    const s0 = h.el.getStart(h.sf), e0 = h.el.end, [textBefore, textAfter] = lineHasText(s0, e0)
    if (where === 'before') return done(textBefore ? code.slice(0, s0) + snippet + code.slice(s0) : code.slice(0, s0) + snippet + '\n' + base + code.slice(s0), file) // other code on the line: stay on it
    return done(textAfter ? code.slice(0, e0) + snippet + code.slice(e0) : code.slice(0, e0) + '\n' + block(base) + code.slice(e0), file)
  }
  if (ts.isJsxSelfClosingElement(h.el)) {
    const name = h.open.tagName.text, attrs = code.slice(h.open.tagName.end, h.el.end - 2).trimEnd()
    return done(code.slice(0, h.el.getStart(h.sf)) + `<${name}${attrs}>\n${block(pad)}\n${base}</${name}>` + code.slice(h.el.end), file)
  }
  const close = h.el.closingElement.getStart(h.sf), inner = code.slice(h.open.end, close)
  if (!inner.includes('\n')) return done(where === 'start' ? code.slice(0, h.open.end) + snippet + code.slice(h.open.end) : code.slice(0, close) + snippet + code.slice(close), file) // the element is written on one line: so is the new child
  if (where === 'start') { const at = h.open.end; return done(code.slice(0, at) + '\n' + block(pad) + code.slice(at), file) }
  const ls = code.lastIndexOf('\n', close - 1) + 1
  const at = /^[ \t]*$/.test(code.slice(ls, close)) ? ls : close
  return done(code.slice(0, at) + block(pad) + '\n' + (at === ls ? '' : base) + code.slice(at), file)
}

/** Move the element before or after another (both marks in the same file). */
export function moveElement(code, file, from, to, where = 'after') {
  const a = find(code, file, from[0], from[1]), b = find(code, file, to[0], to[1]); if (!a || !b) return NOT
  if (!inChildren(a.el) || !inChildren(b.el)) return { error: 'One of the two elements is returned by the component or set by an expression, so it cannot be moved here.' }
  const as = a.el.getStart(a.sf), ae = a.el.end, bs = b.el.getStart(b.sf), be = b.el.end
  if (bs >= as && be <= ae) return { error: 'An element cannot be moved into itself.' }
  const text = code.slice(as, ae), [rs, re] = wholeLines(code, as, ae)
  const base = indentOf(code, bs)
  const ins = where === 'before' ? [bs, text + '\n' + base] : [be, '\n' + base + text]
  const edits = [[rs, re, ''], [ins[0], ins[0], ins[1]]].sort((x, y) => y[0] - x[0])
  let out = code; for (const [s, e, t] of edits) out = out.slice(0, s) + t + out.slice(e)
  return done(out, file)
}

/** Replace the text of an element that holds only plain text. */
export function setText(code, file, line, col, text) {
  const h = find(code, file, line, col); if (!h) return NOT
  if (!ts.isJsxElement(h.el)) return { error: 'This element has no text.' }
  const kids = h.el.children.filter((c) => !(ts.isJsxText(c) && c.containsOnlyTriviaWhiteSpaces))
  if (kids.length !== 1 || !ts.isJsxText(kids[0])) return { error: 'This text comes from a value in the code (a prop or data), not from the element itself.' }
  const k = kids[0], raw = k.getText(h.sf), lead = /^\s*/.exec(raw)[0], tail = /\s*$/.exec(raw)[0]
  const body = /[{}<>]/.test(text) ? `{${JSON.stringify(text)}}` : text
  return done(code.slice(0, k.getStart(h.sf)) + lead + body + tail + code.slice(k.end), file)
}

/** Set an attribute written as plain text (className="a b"), or remove it when value is null. */
export function setAttr(code, file, line, col, name, value) {
  const h = find(code, file, line, col); if (!h) return NOT
  if (!/^[A-Za-z][\w-]*$/.test(name)) return { error: 'That is not a valid attribute name.' }
  const attrs = h.open.attributes.properties, cur = attrs.find((p) => ts.isJsxAttribute(p) && p.name.getText(h.sf) === name)
  if (cur) {
    const init = cur.initializer
    if (init && !ts.isStringLiteral(init)) return { error: `${name} is set by an expression in the code, so it cannot be changed here.` }
    if (value === null) { let s = cur.getStart(h.sf); while (/\s/.test(code[s - 1])) s--; return done(code.slice(0, s) + code.slice(cur.end), file) }
    return done(code.slice(0, cur.getStart(h.sf)) + `${name}=${JSON.stringify(String(value))}` + code.slice(cur.end), file)
  }
  if (value === null) return { code }
  const at = attrs.length ? attrs[attrs.length - 1].end : h.open.tagName.end
  return done(code.slice(0, at) + ` ${name}=${JSON.stringify(String(value))}` + code.slice(at), file)
}

/** Draw the element only when `expr` is true: wraps it as {expr && <element/>}. */
export function showWhen(code, file, line, col, expr) {
  const h = find(code, file, line, col); if (!h) return NOT
  if (!inChildren(h.el)) return { error: 'This element is returned by the component or already set by an expression.' }
  if (!/^[\w$.!?\s&|=<>'"-]+$/.test(expr) || !expr.trim()) return { error: 'That condition is not a simple test of a value.' }
  // Every name in the test must already be in the file before the element (a prop the component reads), or the code would not compile.
  const before = code.slice(0, h.el.getStart(h.sf))
  for (const name of expr.replace(/'[^']*'|"[^"]*"/g, '').match(/[A-Za-z_$][\w$]*/g) ?? []) if (!/^(true|false|null|undefined)$/.test(name) && !new RegExp(`(^|[^\\w$.])${name.replace('$', '\\$')}(?![\\w$])`).test(before)) return { error: `The component does not read “${name}”, so it cannot be tested here.` }
  return done(code.slice(0, h.el.getStart(h.sf)) + `{${expr.trim()} && ` + code.slice(h.el.getStart(h.sf), h.el.end) + '}' + code.slice(h.el.end), file)
}

/** The smallest { file, find, replace } that turns `before` into `after`, widened until `find` occurs exactly once (what the app's code-check and code-apply expect). */
export function toEdit(file, before, after) {
  let s = 0; while (s < before.length && s < after.length && before[s] === after[s]) s++
  let e = 0; while (e < before.length - s && e < after.length - s && before[before.length - 1 - e] === after[after.length - 1 - e]) e++
  let a = s, b = before.length - e, grow = 0
  const once = (t) => t.length > 0 && before.indexOf(t) === before.lastIndexOf(t)
  while (!once(before.slice(a, b)) && (a > 0 || b < before.length)) { if (grow++ % 2 === 0 && a > 0) a--; else if (b < before.length) b++; else a-- }
  return { file, find: before.slice(a, b), replace: after.slice(a, after.length - (before.length - b)) }
}

/** Whether the element has an attribute of that name written on it. */
export function hasAttr(code, file, line, col, name) {
  const h = find(code, file, line, col); return !!h && h.open.attributes.properties.some((p) => ts.isJsxAttribute(p) && p.name.getText(h.sf) === name)
}

// ---- Change 36 (E5): styling methods other than a stylesheet ----
const SAFE_VALUE = /^[\w\s.#%/(),:+*-]{1,80}$/
const SAFE_PROP = /^[a-z][a-z-]*$/
const camelProp = (p) => p.replace(/-([a-z])/g, (_, c) => c.toUpperCase())

/**
 * Tailwind: put `css` on an element as arbitrary-property classes ([opacity:0.5], hover:[opacity:0.5]) in its className text. A class for the same property
 * and state is replaced. `state` is '', 'hover', 'focus' or 'active'; `unset` lists properties whose class is taken away instead.
 */
export function tailwindStyle(code, file, line, col, css, state = '', unset = []) {
  const h = find(code, file, line, col); if (!h) return NOT
  for (const [k, v] of Object.entries(css)) if (!SAFE_PROP.test(k) || !SAFE_VALUE.test(String(v))) return { error: 'That value cannot be written as a class.' }
  const a = h.open.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText(h.sf) === 'className')
  if (!a || !a.initializer || !ts.isStringLiteral(a.initializer)) return { error: 'This element\u2019s classes are set by code, so a class cannot be added here.' }
  if (state && !/^(hover|focus|active|\[&:nth-child\(\d{1,3}\)\])$/.test(state)) return { error: 'That state cannot be written as a class.' }
  const prefix = state ? `${state}:` : ''
  const props = [...Object.keys(css), ...unset]
  const kept = a.initializer.text.split(/\s+/).filter(Boolean).filter((c) => !props.some((p) => c.startsWith(`${prefix}[${p}:`)))
  const added = Object.entries(css).map(([k, v]) => `${prefix}[${k}:${String(v).trim().replace(/\s+/g, '_')}]`)
  const text = [...kept, ...added].join(' ')
  return done(code.slice(0, a.initializer.getStart(h.sf)) + JSON.stringify(text) + code.slice(a.initializer.end), file)
}

/** An inline style object (style={{ opacity: 0.5 }}): set these properties in it, adding the attribute when there is none. Not for an object built by code. */
export function inlineStyle(code, file, line, col, css) {
  const h = find(code, file, line, col); if (!h) return NOT
  for (const [k, v] of Object.entries(css)) if (!SAFE_PROP.test(k) || !SAFE_VALUE.test(String(v))) return { error: 'That value cannot be written into the style.' }
  const a = h.open.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText(h.sf) === 'style')
  const lit = (v) => `'${String(v).trim()}'`
  if (!a) {
    const at = h.open.attributes.properties.length ? h.open.attributes.properties[h.open.attributes.properties.length - 1].end : h.open.tagName.end
    return done(code.slice(0, at) + ` style={{ ${Object.entries(css).map(([k, v]) => `${camelProp(k)}: ${lit(v)}`).join(', ')} }}` + code.slice(at), file)
  }
  const e = a.initializer && ts.isJsxExpression(a.initializer) ? a.initializer.expression : null
  if (!e || !ts.isObjectLiteralExpression(e) || e.properties.some((p) => !ts.isPropertyAssignment(p) || !(ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)))) return { error: 'This element\u2019s style is built by code, so it cannot be changed here.' }
  let out = code
  for (const [k, v] of Object.entries(css).reverse()) {
    const cur = e.properties.find((p) => (ts.isIdentifier(p.name) ? p.name.text : p.name.text) === camelProp(k))
    if (cur) out = out.slice(0, cur.initializer.getStart(h.sf)) + lit(v) + out.slice(cur.initializer.end)
    else if (e.properties.length) { const last = e.properties[e.properties.length - 1]; out = out.slice(0, last.end) + `, ${camelProp(k)}: ${lit(v)}` + out.slice(last.end) }
    else out = out.slice(0, e.getStart(h.sf) + 1) + ` ${camelProp(k)}: ${lit(v)} ` + out.slice(e.getStart(h.sf) + 1)
  }
  return done(out, file)
}

const OPS = { remove: (c, f, l, k) => removeElement(c, f, l, k), add: (c, f, l, k, a) => addChild(c, f, l, k, String(a.snippet ?? ''), a.where), move: (c, f, l, k, a) => moveElement(c, f, [l, k], [a.toLine, a.toCol], a.where), text: (c, f, l, k, a) => setText(c, f, l, k, String(a.text ?? '')), attr: (c, f, l, k, a) => setAttr(c, f, l, k, String(a.name ?? ''), a.value == null ? null : String(a.value)), tailwind: (c, f, l, k, a) => tailwindStyle(c, f, l, k, a.css ?? {}, a.state ?? '', a.unset ?? []), inline: (c, f, l, k, a) => inlineStyle(c, f, l, k, a.css ?? {}), showWhen: (c, f, l, k, a) => showWhen(c, f, l, k, String(a.expr ?? '')), reorder: (c, f, l, k, a) => (Array.isArray(a.marks) && a.marks.length <= 60 && a.marks.every((m) => Array.isArray(m) && m.length === 2 && m.every(Number.isFinite)) ? reorderChildren(c, f, [l, k], a.marks) : { error: 'Those layers could not be read.' }) }

/** One edit of one element, as { edit } for the app's code-check and code-apply, or { error }. `op` is remove, add, move, text, attr or showWhen. */
export function planJsx({ code, file, line, col, op, args = {} }) {
  const f = OPS[op]; if (!f) return { error: 'That kind of edit is not known.' }
  const r = f(code, file, Number(line), Number(col), args)
  if (r.error) return { error: r.error }
  if (r.code === code) return { error: 'Nothing changes.' }
  return { edit: toEdit(file, code, r.code) }
}

/** The class an element is styled by: { plain: ['a', 'b'] } for className="a b", { module: 'styles', name: 'root' } for className={styles.root} or styles["root"}, or { error }. */
export function classOf(code, file, line, col) {
  const h = find(code, file, line, col); if (!h) return NOT
  const a = h.open.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText(h.sf) === 'className')
  const none = { error: 'This element has no class of its own to put a style on.' }
  if (!a || !a.initializer) return none
  const i = a.initializer
  if (ts.isStringLiteral(i)) { const c = i.text.split(/\s+/).filter(Boolean); return c.length ? { plain: c } : none }
  const e = ts.isJsxExpression(i) ? i.expression : null
  if (e && ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression)) return { module: e.expression.text, name: e.name.text }
  if (e && ts.isElementAccessExpression(e) && ts.isIdentifier(e.expression) && ts.isStringLiteralLike(e.argumentExpression)) return { module: e.expression.text, name: e.argumentExpression.text }
  return { error: 'This element’s classes are set by code, so a style cannot be put on it here.' }
}

/** Put the children of an element in a new order. `marks` are [line, col] of some of its direct JSX children, in the order they should have; the others stay where they are. */
export function reorderChildren(code, file, parentMark, marks) {
  const h = find(code, file, parentMark[0], parentMark[1]); if (!h) return NOT
  if (!ts.isJsxElement(h.el)) return { error: 'This element has no children to put in order.' }
  const kids = h.el.children.filter((c) => ts.isJsxElement(c) || ts.isJsxSelfClosingElement(c))
  const markOf = (c) => { const o = ts.isJsxElement(c) ? c.openingElement : c; const p = h.sf.getLineAndCharacterOfPosition(o.getStart(h.sf)); return `${p.line + 1}:${p.character + 1}` }
  const byMark = new Map(kids.map((c) => [markOf(c), c]))
  const want = marks.map((m) => byMark.get(`${m[0]}:${m[1]}`))
  if (want.some((w) => !w) || new Set(want).size !== want.length) return { error: 'Some of these layers are not written directly inside this element (they come from a list or another component), so they cannot be put in order here.' }
  const slots = [...want].sort((a, b) => a.getStart(h.sf) - b.getStart(h.sf))
  if (slots.every((s, i) => s === want[i])) return { error: 'Nothing changes.' }
  let out = code
  for (let i = slots.length - 1; i >= 0; i--) out = out.slice(0, slots[i].getStart(h.sf)) + code.slice(want[i].getStart(h.sf), want[i].end) + out.slice(slots[i].end)
  return done(out, file)
}
