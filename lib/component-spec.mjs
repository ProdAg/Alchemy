// The draft of a new component (Change 27): a small JSON tree the builder edits, the browser undoes and redoes, plain code turns into
// JSX for the live preview, and Claude turns into the real component on Save. Pure functions only, shared by the browser and the server.

export const MAX_NODES = 120, MAX_DEPTH = 10, MAX_STATES = 12
export const NAME_RE = /^[A-Z][A-Za-z0-9]{0,39}$/
export const NODE_TYPES = ['frame', 'text', 'icon', 'component']
export const MAX_PROPS = 30, PROP_TYPES = ['text', 'boolean', 'number', 'enum', 'node', 'custom']
/** A custom prop type is TypeScript type text written as in the source (`number | "xs" | "small"`): plain type syntax only, nothing that imports or runs. */
export const TS_TYPE = /^[\w\s"'|&<>\[\]{}:;,.?()=*\-]{1,300}$/
export const tsTypeOk = (t) => typeof t === 'string' && TS_TYPE.test(t) && !/\bimport\b|\btypeof\b|\/\*|\/\//.test(t)
export const PROP_REF = /^(logic\.)?[A-Za-z][A-Za-z0-9]{0,39}$/
export const PASS_THROUGH = new Set(['className', 'style', 'ref', 'key', 'id', 'onClick', 'role', 'title', 'tabIndex'])
/** The style keys a node may hold, each a CSS value as text: a typed value or a link such as var(--space-4). `layout` is row, column or none. */
export const STYLE_KEYS = ['layout', 'alignItems', 'justifyContent', 'gap', 'flexWrap', 'width', 'height', 'minWidth', 'maxWidth', 'flex', 'padding', 'margin',
  'opacity', 'borderRadius', 'background', 'borderWidth', 'borderStyle', 'borderColor', 'boxShadow', 'overflow',
  'color', 'font', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'textAlign', 'hidden',
  'minHeight', 'maxHeight', 'alignSelf', 'flexGrow', 'flexShrink', 'position', 'top', 'right', 'bottom', 'left', 'zIndex', 'cursor', 'fill', 'stroke', 'fontStyle', 'textTransform', 'textDecoration', 'whiteSpace', 'textOverflow',
  'outline', 'outlineOffset', 'transform', 'pointerEvents', 'boxSizing', 'order', 'backdropFilter', 'filter', 'transition', 'gridTemplateColumns', 'backgroundImage', 'userSelect']

// What a style value may contain. Nothing that ends a rule or starts a URL, a script or markup.
const SAFE_VALUE = /^[\w\s#%.,()\-+/*'"]*$/
const BAD_VALUE = /url\s*\(|expression|javascript|@import|<|>|\\|;|\{|\}/i
export const safeValue = (v) => typeof v === 'string' && v.length <= 200 && SAFE_VALUE.test(v) && !BAD_VALUE.test(v)

let counter = 0
export const newId = () => `n${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`

export const node = (type, extra = {}) => ({ id: newId(), type, name: { frame: 'Frame', text: 'Text', icon: 'Icon', component: 'Component' }[type], style: {}, states: {}, children: [], ...extra })
export const blank = (name = '') => ({
  version: 1, name, description: '', relations: '', code: '', states: [],
  root: node('frame', { name: 'Root', style: { layout: 'row', alignItems: 'center', gap: '8px', padding: '8px 16px' } }),
})

/** A copy that is safe to use: unknown keys and unsafe values dropped, sizes capped. `problems` lists what was wrong, [] when nothing. */
export function normalise(input) {
  const problems = []
  const s = input && typeof input === 'object' ? input : {}
  let count = 0
  const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '')
  const states = (Array.isArray(s.states) ? s.states : []).slice(0, MAX_STATES).map((x) => ({
    id: text(x?.id, 20) || newId(), name: text(x?.name, 40).trim(), description: text(x?.description, 600),
    ...(typeof x?.variant === 'string' && /^[A-Za-z][A-Za-z0-9]{0,39}=[\w .-]{1,40}$/.test(x.variant) ? { variant: x.variant } : {}), // a state that is a prop value ("kind=secondary"): drawn when the prop has it
  })).filter((x) => x.name)
  const stateIds = new Set(states.map((x) => x.id))
  const clean = (n, depth) => {
    if (!n || typeof n !== 'object' || !NODE_TYPES.includes(n.type)) { problems.push('A layer had no usable type.'); return null }
    if (++count > MAX_NODES) { problems.push(`More than ${MAX_NODES} layers; the rest were left out.`); return null }
    const keep = (style, where) => Object.fromEntries(Object.entries(style && typeof style === 'object' ? style : {}).filter(([k, v]) => {
      if (!STYLE_KEYS.includes(k)) return false
      if (!safeValue(String(v))) { problems.push(`${where}: the ${k} value "${String(v).slice(0, 30)}" is not allowed.`); return false }
      return String(v) !== ''
    }).map(([k, v]) => [k, String(v)]))
    const out = {
      id: text(n.id, 30) || newId(), type: n.type, name: text(n.name, 60) || n.type,
      style: keep(n.style, text(n.name, 30) || n.type),
      states: Object.fromEntries(Object.entries(n.states && typeof n.states === 'object' ? n.states : {}).filter(([k]) => stateIds.has(k)).map(([k, v]) => [k, keep(v, `${text(n.name, 30) || n.type} (state)`)])),
      children: [],
    }
    if (n.base && typeof n.base === 'object') out.base = keep(n.base, `${text(n.name, 30) || n.type} (code)`) // the style the design's code gives this layer, so only the user's changes are applied on top
    if (n.type === 'text' || (n.type === 'frame' && typeof n.text === 'string' && n.text)) out.text = text(n.text, 400)
    if (n.placeholderStyle && typeof n.placeholderStyle === 'object') out.placeholderStyle = Object.fromEntries(Object.entries(n.placeholderStyle).filter(([k, v]) => ['color','fontFamily','fontSize','fontWeight','fontStyle','letterSpacing','opacity'].includes(k) && typeof v === 'string' && v.length < 200 && !/[;{}<>]/.test(v)))
    if (typeof n.baseText === 'string' && n.text !== undefined) out.baseText = text(n.baseText, 400)
    if (typeof n.placeholder === 'string') { out.placeholder = text(n.placeholder, 200); if (typeof n.basePlaceholder === 'string') out.basePlaceholder = text(n.basePlaceholder, 200) } // an input's placeholder text; basePlaceholder is what the code has
    if (typeof n.bind === 'string' && PROP_REF.test(n.bind) && (n.type === 'text' || n.type === 'frame')) out.bind = n.bind // the layer's text comes from a prop (or the logic hook: logic.x)
    if (typeof n.showWhen === 'string' && PROP_REF.test(n.showWhen)) out.showWhen = n.showWhen // the layer is drawn only while this prop (or logic value) is set
    // Values the logic hook (or a prop) puts on a layer: attributes (data-testid, aria-*, role, id...), the inline style, and extra class names.
    if (n.attrs && typeof n.attrs === 'object') { const a = Object.fromEntries(Object.entries(n.attrs).slice(0, 40).filter(([k, v]) => /^(data-[a-z][\w-]{0,40}|aria-[a-z]{1,30}|on[A-Z][A-Za-z]{1,30}|role|id|title|tabIndex|htmlFor|name|type|href|target|rel|disabled|value|autoFocus|download)$/.test(k) && typeof v === 'string' && PROP_REF.test(v))); if (Object.keys(a).length) out.attrs = a }
    if (n.type === 'frame') {
      if (typeof n.slot === 'string' && PROP_REF.test(n.slot)) out.slot = n.slot // the layer draws this prop (or logic value) itself, with no element of its own: the content passed in
      if (typeof n.tag === 'string' && /^(div|section|article|header|footer|nav|main|aside|span|ul|ol|li|p|h[1-6]|figure|figcaption|blockquote|address|button|a|label)$/.test(n.tag)) out.tag = n.tag
      if (typeof n.tagFrom === 'string' && PROP_REF.test(n.tagFrom)) out.tagFrom = n.tagFrom // the element type comes from a prop (polymorphic components)
    }
    if (typeof n.styleFrom === 'string' && PROP_REF.test(n.styleFrom)) out.styleFrom = n.styleFrom
    if (typeof n.classFrom === 'string' && PROP_REF.test(n.classFrom)) out.classFrom = n.classFrom
    if (n.variants && typeof n.variants === 'object') { const v = Object.fromEntries(Object.entries(n.variants).slice(0, 60).filter(([k]) => /^[A-Za-z][\w-]{0,40}=[\w .-]{1,40}$/.test(k)).map(([k, x]) => [k, keep(x, `${text(n.name, 30) || n.type} (${k})`)])); if (Object.keys(v).length) out.variants = v } // style changes when a prop has a value: "kind=secondary"
    if (n.svg === true) out.svg = true
    if (n.type === 'icon') { out.icon = text(n.icon, 80); if (n.baseIcon) out.baseIcon = text(n.baseIcon, 80) } // baseIcon: the icon the design's code draws
    if (n.type === 'component') {
      out.component = text(n.component, 60)
      out.props = Object.fromEntries(Object.entries(n.props && typeof n.props === 'object' ? n.props : {}).slice(0, 30).filter(([k, v]) => /^[A-Za-z][\w-]{0,40}$/.test(k) && ['string', 'number', 'boolean'].includes(typeof v)).map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 200) : v]))
    }
    if (depth < MAX_DEPTH && Array.isArray(n.children) && (n.type === 'frame' || n.type === 'component')) out.children = n.children.map((c) => clean(c, depth + 1)).filter(Boolean)
    return out
  }
  const root = clean(s.root, 1) ?? blank().root
  const name = text(s.name, 40).trim()
  if (name && !NAME_RE.test(name)) problems.push('The name must start with a capital letter and use only letters and numbers.')
  const propNames = new Set()
  const props = (Array.isArray(s.props) ? s.props : []).slice(0, MAX_PROPS).map((x) => {
    const name = text(x?.name, 40); if (!/^[A-Za-z][A-Za-z0-9]{0,39}$/.test(name) || propNames.has(name) || PASS_THROUGH.has(name)) return null
    propNames.add(name)
    const type = PROP_TYPES.includes(x?.type) ? x.type : 'text', p = { name, type }
    if (type === 'custom') { if (!tsTypeOk(x.ts)) return null; p.ts = x.ts.trim() }
    if (type === 'enum') { const values = (Array.isArray(x.values) ? x.values : []).slice(0, 20).map((v) => text(String(v), 40)).filter((v) => /^[\w .-]{1,40}$/.test(v)); if (!values.length) return null; p.values = [...new Set(values)] }
    if (x?.default !== undefined) { const d = x.default; if (type === 'boolean' && typeof d === 'boolean') p.default = d; else if (type === 'number' && typeof d === 'number' && Number.isFinite(d)) p.default = d; else if (type === 'custom' && (typeof d === 'string' || typeof d === 'number' || typeof d === 'boolean')) p.default = typeof d === 'string' ? text(d, 200) : d; else if ((type === 'text' || type === 'enum') && typeof d === 'string' && d.length <= 200 && (type === 'text' || p.values.includes(d))) p.default = d }
    return p
  }).filter(Boolean)
  const out = { version: 1, name, description: text(s.description, 600), relations: text(s.relations, 1500), code: text(s.code, 20000), states, root }
  if (props.length) out.props = props
  if (s.logic === true) out.logic = true // the component has a hand-written <Name>.logic.ts (a hook), never overwritten by the generator
  return { spec: out, problems }
}

