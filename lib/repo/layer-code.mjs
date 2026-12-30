// Change 36: the code for a layer added in the Build tab: JSX for the element (text or frame, with its children) and a style rule for each one that has styles.
// Icons, nested components and states are not written here (they need the system's own way of drawing them): the caller sends those to Claude.
import { cssOf } from '../component-spec.mjs'

const kebab = (k) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
const slug = (s) => String(s || 'layer').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'layer'
const escText = (t) => (/[{}<>]/.test(t) ? `{${JSON.stringify(t)}}` : t)

/** How a file takes its styles: { kind: 'module', name, file } for `import styles from './X.module.css'`, { kind: 'plain', file } for `import './X.css'`, else null. */
export function styleImport(code) {
  const m = /import\s+(\w+)\s+from\s+['"](\.[^'"]+\.module\.(?:css|scss))['"]/.exec(code)
  if (m) return { kind: 'module', name: m[1], file: m[2] }
  const p = /import\s+['"](\.[^'"]+\.(?:css|scss))['"]/.exec(code)
  return p ? { kind: 'plain', file: p[1] } : null
}

/** { jsx, rules: [{ selector, css }], imports: [{ name, from, named }] } for a layer and what is inside it, or { error }. `taken` is the set of class names the stylesheet already has (a new one never reuses them). */
export function layerCode(node, style, taken = new Set(), prefix = '', ctx = {}) {
  const rules = [], used = new Set(taken), imports = []
  const one = (n, ind) => {
    if (n.type === 'component') {
      const c = ctx.components?.[n.component]
      if (!c) return { error: `The component ${n.component || ''} could not be found in this system, so Claude writes this.` }
      if (!imports.some((x) => x.name === n.component)) imports.push({ name: n.component, from: c.from, named: c.named })
      const attrs = Object.entries(n.props ?? {}).filter(([k, v]) => /^[A-Za-z][\w-]{0,40}$/.test(k) && ['string', 'number', 'boolean'].includes(typeof v) && k !== 'children')
        .map(([k, v]) => (typeof v === 'string' ? `${k}=${JSON.stringify(v)}` : v === true ? k : `${k}={${JSON.stringify(v)}}`)).join(' ')
      const kids = typeof n.props?.children === 'string' ? escText(n.props.children) : ''
      return { jsx: kids ? `<${n.component}${attrs ? ' ' + attrs : ''}>${kids}</${n.component}>` : `<${n.component}${attrs ? ' ' + attrs : ''} />` }
    }
    if (n.type !== 'text' && n.type !== 'frame' && n.type !== 'icon') return { error: `A ${n.type} layer needs the system's own way of drawing it.` }
    if (n.type === 'icon' && !ctx.icons?.[n.icon]) return { error: `The icon ${n.icon || ''} could not be found in this system's icons, so Claude writes this.` }
    const stated = Object.entries(n.states ?? {}).filter(([, v]) => v && Object.keys(v).length)
    if (stated.some(([sid]) => !ctx.stateInfo?.[sid] || !ctx.rootSel)) return { error: 'A layer with its own states is written by Claude unless the preview has shown how each state looks in the code.' }
    let base = style.kind === 'plain' && prefix ? `${prefix}-${slug(n.name)}` : slug(n.name), name = base, i = 2; while (used.has(name)) name = `${base}-${i++}`
    used.add(name)
    const css = Object.keys(n.style ?? {}).length ? Object.entries(cssOf(n.style)) : []
    const cls = css.length || stated.length ? name : null
    if (cls) rules.push({ selector: `.${name}`, css: css.map(([k, v]) => `${kebab(k)}: ${v};`).join(' ') })
    for (const [sid, st] of stated) { // a layer made in a state: hidden otherwise, shown (and styled) when the component is in it
      const sc = Object.fromEntries(Object.entries(cssOf(st)).filter(([k]) => k !== 'boxSizing'))
      if (st.hidden === 'false' && !sc.display) sc.display = 'revert'
      if (!Object.keys(sc).length) continue
      const info = ctx.stateInfo[sid]
      rules.push({ selector: stateSelector({ state: info.kind, suffix: info.kind === 'attr' ? info.suffix : null, rootSel: ctx.rootSel, targetSel: '.' + name }), css: Object.entries(sc).map(([k, v]) => `${kebab(k)}: ${v};`).join(' ') })
    }
    const attr = cls ? (style.kind === 'module' ? ` className={${style.name}[${JSON.stringify(name)}]}` : ` className=${JSON.stringify(name)}`) : ''
    if (n.type === 'icon') { const j = svgJsx(ctx.icons[n.icon], attr); return j ? { jsx: j } : { error: 'That icon could not be turned into code, so Claude writes this.' } }
    if (n.type === 'text') return { jsx: `<span${attr}>${escText(n.text ?? '')}</span>` }
    const kids = []
    for (const c of n.children ?? []) { const r = one(c, ind + '  '); if (r.error) return r; kids.push(r.jsx) }
    return { jsx: kids.length ? `<div${attr}>\n${kids.map((k) => ind + '  ' + k.split('\n').join('\n')).join('\n')}\n${ind}</div>` : `<div${attr}></div>` }
  }
  const r = one(node, '')
  return r.error ? r : { jsx: r.jsx, rules, imports }
}

