// Filtering, grouping and knock-on effects for the token view.
/** No working value, either by default or in one of its themes. */
export const isBroken = (t) => [t.status, ...Object.values(t.themes ?? {}).map((v) => v.status)].some((s) => s === 'broken' || s === 'circular')

export const FILTERS = {
  all: ['All tokens', () => true],
  low: ['Low confidence', (t) => t.confidence === 'low'],
  broken: ['Broken', (t) => isBroken(t)],
}

/** The theme to show first: when most tokens have no value outside the themes, the default would show mostly blanks, so the first theme is shown. */
export function firstTheme(system) {
  const themes = system?.themes ?? []
  const real = (system?.tokens ?? []).filter((t) => !t.id.startsWith('sets.'))
  if (!themes.length || !real.length) return ''
  return real.filter((t) => t.status === 'theme-only').length * 2 > real.length ? themes[0] : ''
}

/** A token as it appears in one theme. Themes only override the tokens they name. */
export function inTheme(token, theme, byId, seen = new Set()) {
  if (!theme) return token
  const own = token.themes?.[theme]
  if (own) return { ...token, ...own }
  if (token.follows?.[theme]) return { ...token, ...token.follows[theme] }
  // Not overridden: follow a single reference so it shows the themed target.
  if (token.refs.length === 1 && token.written.match(/^(\{[^{}"]+\}|var\(\s*--[\w-]+\s*\))$/) && !seen.has(token.id)) {
    const target = byId.get(token.refs[0])
    if (target) {
      const t = inTheme(target, theme, byId, seen.add(token.id))
      if (t !== target) return { ...token, value: t.value, status: t.status, swatch: t.swatch }
    }
  }
  return token
}

/** A token's name with its group in front: mono.mono-light. A name that already starts with its group (color.brand.primary) is its own path. */
export const fullPath = (t) => (!t.group || t.id === t.group || t.id.startsWith(`${t.group}.`) ? t.id : `${t.group}.${t.id}`)

export function matches(token, query) {
  const q = query.trim().toLowerCase()
  return !q || [token.id, fullPath(token), token.value, token.written, token.group].some((s) => s?.toLowerCase().includes(q))
}

const LAYERED = /^(sets\.layer_[^.]+\.)(.+)$/
export const SECTIONS = ['Primitives', 'Semantic', 'Component', 'Linked']
const BREAKPOINT = /^sets\.([^.]+)\./
const STACK = 16 // small sets share a column up to this many rows

/**
 * The section header a token sits under. These are the tool's own grouping: no import states them.
 * Worked out once from the imported token, so editing a value, link or name never moves it.
 */
export function heading(t) {
  // Larger screen sizes reuse the main sizes' names in code, so they are kept apart.
  const set = t.id.match(BREAKPOINT)?.[1]
  if (set?.startsWith('layer_')) return `Layer ${set.slice(6).replace(/_/g, ' ')}`
  if (set) return `Sizes ${set.replace(/_/g, ' ')}`
  if (t.layer === 'component') return 'Component'
  const base = `${t.id.split('.')[0]}.root.base`
  // A step worked out from the base size belongs to the scale it is part of.
  if (t.layer === 'root' || t.formula || (t.refs.length === 1 && t.refs[0] === base)) return 'Primitives'
  if (t.layer === 'semantic') return 'Semantic'
  return t.refs.length ? 'Linked' : 'Primitives'
}

/**
 * The usual headings first, then any others as they appear, judged by what each was first called.
 * A saved order (`order`, by those first names) comes before that: sections in it go in its order, the rest follow as they would have.
 */
export function inSectionOrder(names, from, order = null) {
  const rank = (n) => (SECTIONS.indexOf(from(n)) + 1 || SECTIONS.length + 1)
  const put = (n) => { const i = order ? order.indexOf(from(n)) : -1; return i < 0 ? Infinity : i }
  return [...names].sort((a, b) => (put(a) - put(b) || 0) || rank(a) - rank(b))
}

/**
 * Sections side by side, each with columns of sets, as in design-foundry.
 * [{ name, count, columns: [[{ name, count, items }]] }] where an item is
 * { token, label } or a nested group { name, count, items }. Source order is kept.
 */
/**
 * How many leading words of a dashed name its group is called, per first word: the words that every
 * name starting with it shares (letter-spacing-h1-bold, letter-spacing-h2-bold: "letter-spacing", not "letter").
 * Worked out from all tokens, so a search or filter never renames a group.
 */
export function groupWords(all) {
  const common = new Map(), seen = new Map()
  for (const t of all) {
    if (t.id.includes('.')) continue
    const w = t.id.split('-'), room = w.length - 1 // one word is always left for the token's own label
    seen.set(w[0], (seen.get(w[0]) ?? 0) + 1)
    const was = common.get(w[0])
    if (!was) { common.set(w[0], w.slice(0, Math.max(room, 1))); continue }
    let n = 0
    while (n < was.length && n < room && was[n] === w[n]) n++
    common.set(w[0], was.slice(0, Math.max(n, 1)))
  }
  // A name that stands alone stays under its first word: there is nothing to say what its group is called.
  return new Map([...common].map(([first, words]) => [first, seen.get(first) > 1 ? words.length : 1]))
}

/** The group a token sits in when nobody has chosen one: its name up to the last part, or the words its dashed names share. */
export function defaultGroup(id, words) {
  if (id.includes('.')) return id.split('.').slice(0, -1).join('.')
  const w = id.split('-')
  return w.length < 2 ? '' : w.slice(0, Math.min(words?.get(w[0]) ?? 1, w.length - 1)).join('-')
}
/** A token's group: the one it was given, else the one its name suggests. Groups are kept apart from names. */
export const groupOf = (t, words) => t.group ?? defaultGroup(t.id, words)

export function layout(tokens, all = tokens, order = null, empty = []) {
  const words = groupWords(all)
  const sections = new Map()
  for (const token of tokens) {
    const group = groupOf(token, words)
    // Screen sizes sit under "sets.", which is not shown but is part of the group's real path.
    const prefix = group.startsWith('sets.') ? 'sets.' : ''
    const path = group ? group.slice(prefix.length).split('.') : ['other']
    const real = (depth) => (group ? prefix + path.slice(0, depth + 1).join('.') : null)
    const label = token.id.includes('.') ? token.id.split('.').at(-1) : token.id
    const name = token.heading ?? heading(token)
    if (!sections.has(name)) sections.set(name, { name, from: token.headingFrom ?? name, count: 0, items: [] })
    let node = sections.get(name)
    node.count++
    for (const [depth, step] of path.entries()) {
      let next = node.items.find((i) => i.items && i.name === step)
      if (!next) { next = { name: step, path: real(depth), count: 0, items: [], first: token.id }; node.items.push(next) }
      // Any token of a group that starts a column makes the group start one, so a token listed ahead of it (a new one) can't lose the start.
      if (depth === 0 && token.colStart) next.colStart = true
      next.count++
      node = next
    }
    node.items.push({ token, label })
  }
  // A section made here and not yet holding a token.
  for (const { name, from } of empty ?? []) if (!sections.has(name)) sections.set(name, { name, from, count: 0, items: [] })
  // The main headings in their usual order, then any others as they appear.
  // A renamed section keeps its place.
  return inSectionOrder([...sections.keys()], (n) => sections.get(n).from, order).map((n) => {
    const { count, items: sets } = sections.get(n)
    const columns = []
    let height = Infinity
    const explicit = sets.some((x) => x.colStart)
    for (const set of sets) {
      // Once columns have been set by hand (a token starts one), only those starts break a column: a column that is full is not split.
      if (!columns.length || set.colStart || (!explicit && height + set.count > STACK)) { columns.push([set]); height = set.count }
      else { columns.at(-1).push(set); height += set.count }
    }
    return { name: n, from: sections.get(n).from, count, columns }
  })
}

/** Group names under the section each is listed in, in the order the sections are shown: [{ name, groups }]. */
export function groupsBySection(tokens, order = null) {
  const by = new Map()
  for (const t of tokens) {
    if (!t.group || t.group.startsWith('sets.')) continue
    if (!by.has(t.heading)) by.set(t.heading, new Set())
    by.get(t.heading).add(t.group)
  }
  const names = layout(tokens, tokens, order).map((n) => n.name)
  return [...names.filter((n) => by.has(n)), ...[...by.keys()].filter((n) => !names.includes(n))].map((name) => ({ name, groups: [...by.get(name)].sort() }))
}

/** The ids of every token in a group and the groups inside it, as they are listed. */
export const subtreeIds = (node) => node.items.flatMap((i) => (i.items ? subtreeIds(i) : [i.token.id]))

/** Every token that depends on this one, directly or through others. */
export function knockOn(id, byId) {
  const seen = new Set([id])
  for (const i of seen) for (const u of byId.get(i)?.usedBy ?? []) seen.add(u)
  seen.delete(id)
  return [...seen]
}

/** What would be affected if these tokens went: the tokens outside them that refer to them directly, and those that reach them only through others. */
export function downstreamOf(ids, byId) {
  const inside = new Set(ids), direct = new Set(), reached = new Set()
  for (const id of ids) {
    for (const u of byId.get(id)?.usedBy ?? []) if (!inside.has(u)) direct.add(u)
    for (const u of knockOn(id, byId)) if (!inside.has(u)) reached.add(u)
  }
  return { direct: [...direct], indirect: [...reached].filter((u) => !direct.has(u)) }
}

/** Why `target` can't be referenced by `token`, or null if it can. The server checks again on save. */
export function cantLink(token, target, theme, byId, follows) {
  if (target.id === token.id) return 'this token'
  const layer = target.id.match(LAYERED)?.[1]
  if (layer && !token.id.startsWith(layer)) return 'only for its own layer'
  if (token.id.match(LAYERED)?.[2] === target.id) return 'would make a loop'
  if (target.type !== token.type && target.type !== 'other' && token.type !== 'other') return `a ${target.type} token`
  if (follows.has(target.id)) return 'would make a loop'
  if (inTheme(target, theme, byId).status !== 'ok') return 'has no working value'
  return null
}

/** Every token for the link menu: those that can be used first, each group in source order. */
export function linkChoices(token, tokens, theme, byId, query) {
  const follows = new Set(knockOn(token.id, byId))
  const all = tokens.filter((t) => matches(t, query)).map((t) => ({ token: inTheme(t, theme, byId), why: cantLink(token, t, theme, byId, follows) }))
  return [...all.filter((c) => !c.why), ...all.filter((c) => c.why)]
}

/** The text that makes a value point at a token. */
/** The exact text in a value that links to `name`, as written. */
export const missingPart = (text, name, css) => [`{${name}}`, `{${name}`, `var(--${name})`, `var(--${name}`].find((p) => String(text).includes(p) && (!css || p.startsWith('var')) ) ?? [`{${name}}`, `{${name}`, `var(--${name})`].find((p) => String(text).includes(p)) ?? null

/** What a missing part of a text style could be created as: a type and a starting value, or null when that can't be told. */
export function startFor(text, part) {
  const t = String(text), i = t.indexOf(part)
  if (i < 0) return null
  const before = t.slice(0, i), after = t.slice(i + part.length)
  if (/\|\s*$/.test(before)) return { type: 'dimension', value: '0px' }
  if (i === 0) return { type: 'fontWeight', value: '400' }
  if (/\/$/.test(before)) return { type: 'dimension', value: '24px' }
  if (/^\//.test(after)) return { type: 'dimension', value: '16px' }
  if (/\/\S+\s+$/.test(before)) return { type: 'fontFamily', value: 'sans-serif' }
  return null
}

/**
 * A value for a token about to be created. Similar tokens that already exist (same name up to the last part) are the best evidence:
 * if they agree, use their value; otherwise the most common one. With none, the starting value for its place.
 */
export function suggestFor(name, start, byId) {
  const at = Math.max(name.lastIndexOf('-'), name.lastIndexOf('.'))
  const stem = at > 2 ? name.slice(0, at + 1) : null
  const like = stem ? [...byId.values()].filter((t) => t.id.startsWith(stem) && t.id !== name && t.type === start.type && t.status === 'ok' && t.input) : []
  if (!like.length) return { ...start, why: 'A starting value for this part. Change it if it’s wrong.' }
  const count = new Map()
  for (const t of like) count.set(t.input, (count.get(t.input) ?? 0) + 1)
  const [value, n] = [...count].sort((a, b) => b[1] - a[1])[0]
  const names = like.filter((t) => t.input === value).map((t) => t.id.slice(stem.length))
  return { type: start.type, value, why: `${n === like.length ? 'Same as' : `Most common among`} ${stem}${names.join(', ')}.` }
}

/** The value without one part. A letter spacing goes with its bar; otherwise the part alone is dropped. */
export const withoutPart = (text, part) => {
  const at = String(text).indexOf(part)
  if (at < 0) return text
  const before = text.slice(0, at), after = text.slice(at + part.length)
  return /\|\s*$/.test(before) ? before.replace(/\s*\|\s*$/, '') + after : text
}

export const referenceTo = (id, css) => (css ? `var(--${id})` : `{${id}}`)

/** The token names a broken value is asking for, read from its text (a missing closing brace still counts). */
export const namesIn = (text) => [...String(text).matchAll(/\{([^{}"\s]+)\}?|var\(\s*--([\w-]+)/g)].map((m) => m[1] ?? m[2])

/**
 * Broken links that are asking for `id` by that exact name: [{ token, theme }], theme '' for the default.
 * They are never connected without the user choosing to.
 */
export function waitingFor(id, tokens) {
  const out = []
  for (const token of tokens) {
    for (const [theme, v] of [['', token], ...Object.entries(token.themes ?? {})]) {
      if (token.id !== id && (v.status === 'broken' || v.status === 'circular') && !v.from && namesIn(v.written).includes(id)) out.push({ token, theme })
    }
  }
  return out
}

/** Whether a token is in a group or in one inside it. */
export const inGroup = (t, path) => { const g = groupOf(t); return g === path || g.startsWith(path + '.') }

export const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

export function groupLockedBecause(path, css) {
  if (!css && /^sets\.layer_/.test(path)) return 'This group is part of an optional layer. Its names follow the normal tokens’ names: rename those, and the layer follows.'
  if (!css && /^sets(\.[^.]+)?$/.test(path)) return 'This group names a larger screen size. Its section header and export file come from it, so it can’t be renamed yet.'
  return null
}

const countBy = (list, key) => list.reduce((out, x) => out.set(key(x), (out.get(key(x)) ?? 0) + 1), new Map())

/** Facts about a group of tokens, wherever on screen they appear. Nothing here is guessed. */
export function groupInfo(path, tokens, css) {
  const members = tokens.filter((t) => inGroup(t, path))
  const ids = new Set(members.map((t) => t.id))
  const groups = countBy(members.filter((t) => groupOf(t) !== path), (t) => `${path}.${groupOf(t).slice(path.length + 1).split('.')[0]}`)
  return {
    members,
    types: [...countBy(members, (t) => t.type)],
    sections: [...countBy(members, (t) => t.heading)],
    groups: [...groups],
    broken: members.filter(isBroken),
    usedOutside: [...new Set(members.flatMap((t) => t.usedBy).filter((i) => !ids.has(i)))],
    pointsOutside: [...new Set(members.flatMap((t) => t.refs).filter((i) => !ids.has(i) && tokens.some((t) => t.id === i)))],
    waiting: members.filter((t) => waitingFor(t.id, tokens).length).map((t) => t.id),
  }
}

/** How the tool decided what goes under a heading, by the name it first gave it. No import states these. */
export function sectionMeaning(from) {
  if (from === 'Primitives') return 'Basic values, and size steps worked out from a base size.'
  if (from === 'Semantic') return 'Tokens the tool took to be named for a purpose.'
  if (from === 'Component') return 'Tokens the tool took to belong to one part of the interface.'
  if (from === 'Linked') return 'Tokens whose value points to another token.'
  if (from.startsWith('Layer ')) return 'An optional layer laid over the themes, which the source says isn’t a theme. It holds only what the layer declares; everything else keeps its normal value.'
  if (from.startsWith('Sizes ')) return 'Sizes for a larger screen, taken from the matching set in the import. They reuse the main sizes’ names in code.'
  return 'A grouping made by the tool.'
}

/** Facts about one section, from all its tokens. */
export function sectionInfo(name, tokens) {
  const members = tokens.filter((t) => t.heading === name)
  const ids = new Set(members.map((t) => t.id))
  const known = new Set(tokens.map((t) => t.id))
  const css = members.some((t) => !t.id.includes('.'))
  const top = countBy(members.filter((t) => !t.id.startsWith('sets.') && t.id.includes(css ? '-' : '.')), (t) => t.id.split(css ? '-' : '.')[0])
  return {
    members,
    from: members[0]?.headingFrom ?? name,
    screenSizes: members.length > 0 && members.every((t) => t.id.startsWith('sets.') && !LAYERED.test(t.id)),
    layer: members.length > 0 && members.every((t) => LAYERED.test(t.id)) ? members[0].id.split('.')[1].slice(6) : null,
    types: [...countBy(members, (t) => t.type)],
    groups: [...top],
    broken: members.filter(isBroken),
    usedOutside: [...new Set(members.flatMap((t) => t.usedBy).filter((i) => !ids.has(i)))],
    pointsOutside: [...new Set(members.flatMap((t) => t.refs).filter((i) => !ids.has(i) && known.has(i)))],
  }
}


/** Tokens a note's own words name (--name, or an id), so a note always links to what it is about. */
export function mentionedIn(text, byId) {
  const found = new Set()
  for (const [word] of String(text).matchAll(/(--)?[A-Za-z][\w.-]*\w/g)) {
    const id = word.replace(/^--/, '')
    if ((word.startsWith('--') || /[-.]/.test(id)) && byId.has(id)) found.add(id)
  }
  return [...found]
}

/** Broken links, one group for each token that is missing. Tokens that miss different names are never grouped. */
export function fixesIn(system, byId) {
  const groups = new Map()
  const unreadable = []
  for (const t of system.tokens.filter(isBroken)) {
    const missing = [...new Set(namesIn(t.input).filter((n) => !byId.has(n)))]
    if (!missing.length) { unreadable.push(t.id); continue }
    for (const name of missing) {
      const part = missingPart(t.input, name, system.css)
      if (!groups.has(name)) groups.set(name, [])
      groups.get(name).push({ id: t.id, input: t.input, part, type: t.type })
    }
  }
  return { groups: [...groups].map(([name, users]) => ({ name, users })), unreadable }
}


/**
 * What a system does not have but should: worked out from the system itself, not from the import's notes. `icons` is the icon library's
 * icons (null while not known). Each is a plain sentence.
 */
export function missingParts(system, icons = null) {
  const tokens = system?.tokens ?? [], has = (type) => tokens.some((t) => t.type === type), out = []
  if (!tokens.length) return out
  if (icons && icons.length === 0) out.push('No icon library is included or linked. Components can’t use icons from the system until one is added.')
  if (!has('color')) out.push('No colour tokens. Add the colours the system uses.')
  if (!has('typography')) out.push('No text styles. Add the headings, body and caption styles.')
  if (!has('dimension')) out.push('No size or spacing tokens. Add a spacing scale.')
  if (system.repo && !(system.components ?? []).length) out.push('No components are listed. Find them from the repository, or build them.')
  return out
}