/**
 * Make a design the AI wrote usable here: a style value that links a token the system doesn't have is dropped, an icon that isn't in the
 * library becomes the first icon (or the layer goes when there are none), a component layer for a component that doesn't exist goes.
 */
export function sanitiseDraft(spec, { tokens, icons, components }) {
  const ok = (v) => [...String(v).matchAll(/var\(\s*--([\w-]+)/g)].every((m) => tokens.has(m[1]))
  const style = (st) => Object.fromEntries(Object.entries(st).filter(([, v]) => ok(v)))
  const walk = (n) => {
    const kids = n.children.map(walk).filter(Boolean)
    if (n.type === 'icon') { if (!icons.length) return null; if (!icons.includes(n.icon)) n = { ...n, icon: icons[0] } }
    if (n.type === 'component' && !components.includes(n.component)) return null
    return { ...n, style: style(n.style), states: Object.fromEntries(Object.entries(n.states).map(([k, v]) => [k, style(v)])), children: kids }
  }
  return { ...spec, root: { ...walk(spec.root), type: 'frame' } }
}

/** A short signature of an icon's drawing (its path data, spaces ignored), so a drawn <svg> can be matched to a library icon. The draft page computes the same. */
export function svgSignature(svg) {
  const d = [...String(svg).matchAll(/\sd="([^"]+)"/g)].map((m) => m[1]).join('|').replace(/\s+/g, '')
  if (!d) return ''
  let n = 5381
  for (let i = 0; i < d.length; i++) n = ((n * 33) ^ d.charCodeAt(i)) >>> 0
  return n.toString(36)
}

/** Accessibility results from the preview (axe): a clean, small copy, [] when nothing usable. */
export function cleanA11y(list) {
  const t = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').slice(0, n) : '')
  return (Array.isArray(list) ? list : []).slice(0, 20).map((v) => ({
    id: t(v?.id, 60), impact: ['minor', 'moderate', 'serious', 'critical'].includes(v?.impact) ? v.impact : 'moderate', help: t(v?.help, 200),
    nodes: (Array.isArray(v?.nodes) ? v.nodes : []).slice(0, 3).map((n) => ({ html: t(n?.html, 220), why: t(n?.why, 300) })),
  })).filter((v) => v.id && v.help)
}
/** The results as lines for a prompt, or '' when there are none. */
export const a11yText = (list) => cleanA11y(list).map((v) => `- ${v.help} (${v.id}, ${v.impact})${v.nodes.length ? `: ${v.nodes.map((n) => `${n.html}${n.why ? ` [${n.why}]` : ''}`).join(' | ')}` : ''}`).join('\n')

// ---- tree operations (all return a new tree) ----
export const find = (n, id) => { if (n.id === id) return n; for (const c of n.children) { const f = find(c, id); if (f) return f } return null }
export const parentOf = (n, id) => { for (const c of n.children) { if (c.id === id) return n; const f = parentOf(c, id); if (f) return f } return null }
export const count = (n) => 1 + n.children.reduce((a, c) => a + count(c), 0)
export const depthOf = (n) => 1 + Math.max(0, ...n.children.map(depthOf))
export const mapNode = (n, id, fn) => (n.id === id ? fn(n) : { ...n, children: n.children.map((c) => mapNode(c, id, fn)) })
export const addChild = (root, parentId, child, at) => mapNode(root, parentId, (p) => {
  const kids = [...p.children]; kids.splice(at ?? kids.length, 0, child); return { ...p, children: kids }
})
export const removeNode = (root, id) => (root.id === id ? root : { ...root, children: root.children.filter((c) => c.id !== id).map((c) => removeNode(c, id)) })
export const moveNode = (root, id, by) => {
  const p = parentOf(root, id); if (!p) return root
  const i = p.children.findIndex((c) => c.id === id), j = i + by
  if (j < 0 || j >= p.children.length) return root
  return mapNode(root, p.id, (q) => { const kids = [...q.children]; [kids[i], kids[j]] = [kids[j], kids[i]]; return { ...q, children: kids } })
}
/** Drop a layer `where` ('before' | 'after' | 'inside') another. Refuses the root, a layer into itself, a non-container, and the limits. */
export const placeNode = (root, id, targetId, where) => {
  const n = find(root, id); if (!n || id === root.id || id === targetId || find(n, targetId)) return root
  const rest = removeNode(root, id), t = find(rest, targetId); if (!t) return root
  let parent = t, at
  if (where !== 'inside' && t.id !== rest.id) { parent = parentOf(rest, t.id); at = parent.children.findIndex((c) => c.id === t.id) + (where === 'after' ? 1 : 0) }
  if (parent.type !== 'frame' && parent.type !== 'component') return root
  const out = addChild(rest, parent.id, n, at)
  return depthOf(out) > MAX_DEPTH ? root : out
}
const fresh = (n) => ({ ...n, id: newId(), children: n.children.map(fresh) })
export const duplicate = (root, id) => {
  const p = parentOf(root, id), n = find(root, id); if (!p || !n) return { root, id: null }
  const copy = fresh(n)
  return { root: addChild(root, p.id, copy, p.children.findIndex((c) => c.id === id) + 1), id: copy.id }
}
/** Can another layer go in? Only frames and components hold layers, and the tree has limits. */
export const canAdd = (root, parentId) => { const p = find(root, parentId); return !!p && (p.type === 'frame' || p.type === 'component') && count(root) < MAX_NODES && depthOf(root) < MAX_DEPTH }

/** A node's style in a state: its own, with the state's changes on top. `stateId` null is the default state. */
/** The layer fields for an element of the real story: its own lines as written (a token stays var(--token)), else what the browser computed when that is not just a default.
 *  Shorthands are read both ways: `padding` or its sides (also `padding-inline` and `padding-block`), `border` or its parts, `border-radius` or its corners. */
export function realStyle(declared = {}, computed = {}) {
  const dull = new Set(['', 'normal', 'auto', 'none', '0px', 'visible', 'start', 'static', 'nowrap', 'rgba(0, 0, 0, 0)', 'initial', 'inherit'])
  const clean = (v) => (v && !/[;{}<>]/.test(v) ? String(v).trim().slice(0, 200) : '')
  const top = (t) => { const out = []; let d = 0, cur = ''; for (const ch of String(t ?? '')) { if (ch === '(') d++; if (ch === ')') d--; if (/\s/.test(ch) && !d) { if (cur) out.push(cur); cur = '' } else cur += ch } if (cur) out.push(cur); return out }
  const pick = (...props) => { for (const p of props) { const d = clean(declared[p]); if (d) return d } for (const p of props) { const c = clean(computed[p]); if (c && !dull.has(c)) return c } return '' }
  const pairOf = (v) => { const t = top(v); return t.length > 1 ? [t[0], t[1]] : [t[0], t[0]] }
  // four sides: the shorthand if one is written, else the sides (a logical pair fills two of them), else what the browser computed
  const quad = (short, sides, inline, block) => {
    if (clean(declared[short])) return clean(declared[short])
    const [bs, be] = pairOf(declared[block]), [is, ie] = pairOf(declared[inline])
    const w = [declared[sides[0]] ?? bs, declared[sides[1]] ?? ie, declared[sides[2]] ?? be, declared[sides[3]] ?? is]
    if (!w.some(Boolean)) { const c = clean(computed[short]); return c && !dull.has(c) ? c : '' }
    const v = w.map((x, i) => clean(x) || clean(computed[sides[i]]) || '0px')
    return v.every((x) => x === v[0]) ? v[0] : v[0] === v[2] && v[1] === v[3] ? `${v[0]} ${v[1]}` : v.join(' ')
  }
  const STYLES = new Set(['none', 'hidden', 'dotted', 'dashed', 'solid', 'double', 'groove', 'ridge', 'inset', 'outset'])
  const border = (() => {
    const t = top(declared.border ?? declared['border-top'])
    let width = clean(declared['border-width'] ?? declared['border-top-width']), style = clean(declared['border-style'] ?? declared['border-top-style']), color = clean(declared['border-color'] ?? declared['border-top-color'])
    if (t.length) { const at = t.findIndex((x) => STYLES.has(x)); if (at >= 0) { width = width || t.slice(0, at).join(' '); style = style || t[at]; color = color || t.slice(at + 1).join(' ') } else { width = width || t[0]; style = style || t[1] || ''; color = color || t.slice(2).join(' ') } }
    const real = computed['border-top-style'] && computed['border-top-style'] !== 'none'
    if (!real && !(style && style !== 'none')) return {}
    return { borderWidth: width || clean(computed['border-top-width']), borderStyle: style || clean(computed['border-top-style']), borderColor: color || clean(computed['border-top-color']) }
  })()
  const flex = computed.display === 'flex' || computed.display === 'inline-flex' || /flex/.test(declared.display ?? '')
  const bg = (() => { const d = clean(declared['background-color']) || (top(declared.background).length === 1 ? clean(declared.background) : ''); return d || (() => { const c = clean(computed['background-color']); return c && !dull.has(c) ? c : '' })() })()
  const out = {
    layout: computed.display === 'grid' || declared.display === 'grid' ? 'grid' : flex ? flexDirection(declared['flex-direction'] || computed['flex-direction']) : '',
    alignItems: flex ? flexAlign(pick('align-items'), 'align') : '', justifyContent: flex ? flexAlign(pick('justify-content'), 'justify') : '', flexWrap: flex ? pick('flex-wrap') : '', gap: pick('gap', 'column-gap'),
    width: pick('width'), height: pick('height'), minWidth: pick('min-width'), maxWidth: pick('max-width'),
    padding: quad('padding', ['padding-top', 'padding-right', 'padding-bottom', 'padding-left'], 'padding-inline', 'padding-block'),
    margin: quad('margin', ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'], 'margin-inline', 'margin-block'),
    opacity: computed.opacity === '1' ? clean(declared.opacity) : pick('opacity'),
    borderRadius: quad('border-radius', ['border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius']),
    background: bg, ...border,
    boxShadow: pick('box-shadow'), overflow: pick('overflow'), color: pick('color'), fontFamily: pick('font-family'), fontSize: pick('font-size'), fontWeight: pick('font-weight'),
    lineHeight: pick('line-height'), letterSpacing: pick('letter-spacing'), textAlign: pick('text-align'),
    minHeight: pick('min-height'), maxHeight: pick('max-height'), alignSelf: pick('align-self'), flexGrow: computed['flex-grow'] === '0' ? clean(declared['flex-grow']) : pick('flex-grow'), flexShrink: computed['flex-shrink'] === '1' ? clean(declared['flex-shrink']) : pick('flex-shrink'),
    position: pick('position'), top: pick('top'), right: pick('right'), bottom: pick('bottom'), left: pick('left'), zIndex: pick('z-index'), cursor: pick('cursor'), fill: clean(declared.fill) || (computed.__svg ? clean(computed.fill) : ''), stroke: clean(declared.stroke) || (computed.__svg ? clean(computed.stroke) : ''),
    outline: clean(declared.outline), outlineOffset: clean(declared['outline-offset']), transform: pick('transform'), pointerEvents: pick('pointer-events'), boxSizing: pick('box-sizing'), order: clean(declared.order), backdropFilter: clean(declared['backdrop-filter']), filter: pick('filter'), transition: clean(declared.transition), gridTemplateColumns: clean(declared['grid-template-columns']), backgroundImage: clean(declared['background-image']), userSelect: clean(declared['user-select']),
    fontStyle: pick('font-style'), textTransform: pick('text-transform'), textDecoration: pick('text-decoration-line', 'text-decoration'), whiteSpace: pick('white-space'), textOverflow: pick('text-overflow'),
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v))
}
/** `row` or `column`, with `-reverse` kept: the layout field offers it, so reading it back must not lose it. */
export const flexDirection = (v) => { const x = String(v ?? '').trim(); return x === 'column' || x === 'column-reverse' || x === 'row-reverse' ? x : 'row' }
/** The value of align-items (`align`) or justify-content (`justify`) as one of the options the fields offer: `normal` is what the browser does when nothing is set (stretch for align, start for justify), `start`/`end`/`left`/`right` are the same boxes as flex-start/flex-end. */
export function flexAlign(v, axis) {
  const x = String(v ?? '').trim()
  if (!x) return ''
  if (x === 'normal') return axis === 'align' ? 'stretch' : 'flex-start'
  if (x === 'start' || x === 'self-start' || x === 'left') return 'flex-start'
  if (x === 'end' || x === 'self-end' || x === 'right') return 'flex-end'
  return x
}
/** A layer's style once the real element has been read: the real values replace the design's older copy, and a value the real element does not have is dropped, not shown from that copy. A value the user changed since the last save (`saved` differs) stays. */
export function takeReal(style = {}, fill = {}, saved = null) {
  const mine = (k) => saved && style[k] !== (saved ?? {})[k]
  const out = { ...style }
  for (const k of Object.keys(out)) if (!(k in fill) && !mine(k)) delete out[k]
  for (const [k, v] of Object.entries(fill)) if (!mine(k)) out[k] = v
  return out
}
export const styleIn = (n, stateId) => ({ ...n.style, ...(stateId ? n.states?.[stateId] ?? {} : {}) })
/** Set (or with '' remove) one style key in a state. */
export const setStyle = (n, stateId, key, value) => {
  const put = (st) => { const x = { ...st }; if (value === '' || value == null) delete x[key]; else x[key] = value; return x }
  return stateId ? { ...n, states: { ...n.states, [stateId]: put(n.states?.[stateId] ?? {}) } } : { ...n, style: put(n.style) }
}

/** The CSS (as an object) for a style. `layout` row or column makes a flex box. */
export function cssOf(style) {
  const css = {}
  for (const [k, v] of Object.entries(style)) {
    if (k === 'layout' || k === 'hidden') continue
    if (!STYLE_KEYS.includes(k) || !safeValue(v) || v === '') continue
    css[k] = v
  }
  if (/^(row|column)(-reverse)?$/.test(style.layout ?? '')) { css.display = 'flex'; css.flexDirection = style.layout }
  if (style.layout === 'grid') css.display = 'grid'
  if (css.borderWidth && !css.borderStyle) css.borderStyle = 'solid'
  if (style.hidden === 'true') css.display = 'none' // hidden in this state; a state can set it back to 'false' to show a layer the default hides
  css.boxSizing = 'border-box'
  return css
}

const q = (v) => JSON.stringify(v)
const kebab = (k) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
const PSEUDO = [[/hover/i, ':hover'], [/press|activ|click/i, ':active'], [/focus/i, ':focus-within']]
// Left to the pointer: a state named Hover, Pressed or Focus applies when the pointer is over, down on, or inside the component (state null = the default view).
function pseudoRules(spec, state) {
  const rules = []
  if (!state) for (const s of spec.states ?? []) {
    const ps = PSEUDO.find(([re]) => re.test(s.name))?.[1]; if (!ps) continue
    const each = (n) => {
      const a = cssOf(styleIn(n, null)), b = cssOf(styleIn(n, s.id)), d = []
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[k] !== b[k]) d.push(`${kebab(k)}: ${String(b[k] ?? 'revert').replace(/[{};<>]/g, '')} !important`)
      if (d.length) rules.push(`[data-id=${q(spec.root.id)}]${ps}${n.id === spec.root.id ? '' : ` [data-id=${q(n.id)}]`} { ${d.join('; ')} }`)
      n.children.forEach(each)
    }
    each(spec.root)
  }
  return rules
}
/**
 * For a design drawn by its own code: the layers' styles as CSS on the elements the code marks with data-id, so the layers and the code are two
 * views of one design. A layer's style wins over the code's own for the same property.
 */
