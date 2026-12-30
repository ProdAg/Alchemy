// Change 36, step 1: the code map. While the app's own preview compiles a component, every plain HTML element it draws (div, span, button...) gets
// a `data-src="<file>:<line>:<column>"` attribute: where its opening `<` sits in the source. Nothing is written to the repository's files; the marks
// exist only in the preview page, so a layer picked in the preview can be traced back to the exact piece of code that draws it.
import ts from 'typescript'

/** The marks are only for components: not stories, tests or anything inside node_modules. */
export const markable = (id) => /\.(jsx|tsx)$/.test(id.split('?')[0]) && !/[\\/]node_modules[\\/]/.test(id) && !/\.(stories|story|test|spec)\.[jt]sx$/.test(id.split('?')[0])

/** Source text with a data-src mark inserted after the tag name of every host element. `file` is the path to show in the mark. Returns the text unchanged if it cannot be read. */
export function markSource(code, file) {
  let sf
  try { sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, /\.tsx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.JSX) } catch { return code }
  const inserts = []
  const visit = (n) => {
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && ts.isIdentifier(n.tagName) && /^[a-z]/.test(n.tagName.text)) {
      const has = n.attributes.properties.some((p) => ts.isJsxAttribute(p) && p.name.getText(sf) === 'data-src')
      if (!has) {
        const { line, character } = sf.getLineAndCharacterOfPosition(n.getStart(sf))
        inserts.push([n.tagName.end, ` data-src="${file.replace(/"/g, '')}:${line + 1}:${character + 1}"`])
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  if (!inserts.length) return code
  let out = code
  for (const [at, text] of inserts.sort((a, b) => b[0] - a[0])) out = out.slice(0, at) + text + out.slice(at)
  return out
}

/** The JSX element a mark points at, with its parsed file: { sf, el, open }, or null. `el` is the whole element (opening tag to closing tag); `open` is the opening or self-closing tag. */
export function locate(code, file, line, col) {
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, /\.tsx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.JSX)
  let hit = null
  const visit = (n) => {
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && ts.isIdentifier(n.tagName)) {
      const p = sf.getLineAndCharacterOfPosition(n.getStart(sf))
      if (p.line + 1 === line && p.character + 1 === col) hit = { sf, open: n, el: ts.isJsxOpeningElement(n) ? n.parent : n }
    }
    if (!hit) ts.forEachChild(n, visit)
  }
  visit(sf)
  return hit
}

/** The element at a mark in a file: its start and end in the text, and what it is. */
export function findAtMark(code, file, line, col) {
  const h = locate(code, file, line, col)
  return h && { tag: h.open.tagName.text, start: h.el.getStart(h.sf), end: h.el.end, selfClosing: ts.isJsxSelfClosingElement(h.open) }
}
