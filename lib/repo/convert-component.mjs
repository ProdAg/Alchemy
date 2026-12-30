// Change 35 M4c: turns a component written by hand ("code-first") into the standard shape: a design file (spec v2) plus the code the generator writes,
// with the behaviour that is not layout kept in a hand-written logic hook. Claude proposes the design once; plain code decides whether it is accepted:
// every prop kept with the same name and type, the repository's own type check and tests pass, and (when a capture is given) every story draws identically.
// A component that fails stays code-first, with the reason.
import ts from 'typescript'
import { dirname, join } from 'node:path'
import { jsonBlock } from '../import/ai.mjs'
import { PASS_THROUGH, normalise } from '../component-spec.mjs'
import { generateComponent } from './generate-component.mjs'
import { diffCaptures } from './story-capture.mjs'

// Handlers the DOM's own element types already have: the generated component passes them on to its root element, so they need no design prop.
export const DOM_HANDLERS = /^on(Click|DoubleClick|ContextMenu|MouseDown|MouseUp|MouseEnter|MouseLeave|MouseMove|MouseOver|MouseOut|KeyDown|KeyUp|KeyPress|Focus|Blur|FocusIn|FocusOut|PointerDown|PointerUp|PointerEnter|PointerLeave|PointerMove|TouchStart|TouchEnd|TouchMove|Scroll|Wheel|Drag|DragStart|DragEnd|DragOver|DragEnter|DragLeave|Drop|Input|Change|Submit|AnimationEnd|TransitionEnd)$/
const norm = (t) => String(t).replace(/(?<![\w.])ReactNode\b/g, 'React.ReactNode').replace(/\s+/g, ' ').replace(/\s*\|\s*/g, ' | ').replace(/['"]/g, '"').replace(/^\| /, '').replace(/\b(false \| true|true \| false)\b/g, 'boolean').trim()
// A union is the same union in any order.
const same = (a, b) => { const x = norm(a), y = norm(b); if (x === y) return true; const s = (t) => t.split(' | ').sort().join(' | '); return s(x.replace(/^\(|\)$/g, '')) === s(y.replace(/^\(|\)$/g, '')) }

/** The props a component's source declares: the members of its `...Props` interface or type literal, as { name: { type, optional } }. */
export function propsOf(text, name = '') {
  const sf = ts.createSourceFile('x.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), out = {}
  const pick = []
  sf.forEachChild((n) => {
    if (ts.isInterfaceDeclaration(n) && /Props$/.test(n.name.text)) pick.push([n.name.text, n.members])
    else if (ts.isTypeAliasDeclaration(n) && /Props$/.test(n.name.text) && ts.isTypeLiteralNode(n.type)) pick.push([n.name.text, n.type.members])
  })
  // A prop typed with a type declared in the same file (`color?: SwitchColors`) is compared by what the type is.
  const alias = {}
  sf.forEachChild((n) => { if (ts.isTypeAliasDeclaration(n) && !n.typeParameters) alias[n.name.text] = norm(n.type.getText(sf)) })
  const chosen = pick.find(([n]) => n === `${name}Props`) ?? pick[0]
  for (const m of chosen?.[1] ?? []) if (ts.isPropertySignature(m) && m.name && m.type) { const t = norm(m.type.getText(sf)); out[m.name.getText(sf)] = { type: alias[t] ?? t, optional: !!m.questionToken } }
  return out
}

/** Every prop the old component took is still taken, same name and type; props the generated shape passes to the root element (className, onClick...) are skipped. */
export function propsLost(before, after) {
  const lost = []
  for (const [k, p] of Object.entries(before)) {
    if (PASS_THROUGH.has(k) || DOM_HANDLERS.test(k) || /^(aria-|data-)/.test(k)) continue
    const q = after[k]
    if (!q) lost.push(`Prop ${k} is missing`)
    else if (p.type !== 'any' && !same(p.type, q.type)) lost.push(`Prop ${k} was ${p.type}, now ${q.type}`)
  }
  return lost
}

/** For a JavaScript component (no types): the props it destructures, with a literal default where it gives one. Types are not known, so only names and defaults are compared. */
export function propsOfJs(text, name = '') {
  const sf = ts.createSourceFile('x.jsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX), out = {}
  const fns = []
  const visit = (n) => {
    if ((ts.isFunctionDeclaration(n) && n.name && /^[A-Z]/.test(n.name.text)) || (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && /^[A-Z]/.test(n.name.text) && n.initializer && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer)))) fns.push([ts.isFunctionDeclaration(n) ? n.name.text : n.name.text, ts.isFunctionDeclaration(n) ? n : n.initializer])
    n.forEachChild(visit)
  }
  visit(sf)
  const fn = (fns.find(([n]) => n === name) ?? fns[0])?.[1]
  const pat = fn?.parameters?.[0]?.name
  if (pat && ts.isObjectBindingPattern(pat)) for (const el of pat.elements) if (!el.dotDotDotToken) out[(el.propertyName ?? el.name).getText(sf)] = { type: 'any', optional: true }
  return out
}

/** Why this component cannot be written as a design plus generated code, or null. The generated shape is a plain element tree with its own props: a component that wraps a
 *  library component (react-aria, Radix...), takes props it inherits from one, forwards a ref, or exports more than itself keeps its behaviour in code. */
export function cannotConvert(text, name = '', { resolved = false, own = () => false } = {}) {
  const sf = ts.createSourceFile('x.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const pkgImports = new Map() // local name -> package, for names imported from a package (not a relative file)
  sf.forEachChild((n) => {
    if (!ts.isImportDeclaration(n) || !ts.isStringLiteral(n.moduleSpecifier) || n.moduleSpecifier.text.startsWith('.')) return
    const pkg = n.moduleSpecifier.text, c = n.importClause
    if (!c || c.isTypeOnly) return
    if (c.name) pkgImports.set(c.name.text, pkg)
    if (c.namedBindings && ts.isNamedImports(c.namedBindings)) for (const e of c.namedBindings.elements) if (!e.isTypeOnly) pkgImports.set(e.name.text, pkg)
  })
  let why = null
  const visit = (n) => {
    if (why) return
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && /^[A-Z]/.test(n.tagName.getText(sf))) { const pkg = pkgImports.get(n.tagName.getText(sf).split('.')[0]); if (pkg && pkg !== 'react' && !own(pkg)) why = `It draws ${n.tagName.getText(sf)} from ${pkg}, so its behaviour lives in that library.` }
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && /^(svg|canvas|video|audio|iframe|input|textarea|select|form|dialog|details|summary|table)$/.test(n.tagName.getText(sf))) why = `It draws a <${n.tagName.getText(sf)}> element, which the design's layers cannot express.`
    if (ts.isCallExpression(n) && /^(forwardRef|React\.forwardRef)$/.test(n.expression.getText(sf))) { const el = /HTML(\w+)Element/.exec(n.getText(sf))?.[1]; if (el && !/^(Div|Button|Anchor|Label)$/.test(el)) why = `It forwards a ref to a ${el} element, and generated components draw a div.` }
    if (!resolved && ts.isInterfaceDeclaration(n) && /Props$/.test(n.name.text)) for (const h of n.heritageClauses ?? []) for (const t of h.types) { const e = t.expression.getText(sf); if (!/^(React\.)?(HTMLAttributes|ComponentPropsWithoutRef|ComponentProps|DOMAttributes|AriaAttributes)$/.test(e)) why = `Its props extend ${e}, which the design cannot list.` }
    n.forEachChild(visit)
  }
  visit(sf)
  if (why) return why
  const exported = []
  sf.forEachChild((n) => { const m = ts.canHaveModifiers(n) ? ts.getModifiers(n) : undefined; if (m?.some((x) => x.kind === ts.SyntaxKind.ExportKeyword) && (ts.isTypeAliasDeclaration(n) || ts.isVariableStatement(n) || ts.isFunctionDeclaration(n) || ts.isEnumDeclaration(n))) exported.push(ts.isVariableStatement(n) ? n.declarationList.declarations[0]?.name.getText(sf) : n.name?.text) })
  const extra = exported.filter((x) => x && x !== name && !/Props$/.test(x))
  return extra.length ? `It also exports ${extra.join(', ')}, which generated code does not.` : null
}

/** The component's props as the repository's own TypeScript sees them, including what its props type inherits from the repository's packages; members that come from React's or the DOM's
 *  own types are left out (the generated component takes those on its root element). Returns { props, from } or null when the program cannot be built. */
export function resolvedProps(dir, file, name) {
  try {
    const abs = join(dir, file), cfgPath = ts.findConfigFile(dirname(abs), ts.sys.fileExists, 'tsconfig.json')
    const cfg = cfgPath ? ts.parseJsonConfigFileContent(ts.readConfigFile(cfgPath, ts.sys.readFile).config, ts.sys, dirname(cfgPath)) : null
    const program = ts.createProgram({ rootNames: [abs], options: { ...(cfg?.options ?? {}), noEmit: true, skipLibCheck: true, jsx: ts.JsxEmit.Preserve, allowJs: false, types: [] } })
    const sf = program.getSourceFile(abs); if (!sf) return null
    const checker = program.getTypeChecker(); let decl = null
    sf.forEachChild((n) => { if ((ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) && n.name.text === `${name}Props`) decl = n })
    if (!decl) return null
    const props = {}, from = {}
    for (const sym of checker.getPropertiesOfType(checker.getTypeAtLocation(decl.name))) {
      const d = sym.declarations?.[0], f = d?.getSourceFile().fileName ?? ''
      if (/node_modules\/@types\/react\/|node_modules\/typescript\/lib\/|\/typescript\/lib\/lib\./.test(f)) continue
      const fl = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.InTypeAlias, ty = checker.getTypeOfSymbolAtLocation(sym, decl)
      // A union is written out member by member, so a type named in another file (`number | LoaderSizes`) is compared by what it is.
      const t = ty.isUnion() ? ty.types.filter((m) => !(m.flags & ts.TypeFlags.Undefined)).map((m) => checker.typeToString(m, undefined, fl)).join(' | ') : checker.typeToString(ty, undefined, fl)
      const text = /ReactPortal/.test(t) && /Iterable<(React\.)?ReactNode>/.test(t) ? 'React.ReactNode' : t // TypeScript writes ReactNode out as its parts
      props[sym.getName()] = { type: norm(text.replace(/\s*\|\s*undefined$/, '')), optional: !!(sym.flags & ts.SymbolFlags.Optional) }
      from[sym.getName()] = f.includes('node_modules/') ? f.split('node_modules/').pop().split('/').slice(0, 2).join('/') : 'this repository'
    }
    return { props, from }
  } catch { return null }
}

const camel = (k) => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase())
/** Claude sometimes writes a state's style on the state, or CSS names with dashes: both are put where the design keeps them (on the layer, camelCase) before anything is checked. */
export function repairSpec(spec) {
  if (!spec || typeof spec !== 'object') return spec
  const fix = (st) => (st && typeof st === 'object' ? Object.fromEntries(Object.entries(st).map(([k, v]) => [camel(k), v])) : st)
  const walk = (n) => ({ ...n, ...(n.style ? { style: fix(n.style) } : {}), ...(n.states ? { states: Object.fromEntries(Object.entries(n.states).map(([k, v]) => [k, fix(v)])) } : {}), children: (n.children ?? []).map(walk) })
  const root = spec.root ? walk(spec.root) : spec.root
  const states = (spec.states ?? []).map((st) => { const { style, ...rest } = st; if (style && root) root.states = { ...(root.states ?? {}), [st.id]: { ...fix(style), ...(root.states?.[st.id] ?? {}) } }; return rest })
  return { ...spec, root, states }
}