export function layerSheet(spec, state = null, icons = {}) {
  const rules = []
  const each = (n) => {
    const base = n.base ? cssOf(n.base) : {}, now = cssOf(styleIn(n, state))
    const d = Object.entries(now).filter(([k, v]) => k !== 'boxSizing' && base[k] !== v).map(([k, v]) => `${kebab(k)}: ${String(v).replace(/[{};<>]/g, '')} !important`)
    if (d.length) rules.push(`[data-id=${q(n.id)}] { ${d.join('; ')} }`)
    // An icon changed from the one the code draws: that icon is drawn over it, in the same colour.
    if (n.type === 'icon' && n.baseIcon && n.icon && n.icon !== n.baseIcon && /^data:image\/svg\+xml[;,]/.test(icons[n.icon] ?? '')) {
      const u = JSON.stringify(icons[n.icon]) // a quoted string: ; { } are harmless in it, and the picture itself is URL-encoded
      rules.push(`[data-id=${q(n.id)}] { background: currentColor !important; -webkit-mask: url(${u}) center / contain no-repeat !important; mask: url(${u}) center / contain no-repeat !important }`, `[data-id=${q(n.id)}] > * { display: none !important }`)
    }
    n.children.forEach(each)
  }
  each(spec.root)
  return [...rules, ...pseudoRules(spec, state)].join('\n')
}

