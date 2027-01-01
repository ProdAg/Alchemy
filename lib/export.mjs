// "Push to code": turns a system (import plus edits) into files that apps can use, and checks them by reading them back.
import { exprCss, parseTree } from './expr.mjs'
import { createHash } from 'node:crypto'
import { build, isTextStyle, textStyleText, isMix, mixText, LAYER } from './model.mjs'
import { rgbParts, parseValue, EditError } from './edits.mjs'
import { isBroken, slug, inSectionOrder } from './view.mjs'

// A layer's value goes by the same name in code as the normal one: that is how it takes its place.
export const cssName = (id, css) => '--' + (css ? id : id.replace(LAYER, '$2').replace(/[^A-Za-z0-9_-]/g, '-'))

const WEIGHT = { thin: 100, hairline: 100, 'extra-light': 200, 'ultra-light': 200, light: 300, normal: 400, regular: 400, book: 400, medium: 500, 'semi-bold': 600, 'demi-bold': 600, bold: 700, 'extra-bold': 800, 'ultra-bold': 800, black: 900, heavy: 900, 'extra-black': 950, 'ultra-black': 950 }
const BRACE = /^\{([^{}"]+)\}$/
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

function colourText(c) {
  if (c.alpha === undefined || c.alpha === 1) return c.hex
  const { rgb } = rgbParts(c.hex)
  return `rgba(${rgb.join(', ')}, ${c.alpha})`
}

/** One imported (dotted-name) value as CSS. References become var(), so they stay linked in the app. */
function cssValue(raw, type) {
  if (typeof raw === 'string') {
    const ref = raw.match(BRACE)
    if (ref) return `var(${cssName(ref[1], false)})`
    if (type === 'fontWeight') return String(WEIGHT[raw] ?? raw)
    return type === 'fontFamily' ? family(raw) : raw
  }
  if (typeof raw === 'number') return String(raw)
  if (Array.isArray(raw)) {
    if (type === 'cubicBezier') return `cubic-bezier(${raw.join(', ')})`
    if (type === 'fontFamily') return raw.map(family).join(', ')
    // A gradient is a list of stops: use it inside linear-gradient(), which also sets the direction.
    if (type === 'gradient') return raw.map((s) => `${cssValue(s.color, 'color')} ${Math.round(s.position * 10000) / 100}%`).join(', ')
    return raw.map((v) => cssValue(v, type)).join(', ')
  }
  if ('hex' in raw) return colourText(raw)
  if (isMix(raw)) return mixText(raw, (c) => cssValue(c, 'color'))
  if ('unit' in raw) return `${raw.value}${raw.unit}`
  if (isTextStyle(raw)) {
    // CSS's font shorthand. It has no place for letter spacing, which gets a property of its own beside it.
    const { letterSpacing, ...font } = raw
    return textStyleText(font, (v, key) => cssValue(v, key === 'fontFamily' || key === 'fontWeight' ? key : typeof v === 'number' ? 'number' : 'dimension'))
  }
  if ('offsetX' in raw) return [raw.offsetX, raw.offsetY, raw.blur, raw.spread].map((v) => cssValue(v, 'dimension')).concat(cssValue(raw.color, 'color'), raw.inset ? ['inset'] : []).join(' ')
  throw new Error(`Cannot write a ${type} value as CSS`)
}
const family = (name) => (/^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+|inherit)$/i.test(name) || /^["'].*["']$/.test(name) || name.includes(',') ? name : /^[A-Za-z-]+$/.test(name) ? name : `"${name.replaceAll('"', '')}"`)

/** Nothing written into a stylesheet may end the rule early or make an app load something. */
function unsafe(value) {
  const bare = value.replace(/"[^"]*"|'[^']*'/g, '""')
  return /[;{}<>\\@]|\/\*|url\s*\(|expression\s*\(/i.test(bare) || /\n\s*\}/.test(value)
}

const squash = (s) => s.replace(/\s+/g, ' ').trim()

/** A CSS literal in the shared token format, or null when the format has no way to hold it. */
function standard(text, type) {
  const t = squash(text)
  try {
    if (type === 'color') {
      const named = { transparent: 'rgba(0, 0, 0, 0)', white: '#ffffff', black: '#000000' }[t.toLowerCase()]
      return parseValue('color', named ?? t, false)
    }
    if (['dimension', 'duration', 'number', 'cubicBezier'].includes(type)) return parseValue(type, type === 'cubicBezier' ? t : t, false)
    if (type === 'fontFamily') return t.split(',').map((x) => x.trim().replace(/^["']|["']$/g, ''))
    if (type === 'shadow') return parseValue('shadow', t, false)
  } catch (e) { if (!(e instanceof EditError)) throw e }
  return null
}

const sheet = (selector, lines) => `${selector} {\n${lines.map(([n, v]) => `  ${n}: ${v};`).join('\n')}\n}\n`
const BREAKPOINT = /^sets\.([^.]+)\.(.+)$/

/**
 * Everything a push would write, without writing it.
 * `raws` maps token id to the raw (unresolved) value and formula of the system as it stands now.
 */
const named = (ids) => `${ids.slice(0, 12).join(', ')}${ids.length > 12 ? ` and ${ids.length - 12} more` : ''}.`

export const DEFAULT_OPTIONS = { layout: 'one', json: true }

export function checkOptions(options) {
  if (!['one', 'sections'].includes(options?.layout) || typeof options.json !== 'boolean') throw new EditError('Unknown export options.')
  return { layout: options.layout, json: options.json }
}

export function prepare(system, raws, options = DEFAULT_OPTIONS) {
  const { layout, json } = checkOptions(options)
  const css = !!system.css
  const omitted = []
  const rows = [] // one per token that goes into the stylesheets
  for (const t of system.tokens) {
    if (isBroken(t)) { omitted.push({ id: t.id, why: t.status === 'circular' ? 'its links go round in a loop' : 'it points to something that does not exist', broken: true }); continue }
    const e = raws.get(t.id)
    const breakpoint = !css && t.id.match(BREAKPOINT)
    const name = cssName(breakpoint ? breakpoint[2] : t.id, css)
    const own = e.formula ? (e.formula.expr ? exprCss(parseTree(e.formula.expr), (id) => cssName(id, css)) : `calc(var(${cssName(e.formula.ref, css)}) * ${e.formula.multiply})`) : e.raw === null || e.raw === undefined ? null : css ? squash(e.raw) : cssValue(e.raw, t.type)
    // A CSS import keeps each theme as CSS text; a dotted-name import keeps it in the token format, like its main value.
    const themes = Object.fromEntries(Object.keys(t.themes).map((n) => [n, css ? squash(String(e.themes[n])) : cssValue(e.themes[n], t.type)]))
    // A text style's letter spacing is written beside it, in the same places.
    const spacing = (raw) => (!css && isTextStyle(raw) && raw.letterSpacing !== undefined ? cssValue(raw.letterSpacing, 'dimension') : null)
    const extra = { name: `${name}-letter-spacing`, own: spacing(e.raw), themes: Object.fromEntries(Object.keys(t.themes).map((n) => [n, spacing(e.themes?.[n])]).filter(([, v]) => v !== null)) }
    const spaced = extra.own !== null || Object.keys(extra.themes).length > 0
    if ([own, ...Object.values(themes), ...(spaced ? [extra.own, ...Object.values(extra.themes)] : [])].some((v) => v !== null && unsafe(v))) { omitted.push({ id: t.id, why: 'its value could not be written safely into a stylesheet' }); continue }
    rows.push({ token: t, entry: e, name, own, themes, set: breakpoint ? breakpoint[1] : null, ...(spaced ? { extra } : {}) })
  }
  // Anything pointing at a token that is left out would point at nothing in the app, so it is left out too.
  for (let again = true; again;) {
    again = false
    const gone = new Set(omitted.map((o) => o.id))
    for (let i = rows.length - 1; i >= 0; i--) {
      const t = rows[i].token
      const target = [...t.refs, ...Object.values(t.themes).flatMap((v) => v.refs ?? [])].find((r) => gone.has(r))
      if (target) { omitted.push({ id: t.id, why: `it points to ${target}, which is left out` }); rows.splice(i, 1); again = true }
    }
  }
  const written = rows.flatMap((r) => [r, ...(r.extra ? [{ ...r.extra, set: r.set }] : [])])
  const clash = written.filter((r, i) => written.findIndex((x) => x.name === r.name && x.set === r.set) !== i)
  if (clash.length) throw new EditError(`Two tokens would get the same CSS name: ${clash[0].name}. Rename one, then push again.`)

  const header = `/* ${system.name}: ${system.run}. Written by alchemy-2; changes made here are overwritten by the next push. */\n`
  const beside = (r) => [r, ...(r.extra ? [r.extra] : [])]
  const declarations = (list) => list.flatMap(beside).filter((r) => r.own !== null).map((r) => [r.name, r.own])
  const themed = (list, theme) => list.flatMap(beside).filter((r) => theme in r.themes).map((r) => [r.name, r.themes[theme]])
  /** One stylesheet holding exactly these tokens, with their theme values. */
  const stylesheet = (list) => {
    let text = header + sheet(':root', declarations(list))
    // On the top element, so that links declared there follow the theme too.
    for (const theme of system.themes) {
      const lines = themed(list, theme)
      if (lines.length) text += `\n/* Theme "${theme}": add class="theme-${slug(theme)}" to the <html> element. */\n${sheet(`:root.theme-${slug(theme)}`, lines)}`
    }
    return text
  }
  const main = rows.filter((r) => !r.set)
  const files = {}
  const counts = {}
  const add = (name, text, count) => { files[name] = text; counts[name] = count }
  if (layout === 'one') add('tokens.css', stylesheet(main), `${main.length} tokens`)
  else {
    // One file per section header that has something to push; tokens.css loads them, so apps keep one entry file.
    const headings = inSectionOrder(new Set(main.map((r) => r.token.heading)), (h) => main.find((r) => r.token.heading === h).token.headingFrom)
    const names = headings.map((h) => `${slug(h)}.css`)
    if (names.includes('tokens.css')) throw new EditError('A section header would overwrite tokens.css.')
    add('tokens.css', `${header}/* Load this one file: it loads the section files beside it, so keep the folder together. */\n${names.map((n) => `@import "./${n}";`).join('\n')}\n`, `loads ${names.length} files`)
    headings.forEach((h, i) => { const list = main.filter((r) => r.token.heading === h); add(names[i], stylesheet(list), `${list.length} tokens`) })
  }
  const sets = [...new Set(rows.filter((r) => r.set).map((r) => r.set))]
  const sizeFiles = {} // each set's own file, screen sizes and layers alike
  const layers = sets.filter((s) => s.startsWith('layer_'))
  for (const set of sets) {
    const list = rows.filter((r) => r.set === set)
    if (layers.includes(set)) {
      const cls = `layer-${slug(set.slice(6))}`
      sizeFiles[set] = `${cls}.css`
      if (files[sizeFiles[set]] !== undefined) throw new EditError(`Two sections would both be written to ${sizeFiles[set]}. Rename one, then push again.`)
      // The first block must not outrank a theme, so it applies only where no theme class is chosen.
      const noTheme = ':not([class^="theme-"]):not([class*=" theme-"])'
      let text = `${header}/* Optional layer "${set.slice(6)}": load after tokens.css and add class="${cls}" to the <html> element, beside any theme class.\n   It changes only what it declares; for a theme it says nothing about, the normal values apply. */\n`
      if (declarations(list).length) text += sheet(`:root.${cls}${noTheme}`, declarations(list))
      for (const theme of system.themes) if (themed(list, theme).length) text += `\n${sheet(`:root.${cls}.theme-${slug(theme)}`, themed(list, theme))}`
      add(sizeFiles[set], text, `${list.length} tokens`)
      continue
    }
    // Named after its own header when files follow headers; otherwise after the set in the import.
    sizeFiles[set] = layout === 'sections' ? `${slug(list[0].token.heading)}.css` : `sizes-${slug(set)}.css`
    if (files[sizeFiles[set]] !== undefined) throw new EditError(`Two sections would both be written to ${sizeFiles[set]}. Rename one, then push again.`)
    add(sizeFiles[set], `${header}/* Larger screen sizes "${set}". The source gives no screen width, so nothing switches this on.\n   Wrap it in a media query of your choosing, after tokens.css. */\n${sheet(':root', declarations(list))}`, `${list.length} tokens`)
  }

  // The shared token format. It cannot hold every CSS value, so anything it can't is listed, not bent to fit.
  const cssOnly = []
  const mixes = []
  const byId = new Map(system.tokens.map((t) => [t.id, t]))
  const isMultiple = (v) => typeof v === 'number' || (typeof v === 'string' && byId.get(v.slice(1, -1))?.type === 'number')
  const leaves = new Map()
  // A link in the token file couldn't say "the layer's value", so layers stay in their CSS.
  const layered = rows.filter((r) => r.set?.startsWith('layer_'))
  for (const r of json ? rows.filter((x) => !layered.includes(x)) : []) {
    const { token: t, entry: e } = r
    let value = null
    if (e.formula) value = standard(t.value, 'dimension')
    else if (!css) value = e.raw
    else if (e.raw !== null && e.raw !== undefined) {
      const alias = squash(e.raw).match(/^var\(\s*--([\w-]+)\s*\)$/)
      value = alias ? `{${alias[1]}}` : standard(t.value, t.type)
    }
    if (value !== null && t.type === 'typography' && !(isTextStyle(value) && value.letterSpacing !== undefined && isMultiple(value.lineHeight))) value = null
    // The shared format has no calculated colours, and a worked-out one would not be what the source says.
    if (isMix(value)) { mixes.push(t.id); value = null }
    if (value === null || t.type === 'other') { cssOnly.push(t.id); continue }
    leaves.set(t.id, { $type: t.type, $value: value, ...(e.formula || r.token.themes && Object.keys(r.themes).length ? { $extensions: { alchemy: { ...(e.formula ? { formula: e.formula } : {}), ...(Object.keys(r.themes).length ? { themes: r.themes } : {}) } } } : {}) })
  }
  // A link in the token file must have its target there too.
  for (let again = true; again;) {
    again = false
    for (const [id, leaf] of leaves) {
      const targets = [...JSON.stringify(leaf.$value).matchAll(/"\{([^{}"]+)\}"/g)].map((m) => m[1])
      if (targets.some((x) => !leaves.has(x))) { leaves.delete(id); cssOnly.push(id); again = true }
    }
  }
  const tree = {}
  for (const [id, leaf] of leaves) {
    const path = css ? [id] : id.split('.')
    let node = tree
    for (const step of path.slice(0, -1)) node = node[step] ??= {}
    node[path.at(-1)] = leaf
  }
  if (json) add('tokens.json', JSON.stringify(tree, null, 2) + '\n', `${leaves.size} tokens`)

  const warnings = []
  if (layout === 'sections') warnings.push('The section headers are the tool’s own grouping, not something your source states. Each becomes a file; apps should load tokens.css and keep the folder together.')
  if (system.id.endsWith('inferred')) warnings.push('This import’s tokens were inferred by AI and have known errors. See Problems.')
  const sizes = sets.filter((s) => !layers.includes(s))
  if (sizes.length) warnings.push(`Larger screen sizes are written to separate files and are not switched on: ${sizes.join(', ')}.`)
  if (layers.length) warnings.push(`Optional layers have their own files and are off until you add their class: ${layers.map((s) => sizeFiles[s]).join(', ')}.${json ? ' Their values are not in the token file.' : ''}`)
  if (system.tokens.some((t) => t.contexts || t.responsive)) warnings.push('Variant and screen-size values recorded on inferred tokens are not applied; only each token’s main value is.')
  if (rows.some((r) => r.token.type === 'gradient')) warnings.push('Gradients are written as their stops. Use them inside linear-gradient() with a direction.')
  const styles = json ? cssOnly.filter((id) => byId.get(id).type === 'typography') : []
  if (styles.length) warnings.push(`${styles.length} text style${styles.length === 1 ? ' is' : 's are'} in the CSS only: the shared token format needs letter spacing, and line height as a multiple of the size. ${named(styles)}`)
  if (mixes.length) warnings.push(`${mixes.length} colour mix${mixes.length === 1 ? ' is' : 'es are'} left out of the token file, whose format has no way to hold them. The CSS has them: ${named(mixes)}`)
  if (cssOnly.length) warnings.push(`${cssOnly.length} tokens are in the CSS only, because the shared token format cannot hold their values.`)

  // What each token comes to, used to describe the next push's changes.
  const snapshot = Object.fromEntries(rows.map((r) => [r.token.importedId, { id: r.token.id, name: r.name, set: r.set, value: [r.own, ...Object.entries(r.themes).map(([n, v]) => `${n}: ${v}`)].join(' | ') }]))
  const result = { files, counts, sizeFiles, options: { layout, json }, omitted, cssOnly, warnings, snapshot, rows, byId, total: system.tokens.length, included: rows.length }
  verify(system, result)
  return { ...result, fingerprint: createHash('sha256').update(JSON.stringify([files, omitted])).digest('hex') }
}

/** What changed since the last push. Renaming or removing breaks apps that use the old name. */
export function changesSince(previous, snapshot, files = null) {
  const before = previous?.snapshot ?? {}
  const out = { added: [], changed: [], renamed: [], removed: [], filesAdded: [], filesRemoved: [] }
  if (previous?.files && files) {
    out.filesAdded = files.filter((f) => !previous.files.includes(f))
    out.filesRemoved = previous.files.filter((f) => !files.includes(f))
  }
  for (const [key, now] of Object.entries(snapshot)) {
    const was = before[key]
    if (!was) out.added.push(now.name)
    else {
      if (was.name !== now.name) out.renamed.push(`${was.name} → ${now.name}`)
      if (was.value !== now.value) out.changed.push(`${now.name}: ${was.value} → ${now.value}`)
    }
  }
  for (const [key, was] of Object.entries(before)) if (!snapshot[key]) out.removed.push(was.name)
  // A value that only differs because the token it points to was renamed is not a change.
  if (out.renamed.length) {
    const renames = out.renamed.map((r) => r.split(' → '))
    const follow = (v) => renames.reduce((s, [from, to]) => s.replaceAll(`var(${from})`, `var(${to})`), v)
    out.changed = out.changed.filter((line) => {
      const key = Object.keys(snapshot).find((k) => line.startsWith(`${snapshot[k].name}: `))
      return follow(before[key].value) !== snapshot[key].value
    })
  }
  return out
}

export const isBreaking = (c) => c.renamed.length + c.removed.length + c.filesRemoved.length > 0
export const nothingChanged = (c) => Object.values(c).every((list) => !list.length)

export function changeNote(version, at, system, changes, omitted, warnings) {
  const section = (title, list) => (list.length ? `\n### ${title}\n${list.map((x) => `- \`${x}\``).join('\n')}\n` : '')
  return `## Version ${version} (${at.slice(0, 10)})\n${system.name}: ${system.run}\n${isBreaking(changes) ? '\n**BREAKING:** names or files that apps use were renamed or removed. Update those apps before they take this version.\n' : ''}` +
    section('Files removed (breaking)', changes.filesRemoved) + section('Files added', changes.filesAdded) + section('Renamed (breaking)', changes.renamed) + section('Removed (breaking)', changes.removed) + section('Changed', changes.changed) +
    (version === 1 ? `\nFirst push: ${changes.added.length} tokens.\n` : section('Added', changes.added)) +
    (omitted.length ? `\n### Left out of this version\n${omitted.map((o) => `- \`${o.id}\`: ${o.why}`).join('\n')}\n` : '') +
    (warnings.length ? `\n### Notes\n${warnings.map((w) => `- ${w}`).join('\n')}\n` : '')
}

/** Read declarations back out of a stylesheet we wrote: { selector: { name: value } }. */
export function readCss(text) {
  const out = {}
  for (const [, selector, body] of text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    out[selector.trim()] = Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*((?:[^;"']|"[^"]*"|'[^']*')+);/g)].map((m) => [m[1], m[2].trim()]))
  }
  return out
}

function resolveCss(value, scope, seen = new Set()) {
  const swapped = value.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*((?:[^()]|\([^()]*\))*))?\)/g, (whole, name, fallback) => {
    if (seen.has(name)) throw new Error(`loop at ${name}`)
    if (scope[name] !== undefined) return resolveCss(scope[name], scope, new Set([...seen, name]))
    if (fallback !== undefined) return resolveCss(fallback.trim(), scope, seen)
    throw new Error(`missing ${name}`)
  })
  return swapped.replace(/calc\((-?[\d.]+)([a-z%]*) \* (-?[\d.]+)\)/g, (_, n, unit, by) => `${Math.round(n * by * 10000) / 10000}${unit}`)
}

/** Read the files back and compare every value, in every theme, with the system. Throws on any difference. */
export function verify(system, { files, rows, sizeFiles = {} }) {
  const bad = []
  const main = {}
  const imported = [...files['tokens.css'].matchAll(/^@import "\.\/([\w.-]+)";$/gm)].map((m) => m[1])
  for (const name of imported.length ? imported : ['tokens.css']) {
    if (files[name] === undefined) { bad.push(`${name} is loaded but missing`); continue }
    for (const [selector, values] of Object.entries(readCss(files[name]))) main[selector] = { ...main[selector], ...values }
  }
  const same = (a, b) => squash(a).toLowerCase() === squash(b).toLowerCase()
  // Sizes, colours, numbers and CSS imports are compared with the model's own result, not the exporter's.
  const direct = (t) => system.css || ['color', 'dimension', 'number', 'duration'].includes(t.type)
  for (const theme of [null, ...system.themes]) {
    const scope = { ...main[':root'], ...(theme ? main[`:root.theme-${slug(theme)}`] : {}) }
    for (const r of rows) {
      const own = r.set ? readCss(files[sizeFiles[r.set]] ?? '') : null
      const cls = r.set?.startsWith('layer_') ? `:root.layer-${slug(r.set.slice(6))}` : null
      const block = !cls ? ':root' : theme ? `${cls}.theme-${slug(theme)}` : Object.keys(own ?? {}).find((s) => s.startsWith(`${cls}:not(`))
      const setScope = !own ? scope : { ...scope, ...own[block] }
      const expected = theme && theme in r.token.themes ? r.token.themes[theme] : { value: r.token.value, status: r.token.status }
      if (expected.status !== 'ok' || scope === undefined) continue
      // Tokens that only link follow the theme through CSS itself; compare those in the default only, unless the theme names them.
      if (theme && !(theme in r.token.themes)) continue
      if (setScope[r.name] === undefined) { bad.push(`${r.token.id} is missing`); continue }
      try {
        const got = resolveCss(setScope[r.name], setScope)
        if (direct(r.token) && !same(got, expected.value)) bad.push(`${r.token.id}${theme ? ` (${theme})` : ''}: file gives "${got}", system says "${expected.value}"`)
      } catch (e) { bad.push(`${r.token.id}: ${e.message}`) }
    }
  }
  // The token file must read back with every link intact.
  const parsed = []
  const walkTree = (node, path) => ('$value' in node ? parsed.push({ id: path.join('.'), type: node.$type, raw: node.$extensions?.alchemy?.formula ? null : node.$value, formula: node.$extensions?.alchemy?.formula ?? null }) : Object.entries(node).forEach(([k, v]) => walkTree(v, [...path, k])))
  if (files['tokens.json'] !== undefined) walkTree(JSON.parse(files['tokens.json']), [])
  const model = new Map(system.tokens.map((t) => [t.id, t]))
  for (const t of build(parsed)) {
    const want = model.get(t.id)
    if (t.status !== 'ok') bad.push(`${t.id} does not resolve in the token file`)
    else if (['color', 'dimension', 'number'].includes(t.type) && !system.css && !same(t.value, want.value)) bad.push(`${t.id} reads back from the token file as ${t.value}, not ${want.value}`)
  }
  if (bad.length) throw new Error(`The files did not match the system, so nothing was written:\n${bad.slice(0, 10).join('\n')}`)
}