/** The keys the logic hook returns that no layer uses (`logic.key` never appears in the generated component): behaviour the original had and the converted one would drop. */
export function unusedLogicKeys(logicSource, tsxText) {
  const sf = ts.createSourceFile('l.ts', String(logicSource), ts.ScriptTarget.Latest, true), keys = []
  const visit = (n) => {
    if ((ts.isFunctionDeclaration(n) || ts.isVariableDeclaration(n)) && /^use\w*Logic$/.test(n.name?.getText(sf) ?? '')) {
      const body = n.body ?? n.initializer?.body
      const ret = []; const find = (m) => { if (ts.isReturnStatement(m) && m.expression && ts.isObjectLiteralExpression(m.expression)) ret.push(m.expression); if (!ts.isFunctionLike(m) || m === body) m.forEachChild(find) }
      if (body) { find(body); const last = ret[ret.length - 1]; for (const p of last?.properties ?? []) if (p.name) keys.push(p.name.getText(sf)) }
    }
    n.forEachChild(visit)
  }
  visit(sf)
  return keys.filter((k) => !new RegExp(`\\blogic\\.${k}\\b|\\blogic\\[['"]${k}['"]\\]`).test(tsxText))
}

/** Literal defaults a component's source gives its props where it destructures them (`{ size = "small", open = false }`): { name: value }. */
export function defaultsOf(text) {
  const sf = ts.createSourceFile('x.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), out = {}
  const lit = (e) => (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e) ? e.text : ts.isNumericLiteral(e) ? Number(e.text) : e.kind === ts.SyntaxKind.TrueKeyword ? true : e.kind === ts.SyntaxKind.FalseKeyword ? false : ts.isPrefixUnaryExpression(e) && e.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(e.operand) ? -Number(e.operand.text) : undefined)
  const visit = (n) => {
    if (ts.isObjectBindingPattern(n) && (ts.isParameter(n.parent) || (ts.isVariableDeclaration(n.parent) && n.parent.initializer?.getText(sf) === 'props'))) for (const el of n.elements) if (el.initializer && !el.dotDotDotToken) { const v = lit(el.initializer); if (v !== undefined) out[(el.propertyName ?? el.name).getText(sf).replace(/^["']|["']$/g, '')] = v }
    n.forEachChild(visit)
  }
  visit(sf)
  return out
}
/** Props whose original default is not the design's default. */
export const defaultsLost = (before, props) => Object.entries(before).filter(([k, v]) => { const p = (props ?? []).find((x) => x.name === k); return p && p.default !== v }).map(([k, v]) => `Prop ${k} lost its default ${JSON.stringify(v)}: set "default" on the prop (the component must behave the same when it is not passed)`)

export function convertPrompt({ name, files, props, problems = [], lang = 'ts' }) {
  return `Turn the React component ${name} into a design file plus a small logic hook. Reply with ONE \`\`\`alchemy-convert block of JSON and nothing else.

Rules:
- "spec": { "name": "${name}", "props": [...], "logic": true|false, "root": layer tree, "states": [{ "id", "name", "variant"? }] }. Layers: type frame | text | icon | component, each with id, name, style (CSS property names in camelCase, values as written in the styles; keep var(--token) references), children. A layer's text may be taken from a prop ("bind": "propName") and a layer may show only while a prop is set ("showWhen": "propName"). A prop value that changes the look is a variant: "variants": { "kind=secondary": { style } } on the layer, and a state { "id", "name", "variant": "kind=secondary" }.
- Every prop must be kept with the same name and type. These props and their types: ${JSON.stringify(props)}. Prop types: text, boolean, number, enum (with "values"), node, and custom ("ts": the exact TypeScript type text as listed above, for any type the others cannot express, such as: number | "xs" | "small"). Event handlers that DOM elements already have (onClick, onMouseDown, onKeyDown, onFocus, onBlur...) are passed to the root element automatically: do NOT list them as props. Other function props, or props that take a component, cannot be kept: then do not convert (see below).
- States drawn by the browser are states of the design named exactly: "Hover" (:hover), "Pressed" (:active), "Focus visible" (:focus-visible), "Focus" (:focus-within), with the style changes written on the layer that changes: "states": { "<state id>": { "outline": "none" } } (camelCase CSS names), never on the state list itself. Every CSS declaration in the compiled styles must exist in the design (the app compares them one by one and refuses a conversion that loses any, such as a focus ring). A condition on a prop (disabled, selected) is a variant state: {"id", "name", "variant": "disabled=true"}.
- A layer can take attributes, an inline style and an extra class from a prop or the logic hook: "attrs": {"data-testid": "logic.testId", "role": "logic.role"} (data-*, aria-*, role, id, title, tabIndex, type, href, target, rel, disabled, value, and event handlers such as "onKeyDown": "logic.onKeyDown" taken from the hook), "styleFrom": "logic.sizeStyle", "classFrom": "logic.extraClass". Use these so the hook's values reach the element; the generated component calls your hook as \`use${name}Logic(props)\` with all its props.
- A frame layer can draw content passed in with no element of its own: "slot": "children" (the layer is replaced by that value, so the DOM has no extra element). A frame can have "tag" (div, section, header, ul, li, p, h1-h6, nav, main, button, a, label...; a button or link root must be drawn with the tag, never a div with a click handler) or take its element type from a prop: "tagFrom": "elementType". The DOM must match the original exactly: same elements, same order, no wrappers added.
${lang === 'js' ? '' : `- Type the hook's parameter with the component's own props type (import type { ${name}Props } from "./${name}"); never use any.\n`}${lang === 'js' ? '- This is a JavaScript repository: write the logic hook as plain JavaScript (no types, no any) and do not give prop types you cannot see; the prop types listed are unknown (any), so use "text", "boolean", "number", "enum" or "node" as the component uses them.\n' : ''}- The logic file sits in the component's folder and may import from the component's existing files (hooks, helpers) with the same relative paths; the files below marked "context" are given so you can use them. Never copy a style value you cannot see.
- Anything that is not layout and looks (state, effects, handlers, computed values) goes in "logic": the source of a TypeScript file exporting \`use${name}Logic(props)\` that returns an object. Layers can use its values with "bind": "logic.name" or "showWhen": "logic.name". Set "logic": true when you write one.
- If the component cannot be expressed this way, reply {"reason": "<one plain sentence>"} instead of a spec.
- Keep every prop's default value (the value after = in the component's parameters) as the prop's "default". Never invent props, tokens or icons. Keep the look identical.
${problems.length ? `\nLast attempt was refused:\n${problems.map((p) => `- ${p}`).join('\n')}\n` : ''}
Files:
${files.map((f) => `--- ${f.path}${f.context ? ' (context, not changed)' : ''}\n${f.content}`).join('\n')}

\`\`\`alchemy-convert
{"spec": {...}, "logic": "..."}
\`\`\``
}

/** Converts one component. `files`: [{path, content}] of its source (component, styles). `verify(files)` returns problem lines (type check, tests); `compare()` (optional) returns difference lines
 *  from a story capture before and after, or []. Returns { status: 'converted', spec, files, logic } or { status: 'code-first', reason }. Writes nothing itself. */
export async function convertComponent({ name, files, askClaude, command, model = 'sonnet', cwd, verify, compare = null, tries = 3, generate = {}, resolve = null, own = () => false }) {
  const tsx = files.find((f) => /\.(tsx|jsx)$/.test(f.path) && !f.context && !/\.(stories|test|spec)\./.test(f.path))
  if (!tsx) return { status: 'code-first', reason: 'No component file to read.' }
  const lang = /\.jsx$/.test(tsx.path) ? 'js' : 'ts'
  const res = resolve && lang === 'ts' ? resolve(tsx.path, name) : null
  const stuck = cannotConvert(tsx.content, name, { resolved: !!res, own }); if (stuck) return { status: 'code-first', reason: stuck }
  const before = res?.props ?? (lang === 'js' ? propsOfJs(tsx.content, name) : propsOf(tsx.content, name)), problems = []; let last = null
  // A prop that comes from another library cannot be rebuilt by a design file: the behaviour behind it is in that library.
  const foreign = Object.entries(res?.from ?? {}).filter(([k, v]) => v !== 'this repository' && !PASS_THROUGH.has(k) && !DOM_HANDLERS.test(k) && !/^(aria-|data-)/.test(k)).map(([k, v]) => `${k} (${v})`)
  if (foreign.length) return { status: 'code-first', reason: `It takes props from another library: ${foreign.slice(0, 4).join(', ')}.` }
  for (let i = 0; i < tries; i++) {
    const turn = await askClaude({ cwd, command, model, timeoutMs: 240000, text: convertPrompt({ name, files, props: before, problems, lang }) })
    let obj
    try { obj = jsonBlock(turn.reply, 'alchemy-convert') } catch (e) { problems.splice(0, problems.length, e.message); continue }
    last = obj
    if (obj?.reason) return { status: 'code-first', reason: String(obj.reason).slice(0, 300) }
    if (!obj?.spec) { problems.splice(0, problems.length, 'No design in the reply.'); continue }
    if (obj.logic) { const hook = `use${name}Logic`, src = String(obj.logic); obj.logic = !new RegExp(`export\\s+(async\\s+)?(function|const)\\s+${hook}\\b|export\\s*\\{[^}]*\\b${hook}\\b`).test(src) && new RegExp(`\\b(function|const)\\s+${hook}\\b`).test(src) ? `${src}\nexport { ${hook} };\n` : src } // the generated component imports the hook by name
    const { spec } = normalise({ ...repairSpec(obj.spec), name, logic: !!obj.logic })
    const opts = { borderBox: false, ...(typeof generate === 'function' ? generate(spec) : generate) }, gen = generateComponent(spec, { ...opts, lang }), genTs = lang === 'js' ? generateComponent(spec, { ...opts, lang: 'ts' }) : gen, out = [...gen.files.filter((f) => !/\.stories\./.test(f.name))]
    const tsxOut = genTs.files.find((f) => f.name === `${name}.tsx`), logicName = `${name}.logic.${lang === 'js' ? 'js' : 'ts'}`
    const why = [...propsLost(before, propsOf(tsxOut?.content ?? '', name)), ...defaultsLost(defaultsOf(tsx.content), spec.props)]
    if (obj.logic && !/\blogic\./.test(tsxOut?.content ?? '')) why.push('The logic hook is not used by any layer, so what it does would be lost.')
    else if (lang === 'ts' && obj.logic && /:\s*any\b|<any>|\bas any\b/.test(String(obj.logic))) why.push('The logic hook uses any: type its parameter with the component props type.')
    else if (obj.logic) { const dropped = unusedLogicKeys(obj.logic, tsxOut?.content ?? ''); if (dropped.length) why.push(`The logic hook returns ${dropped.join(', ')}, which no layer uses: put each on the element it belongs to (attrs, styleFrom, classFrom, slot) or remove it, never drop behaviour the original had.`) }
    if (!why.length) {
      const paths = out.map((f) => ({ path: f.name, content: f.content }))
      if (obj.logic) paths.push({ path: logicName, content: String(obj.logic) })
      why.push(...((await verify(paths)) ?? []))
      if (!why.length && compare) why.push(...((await compare(paths)) ?? []))
      if (!why.length) return { status: 'converted', spec, files: gen.files, logic: obj.logic ? String(obj.logic) : null }
    }
    problems.splice(0, problems.length, ...why.slice(0, 8))
  }
  return { status: 'code-first', reason: `Not converted: ${problems[0] ?? 'the result could not be checked'}`, last }
}
export { diffCaptures }