/**
 * The elements a design's code draws (reported by the draft page as a tree of { id, type, name, style, text, children }, the style being what
 * the code gives each element) merged into the design's layers: the layers follow the code's structure and keep the user's own changes
 * (a layer's style, states and name). Returns the new design, or null when nothing changed.
 */
export function mergeDerived(spec, tree, { known = null, gone = null, keepText = false } = {}) {
  // `known` is every id the code drew last time: a layer of the design that is not in it was added in the builder and is not in the code yet, so it stays.
  // `gone` is the code's layers the user deleted in the builder and has not saved yet: they stay deleted.
  const inTree = new Set(); const walkIds = (d) => { inTree.add(d.id); (d.children ?? []).forEach(walkIds) }; walkIds(tree)
  const old = new Map(); const seen = (n) => { old.set(n.id, n); n.children.forEach(seen) }; seen(spec.root)
  const build = (d) => {
    const o = old.get(d.id), keepType = o && ((o.type === 'icon' && d.type !== 'icon') || o.type === 'component')
    const n = o ? { ...o, type: keepType ? o.type : d.type, base: d.style } : { id: d.id, type: d.type, name: d.name, style: { ...d.style }, base: d.style, states: {} }
    // A style the user has not changed follows what the code draws now: a report that differs (a layer redrawn after another was added) is not an edit to write to the files.
    if (o?.base && typeof o.base === 'object') { const st = { ...(o.style ?? {}) }; for (const k of new Set([...Object.keys(o.base), ...Object.keys(d.style ?? {})])) if ((o.style?.[k] ?? '') === (o.base[k] ?? '')) { const v = d.style?.[k]; if (v !== undefined && v !== '') st[k] = v; else delete st[k] } n.style = st }
    if (d.svg) n.svg = true; else delete n.svg // a drawn icon the code makes as an <svg>: its colour is `color` or `fill`
    // The saved copy (keepText): the preview already shows the user's unsaved text, so the text it reports is not the saved text; a layer the saved copy has keeps its own.
    if (keepText && o && typeof o.text === 'string' && (n.type === 'text' || (n.type === 'frame' && d.text))) { n.text = o.text; n.baseText = o.baseText ?? o.text }
    else if (n.type === 'text') { n.text = o?.type === 'text' && typeof o.baseText === 'string' && o.text !== o.baseText ? o.text : (d.text ?? o?.text ?? ''); n.baseText = d.text ?? n.text } // a text the user changed stays changed until it is written
    else if (n.type === 'frame' && d.text) n.text = o?.text && o.text !== o.baseText ? o.text : d.text // a frame with text of its own (a button): a changed text stays changed
    else delete n.text
    if (n.type === 'frame' && d.text) n.baseText = d.text; else if (n.type !== 'text') delete n.baseText
    if (d.placeholderStyle && typeof d.placeholderStyle === 'object') n.placeholderStyle = { ...d.placeholderStyle, ...(o?.placeholderStyle && JSON.stringify(o.placeholderStyle) !== JSON.stringify(o.basePlaceholderStyle ?? o.placeholderStyle) ? o.placeholderStyle : {}) }, n.basePlaceholderStyle = d.placeholderStyle; else { delete n.placeholderStyle; delete n.basePlaceholderStyle }
    if (typeof d.placeholder === 'string') { n.placeholder = typeof o?.placeholder === 'string' && o.placeholder !== o.basePlaceholder ? o.placeholder : d.placeholder; n.basePlaceholder = d.placeholder } else { delete n.placeholder; delete n.basePlaceholder } // a placeholder the user changed stays changed
    if (d.type === 'icon' && d.icon) { n.type = 'icon'; n.icon = o?.type === 'icon' && o.icon && o.icon !== o.baseIcon ? o.icon : d.icon; n.baseIcon = d.icon } // a changed icon stays changed
    let kids = keepType ? [] : (d.children ?? []).filter((c) => !gone?.has(c.id)).map(build)
    if (known?.size && o && !keepType) (o.children ?? []).forEach((c, i) => { if (!known.has(c.id) && !inTree.has(c.id)) kids.splice(Math.min(i, kids.length), 0, c) })
    return { ...n, children: kids }
  }
  const next = normalise({ ...spec, root: build(tree) }).spec
  return JSON.stringify(next) === JSON.stringify(normalise(spec).spec) ? null : next
}
const lit = (o) => `{ ${Object.entries(o).map(([k, v]) => `${k}: ${q(v)}`).join(', ')} }`
const ident = (s) => String(s).replace(/[^A-Za-z0-9_]/g, '_')