/** The rules as text to put at the end of a stylesheet. */
export const rulesText = (rules) => rules.map((r) => `${r.selector} { ${r.css} }`).join('\n')

const PSEUDO = { hover: ':hover', focus: ':focus-within', active: ':active' } // as the generator and the preview read a state named Hover, Focus or Pressed: pointer over, inside, or down on the component

/** The style rule for a layer in a browser state: the component's own element (the root) in that state, and the layer inside it. `rootSel` and `targetSel` are class selectors (`.a.b`). */
/** The selector of a state's rule: the component's element in the state, and the layer inside it. */
export const stateSelector = ({ state, rootSel, targetSel, suffix = null }) => `${rootSel}${suffix ?? PSEUDO[state]}${targetSel && targetSel !== rootSel ? ' ' + targetSel : ''}`

export function stateRule({ state, rootSel, targetSel, style, suffix = null }) {
  if (!suffix && !PSEUDO[state]) return { error: 'That state is not a browser state.' }
  const css = Object.entries(cssOf(style ?? {})).filter(([k]) => k !== 'boxSizing').map(([k, v]) => `${kebab(k)}: ${v};`).join(' ')
  if (!css) return { error: 'Nothing to write.' }
  return { text: `${rootSel}${suffix ?? PSEUDO[state]}${targetSel && targetSel !== rootSel ? ' ' + targetSel : ''} { ${css} }` }
}

/** A class selector for what classOf found: `.a.b`, or the module's local class. */
export const selectorOf = (c, importName) => (c.error ? null : c.plain ? '.' + c.plain.join('.') : c.module === importName ? '.' + c.name : null)


const camel = (a) => (/^(data|aria)-/.test(a) ? a : a === 'class' ? 'className' : a.replace(/[-:]([a-z])/g, (_, c) => c.toUpperCase()))
/** An icon's svg text as a JSX element carrying `attr` (a className attribute, or ''). Null when it holds anything that is not plain markup. */
export function svgJsx(svg, attr = '') {
  const t = String(svg ?? '').replace(/<\?xml[^>]*>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>/g, '').trim()
  if (!/^<svg[\s>]/i.test(t) || /<(script|style|foreignObject)|on\w+\s*=/i.test(t) || t.length > 20000) return null
  const out = t.replace(/<(\/?)([A-Za-z][\w:-]*)([^>]*?)(\/?)>/g, (m, close, tag, attrs, self) => {
    if (close) return `</${tag}>`
    const a = [...attrs.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)].filter(([, k]) => k !== 'style' && !(k === 'class' && attr && tag.toLowerCase() === 'svg') && !/^xmlns:/.test(k) && k !== 'xmlns' && k !== 'version')
      .map(([, k, v]) => `${camel(k)}=${JSON.stringify(v)}`)
    return `<${tag}${tag.toLowerCase() === 'svg' ? attr : ''}${tag.toLowerCase() === 'svg' && !/aria-hidden/.test(attrs) ? ' aria-hidden="true"' : ''}${a.length ? ' ' + a.join(' ') : ''}${self ? ' /' : ''}>`
  })
  return out.replace(/\s*\n\s*/g, '')
}

const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Take declarations out of the rule written for `selector` (matched ignoring spacing); the rule goes if nothing is left. Returns { text } or { error }. `props` are CSS names (`font-weight`). */
export function removeDecls(cssText, selector, props) {
  const re = new RegExp(`(^|\\n|\\})(\\s*)${esc(selector).replace(/\\? /g, '\\s+')}\\s*\\{([^{}]*)\\}`)
  const m = re.exec(cssText)
  if (!m) return { error: 'The rule for this state is not in the stylesheet, so Claude changes it.' }
  const decls = m[3].split(';').map((d) => d.trim()).filter(Boolean)
  const keep = decls.filter((d) => !props.includes(d.split(':')[0].trim().toLowerCase()))
  if (keep.length === decls.length) return { error: 'None of those styles is in the rule.' }
  const start = m.index + m[1].length, end = m.index + m[0].length
  const rule = keep.length ? `${m[2]}${selector} { ${keep.join('; ')}; }` : ''
  let out = cssText.slice(0, start) + rule + cssText.slice(end)
  if (!keep.length) out = out.replace(/\n{3,}/g, '\n\n').replace(/^\n/, '')
  return { text: out }
}

/** Put declarations in the rule for `selector`: the same properties are taken out of an existing rule first, and the new ones follow as a rule of their own (later wins). */
export function setRule(cssText, selector, css) {
  const props = Object.keys(css)
  const had = removeDecls(cssText, selector, props)
  const base = had.text ?? cssText
  return `${base}${base.endsWith('\n') || !base ? '' : '\n'}${selector} { ${props.map((k) => `${k}: ${css[k]};`).join(' ')} }\n`
}