/**
 * The JSX of a draft, for the live preview. `parts` says where each real component lives (`{ Button: { file: 'src/Button.tsx' } }`, a
 * path in the repository) and `icons` has each icon's picture (a data address). `state` is the state to draw (null: default).
 * `lead` is the lines the page needs first (the system's global styles). Anything not found is drawn as a labelled box.
 */
export function toJsx(spec, { parts = {}, icons = {}, state = null, lead = '', wrapClass = '', depth = '../../' } = {}) {
  const used = new Map()
  const compVar = (name) => {
    const p = parts[name]; if (!p) return null
    if (!used.has(name)) used.set(name, { name, v: `C_${ident(name)}`, m: `M_${ident(name)}`, file: p.file })
    return used.get(name).v
  }
  const walk = (n, pad) => {
    const css = lit(cssOf(styleIn(n, state)))
    // The key changes with the style, so the element is made again: React can leave stale longhands behind when a shorthand like `font` changes.
    const attrs = `key={${q(css)}} data-layer=${q(n.name)} data-id=${q(n.id)} style={${css}}`
    const kids = n.children.map((c) => walk(c, `${pad}  `)).join('\n')
    if (n.type === 'text') return `${pad}<span ${attrs}>{${q(n.text ?? '')}}</span>`
    if (n.type === 'icon') {
      const src = icons[n.icon]
      // Drawn as a mask filled with the current colour, so the icon takes the layer's colour as a real icon component does (an <img> would stay black).
      const m = src ? `url("${src}") center / contain no-repeat` : ''
      return src ? `${pad}<span key={${q(css)}} role="img" aria-label=${q(n.icon)} data-layer=${q(n.name)} data-id=${q(n.id)} style={${lit({ display: 'inline-block', flex: 'none', width: '16px', height: '16px', backgroundColor: 'currentColor', WebkitMask: m, mask: m, ...cssOf(styleIn(n, state)) })}} />`
        : `${pad}<span ${attrs}>{${q(`[${n.icon || 'icon'}]`)}}</span>`
    }
    if (n.type === 'component') {
      const C = compVar(n.component)
      // Some components (Loader) fill their parent (height: 100%), so a wrapper with no size draws them at zero. A flex box with a small minimum gives them room and never shrinks the others.
      const st = styleIn(n, state)
      if (C && !st.width && !st.height) { const css2 = lit({ ...cssOf(st), display: cssOf(st).display === 'none' ? 'none' : 'flex', minWidth: 24, minHeight: 24 }); return `${pad}<div key={${q(css2)}} data-layer=${q(n.name)} data-id=${q(n.id)} style={${css2}}>${kids ? `\n${pad}  <${C} ${Object.entries(n.props ?? {}).map(([k, v]) => `${k}={${q(v)}}`).join(' ')}>\n${kids}\n${pad}  </${C}>\n${pad}` : `<${C} ${Object.entries(n.props ?? {}).map(([k, v]) => `${k}={${q(v)}}`).join(' ')} />`}</div>` }
      const props = Object.entries(n.props ?? {}).map(([k, v]) => `${k}={${q(v)}}`).join(' ')
      if (!C) return `${pad}<div ${attrs}>{${q(`${n.component || 'Component'} (not found)`)}}${kids ? `\n${kids}\n${pad}` : ''}</div>`
      return kids ? `${pad}<div ${attrs}>\n${pad}  <${C} ${props}>\n${kids}\n${pad}  </${C}>\n${pad}</div>` : `${pad}<div ${attrs}><${C} ${props} /></div>`
    }
    return kids ? `${pad}<div ${attrs}>\n${kids}\n${pad}</div>` : `${pad}<div ${attrs} />`
  }
  const body = walk(spec.root, '      ')
  // Left to the pointer: a state named Hover, Pressed or Focus applies when the pointer is over, down on, or inside the component (state null = the default view).
  const rules = pseudoRules(spec, state)
  const sheet = rules.length ? `\n      <style>{${q(rules.join('\n'))}}</style>` : ''
  const imports = [...used.values()].map((u) => `import * as ${u.m} from ${q(`${depth}${u.file.replace(/\.(tsx?|jsx?|mjs)$/, '')}`)}\nconst ${u.v} = ${u.m}.default ?? ${u.m}[${q(u.name)}]`).join('\n')
  return `import React from 'react'\n${lead}${imports}\n\nexport default function App() {\n  return (\n    <div ${wrapClass ? `className=${q(wrapClass)} ` : ''}style={{ background: 'transparent', display: 'flex', alignItems: 'flex-start' }}>${sheet}\n${body}\n    </div>\n  )\n}\n`
}

/** What the user changed between two copies of a design, as short lines Claude can act on (an edit to a saved component needs only these, not the whole design).
 *  Returns { lines, structural }: `structural` is true when layers or states were added, removed or renamed (so stories need a look too). */
export function diffSpecs(before, after) {
  const lines = [], added = []; let structural = false
  const flat = (n, parent, out = new Map()) => { out.set(n.id, { n, parent }); (n.children ?? []).forEach((c) => flat(c, n.id, out)); return out }
  const a = flat(before.root, null), b = flat(after.root, null)
  const label = (n) => `"${n.name || n.type}"`
  // Where an added layer sits among its siblings, in words: with the parent's gap and direction this decides what the user sees.
  const where = (n, parent) => { const sib = b.get(parent)?.n.children ?? [], i = sib.findIndex((c) => c.id === n.id); return sib.length < 2 ? 'its only child' : i === 0 ? `first, before ${label(sib[1])}` : i === sib.length - 1 ? `last, after ${label(sib[i - 1])}` : `between ${label(sib[i - 1])} and ${label(sib[i + 1])}` }
  for (const [id, { n, parent }] of b) {
    const o = a.get(id)?.n
    if (!o) { structural = true; added.push({ type: n.type, name: n.name, text: n.text ?? '', parent: b.get(parent)?.n.name || b.get(parent)?.n.type || '', position: where(n, parent) }); lines.push(`Add ${n.type} layer ${label(n)} (id ${id}) inside ${label(b.get(parent)?.n ?? n)}, ${where(n, parent)}: ${JSON.stringify({ style: n.style, states: n.states, text: n.text, icon: n.icon, component: n.component })}`); continue }
    if (o.name !== n.name) { structural = true; lines.push(`Rename layer ${label(o)} (id ${id}) to ${label(n)}`) }
    for (const k of new Set([...Object.keys(o.style ?? {}), ...Object.keys(n.style ?? {})])) if ((o.style ?? {})[k] !== (n.style ?? {})[k]) lines.push(`Layer ${label(n)} (id ${id}): ${k} ${(o.style ?? {})[k] === undefined ? 'is now' : `${(o.style ?? {})[k]} becomes`} ${(n.style ?? {})[k] === undefined ? '(remove it)' : (n.style ?? {})[k]}`)
    for (const sid of new Set([...Object.keys(o.states ?? {}), ...Object.keys(n.states ?? {})])) for (const k of new Set([...Object.keys((o.states ?? {})[sid] ?? {}), ...Object.keys((n.states ?? {})[sid] ?? {})])) if (((o.states ?? {})[sid] ?? {})[k] !== ((n.states ?? {})[sid] ?? {})[k]) lines.push(`Layer ${label(n)} (id ${id}), in state ${sid}: ${k} is now ${((n.states ?? {})[sid] ?? {})[k] ?? '(remove it)'}`)
    if ((o.text ?? '') !== (n.text ?? '')) lines.push(`Layer ${label(n)} (id ${id}): text becomes ${JSON.stringify(n.text ?? '')}`)
    for (const k of new Set([...Object.keys(o.placeholderStyle ?? {}), ...Object.keys(n.placeholderStyle ?? {})])) if ((o.placeholderStyle ?? {})[k] !== (n.placeholderStyle ?? {})[k]) lines.push(`Layer ${label(n)} (id ${id}): the placeholder text's ${k} becomes ${(n.placeholderStyle ?? {})[k] ?? '(remove it)'}`)
    if ((o.placeholder ?? '') !== (n.placeholder ?? '')) lines.push(`Layer ${label(n)} (id ${id}): placeholder text becomes ${JSON.stringify(n.placeholder ?? '')}`)
    if ((o.icon ?? '') !== (n.icon ?? '')) lines.push(`Layer ${label(n)} (id ${id}): icon becomes ${n.icon ?? '(none)'}`)
    if ((b.get(id).parent ?? '') !== (a.get(id).parent ?? '') || JSON.stringify((n.children ?? []).map((c) => c.id)) !== JSON.stringify((o.children ?? []).map((c) => c.id))) { structural = true; lines.push(`Layer ${label(n)} (id ${id}): children are now ${(n.children ?? []).map((c) => label(c)).join(', ') || '(none)'}, in this order`) }
  }
  for (const [id, { n }] of a) if (!b.has(id)) { structural = true; lines.push(`Remove layer ${label(n)} (id ${id})`) }
  const sa = new Map((before.states ?? []).map((s) => [s.id, s])), sb = new Map((after.states ?? []).map((s) => [s.id, s]))
  for (const [id, s] of sb) { const o = sa.get(id); if (!o) { structural = true; lines.push(`Add state ${s.name}: ${s.description || '(no description)'}`) } else if (o.name !== s.name || (o.description ?? '') !== (s.description ?? '')) { structural = true; lines.push(`State ${o.name} is now ${s.name}: ${s.description || '(no description)'}`) } }
  for (const [id, s] of sa) if (!sb.has(id)) { structural = true; lines.push(`Remove state ${s.name}`) }
  if ((before.description ?? '') !== (after.description ?? '')) lines.push(`Description is now: ${after.description}`)
  if ((before.relations ?? '') !== (after.relations ?? '')) lines.push(`How states relate is now: ${after.relations}`)
  if ((before.code ?? '') !== (after.code ?? '')) { structural = true; lines.push('The design\'s code changed: use the design below as the whole truth for behaviour.') }
  return { lines: lines.slice(0, 80), structural, added }
}

/** The design as the code draws it: the saved design without any layer the code does not have (`real` is the ids the story reports). What Save compares the new design with, so a layer made here and not in the code is an addition even if the saved copy somehow holds it. */
export function asDrawn(saved, real) {
  if (!real?.size) return saved
  const drop = (n) => ({ ...n, children: (n.children ?? []).filter((c) => real.has(c.id)).map(drop) })
  return { ...saved, root: drop(saved.root) }
}

/**
 * The unsaved edits to layers the code already draws (default state), against the saved copy: `edits` (layer id -> CSS property -> value; `<id>::placeholder` for the
 * placeholder's look), `keys` (CSS property -> the design's own key), `values` (design key -> value), `hidden` layer ids and `attrs` (text and placeholder changes).
 * `real` is the ids the story draws. The Build tab's preview draws these only while the tab is open, and Save writes them to the files.
 */
export function liveEditsOf(spec, baseline, real) {
  const was = new Map(); const seen = (n) => { was.set(n.id, n); (n.children ?? []).forEach(seen) }; seen(baseline.root)
  const edits = {}, keys = {}, values = {}, hidden = [], attrs = []
  const kebab = (k) => k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())
  const visit = (n) => {
    const b = was.get(n.id)
    if (b && real.has(n.id)) {
      const css = {}, kk = {}, vv = {}
      for (const [k, v] of Object.entries(n.style ?? {})) {
        if (!v || v === (b.style ?? {})[k]) continue
        if (k === 'hidden') { if (v === 'true') hidden.push(n.id); continue }
        if (k === 'layout') { for (const [p, x] of Object.entries(v === 'none' ? { display: 'block' } : v === 'grid' ? { display: 'grid' } : { display: 'flex', 'flex-direction': v })) { css[p] = x; kk[p] = k } vv[k] = v; continue }
        css[kebab(k)] = v; kk[kebab(k)] = k; vv[k] = v
      }
      if (Object.keys(css).length) { edits[n.id] = css; keys[n.id] = kk; values[n.id] = vv }
      const ph = {}; for (const [k, v] of Object.entries(n.placeholderStyle ?? {})) if (v && v !== (b.placeholderStyle ?? {})[k]) ph[kebab(k)] = v
      if (Object.keys(ph).length) edits[`${n.id}::placeholder`] = ph
      if (typeof n.text === 'string' && n.text !== (b.text ?? '')) attrs.push({ id: n.id, name: 'text', value: n.text })
      if (typeof n.placeholder === 'string' && n.placeholder !== (b.placeholder ?? '')) attrs.push({ id: n.id, name: 'placeholder', value: n.placeholder })
    }
    ;(n.children ?? []).forEach(visit)
  }
  visit(spec.root)
  return { edits, keys, values, hidden, attrs }
}
