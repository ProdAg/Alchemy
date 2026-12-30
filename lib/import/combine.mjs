// Combines what each source gave into one system, and records every disagreement.
import { build } from '../model.mjs'
import { parseValue, toInput } from '../edits.mjs'
import { found, indexOf } from './verify.mjs'

const ID = /^[A-Za-z0-9_-]{1,60}(\.[A-Za-z0-9_-]{1,60}){0,7}$/
const STRENGTH = { stated: 3, observed: 2, inferred: 1 }
export const label = (url) => {
  const u = new URL(url), host = u.host.replace(/^www\./, '')
  // Two repositories share a host, so a repository is named by owner and name.
  return host === 'github.com' ? u.pathname.split('/').slice(1, 3).join('/').replace(/\.git$/, '') || host : host
}
const RANK = { repo: 2, system: 1 }
/** Suggested order until the user chooses: repositories, then sites with a design system, then those without. */
export const defaultOrder = (sources) => [...sources].sort((a, b) => (RANK[b.kind] ?? 0) - (RANK[a.kind] ?? 0)).map((s) => s.id)

const relink = (raw, names) => {
  if (typeof raw === 'string') { const m = raw.match(/^\{([^{}]+)\}$/); return m ? `{${names.get(m[1]) ?? m[1]}}` : raw }
  if (Array.isArray(raw)) return raw.map((x) => relink(x, names))
  if (raw && typeof raw === 'object') return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, relink(v, names)]))
  return raw
}
const relinkEntry = (e, names) => ({
  ...e, raw: relink(e.raw, names), themes: relink(e.themes, names),
  formula: e.formula && { ...e.formula, ref: names.get(e.formula.ref) ?? e.formula.ref },
  ...(e.broken && e.written ? { written: relink(e.written, names) } : {}),
})

/** What matching the AI is shown. */
export const compact = (source) => build(source.tokens).map((t) => ({ id: t.id, type: t.type, value: t.value, written: t.written, layer: t.layer, origin: t.origin, job: t.job, evidence: t.evidence.slice(0, 2) }))

export const matchPrompt = (sources) => `Combine these sources into one design system. Their tokens are in ${sources.map((s) => `combine-${s.id}.json (${s.url})`).join(', ')}.
Match tokens that are clearly the same token or do the same job, judged by their jobs, names in the source, evidence and links. A matching name or value alone is not enough. At most one token per source in a match. Leave unmatched anything you are unsure of.
Also say if the sites differ consistently in a way that looks intended, such as two brands with their own colours.
Reply with:
\`\`\`alchemy-matches
{"matches":[{"id":"best.name","members":[{"source":"s1","id":"..."},{"source":"s2","id":"..."}],"reason":"both are the main button's colour"}],"themes":null}
\`\`\`
"themes" is null, or one sentence saying what differs consistently.`

/**
 * sources: [{ id, url, kind, tokens, disputes }]. matches: what the AI proposed; anything that breaks a rule is ignored.
 * Returns { tokens, disputes, matched }.
 */
export function merge(sources, matches = []) {
  const bySource = new Map(sources.map((s) => [s.id, new Map(s.tokens.map((t) => [t.id, t]))]))
  const order = defaultOrder(sources)
  const used = new Set(), groups = []
  for (const m of Array.isArray(matches) ? matches : []) {
    const members = []
    for (const x of Array.isArray(m?.members) ? m.members : []) {
      const token = bySource.get(x?.source)?.get(x?.id)
      if (!token || used.has(`${x.source}|${x.id}`) || members.some((y) => y.source === x.source) || (members.length && members[0].token.type !== token.type)) continue
      members.push({ source: x.source, token })
    }
    if (members.length < 2) continue
    for (const x of members) used.add(`${x.source}|${x.token.id}`)
    members.sort((a, b) => order.indexOf(a.source) - order.indexOf(b.source))
    groups.push({ want: ID.test(m.id ?? '') ? m.id : members[0].token.id, members, reason: typeof m.reason === 'string' ? m.reason.slice(0, 300) : '' })
  }
  for (const id of order) for (const token of bySource.get(id).values()) if (!used.has(`${id}|${token.id}`)) groups.push({ want: token.id, members: [{ source: id, token }], reason: '' })
  // Names: two different tokens never share one.
  const taken = new Set(), names = new Map(sources.map((s) => [s.id, new Map()]))
  for (const g of groups) {
    let name = g.want
    for (let n = 2; taken.has(name); n++) name = `${g.want}-${g.members[0].source}${n > 2 ? `-${n}` : ''}`
    taken.add(name)
    g.name = name
    for (const x of g.members) names.get(x.source).set(x.token.id, name)
  }
  // Each source's own resolved values decide whether its members disagree.
  const resolved = new Map(sources.map((s) => [s.id, new Map(build(s.tokens).map((t) => [t.id, t]))]))
  const url = new Map(sources.map((s) => [s.id, s.url]))
  const tokens = [], disputes = []
  for (const g of groups) {
    const rows = g.members.map((x) => ({ source: x.source, entry: relinkEntry(x.token, names.get(x.source)), view: resolved.get(x.source).get(x.token.id) }))
    // Where one source links and another writes the same value out, the link is kept.
    const linked = rows.find((r) => (r.view.refs.length) && r.view.value && r.view.value.toLowerCase() === rows[0].view.value?.toLowerCase())
    const base = !rows[0].view.refs.length && linked ? { ...rows[0].entry, raw: linked.entry.raw, formula: linked.entry.formula } : rows[0].entry
    const strongest = rows.map((r) => r.entry.origin).sort((a, b) => STRENGTH[b] - STRENGTH[a])[0]
    tokens.push({
      ...base, id: g.name, origin: strongest, confidence: strongest === 'stated' ? null : base.confidence,
      provenance: [...new Set(rows.flatMap((r) => r.entry.provenance))],
      evidence: rows.length > 1 ? [`Matched across ${rows.length} sources: ${g.reason}`, ...rows.flatMap((r) => r.entry.evidence.map((e) => `${label(url.get(r.source))}: ${e}`))].slice(0, 12) : base.evidence,
    })
    const options = []
    for (const r of rows) {
      const value = r.view.status === 'ok' ? r.view.value || r.view.written : r.view.written
      // The same link is not a disagreement, even if what it points to is: that is disputed where it is set.
      const link = r.view.refs.length ? JSON.stringify([r.entry.raw, r.entry.formula]) : null
      const same = options.find((o) => o.value.toLowerCase() === value.toLowerCase() || (link && link === JSON.stringify([o.set.raw, o.set.formula])))
      if (same) same.sources.push(r.source)
      else options.push({ value, written: r.view.written, sources: [r.source], where: '', set: { raw: r.entry.raw, formula: r.entry.formula, broken: !!r.entry.broken, ...(r.entry.broken ? { written: r.entry.written } : {}) } })
    }
    // Sources are compared on their default values, so that is all a dispute between them can change.
    if (options.length > 1) disputes.push({ token: g.name, type: base.type, slots: ['default'], options, choice: null, by: null, reason: '' })
  }
  return { tokens, disputes, names, matched: groups.filter((g) => g.members.length > 1).length }
}

/*
 * A dispute is about particular values of a token, its "slots": 'default', or the names of themes. A choice changes
 * those and nothing else.
 */
export const slotNames = (slots) => (slots ?? []).map((s) => (s === 'default' ? 'default' : `${s} theme`)).join(', ')
const overlaps = (a, b) => a.token === b.token && a.slots.some((s) => b.slots.includes(s))
const same = (a, b) => a.token === b.token && a.slots.join('|') === b.slots.join('|')
const notUsed = (token, why, values) => ({ text: `A disagreement about ${token} ${why}, so no value was changed. Reported: ${values.map((o) => `${String(o?.value).slice(0, 80)}${o?.where ? ` (${String(o.where).slice(0, 160)})` : ''}`).join(' or ')}.`, tokens: [token] })

/** One disagreement for each token and set of slots: those found between sources, plus those each source reports about itself. */
export function allDisputes(between, own, dropped = []) {
  const out = [...between]
  for (const d of own) {
    const i = out.findIndex((x) => same(x, d))
    if (i < 0) {
      if (out.some((x) => overlaps(x, d))) dropped.push(notUsed(d.token, `overlaps another one about the same value (${slotNames(d.slots)})`, d.options))
      else out.push({ ...d, options: d.options.map((o) => ({ ...o, sources: [...o.sources] })) })
      continue
    }
    const have = (out[i] = { ...out[i], options: out[i].options.map((o) => ({ ...o, sources: [...o.sources] })) })
    for (const o of d.options) {
      const match = have.options.find((x) => x.value.toLowerCase() === o.value.toLowerCase())
      if (!match) have.options.push({ ...o, sources: [...o.sources] })
      else { match.sources = [...new Set([...match.sources, ...o.sources])]; match.where ||= o.where }
    }
  }
  return out.map((d, i) => ({ ...d, id: `d${i + 1}` }))
}

/**
 * Disagreements inside one source. Only values really in its pages become options. One that doesn't say which values
 * it is about, or names ones the token doesn't have, can't change anything: it is added to `dropped`, for Problems.
 */
export function ownDisputes(source, data, tokens, names, index = indexOf(data), dropped = []) {
  const copies = generatedCopies(source, data)
  const ignored = new Map() // copy path -> tokens whose difference came only from it
  const byId = new Map(tokens.map((t) => [t.id, t]))
  const mine = new Map(build(source.tokens ?? []).map((t) => [t.id, t]))
  const raws = new Map((source.tokens ?? []).map((t) => [t.id, t]))
  const themeNames = new Set((source.tokens ?? []).flatMap((t) => Object.keys(t.themes ?? {})))
  const out = []
  for (const d of source.disputes ?? []) {
    const token = byId.get(names.get(source.id)?.get(d?.token) ?? d?.token)
    if (!token) continue
    const options = []
    for (const o of Array.isArray(d.options) ? d.options.slice(0, 6) : []) {
      // A value that only a generated copy gives is not a second opinion.
      const files = Array.isArray(o?.files) ? o.files.filter((f) => typeof f === 'string') : []
      if (files.length && files.every((f) => copies.has(f))) {
        for (const f of files) ignored.set(f, (ignored.get(f) ?? new Set()).add(token.id))
        continue
      }
      let raw
      try { raw = parseValue(token.type, String(o.value), false) } catch { continue }
      if (typeof raw === 'string' && raw.startsWith('{')) continue
      if (!found(raw, token.type, index)) continue
      const value = toInput(raw)
      if (!options.some((x) => x.value.toLowerCase() === value.toLowerCase())) options.push({ value, written: value, sources: [source.id], where: String(o.where ?? '').slice(0, 200), set: { raw, formula: null, broken: false } })
    }
    if (options.length < 2) continue
    const drop = (why) => dropped.push(notUsed(token.id, why, options))
    const slots = Array.isArray(d.themes) ? [...new Set(d.themes.filter((x) => typeof x === 'string'))].sort((a, b) => (b === 'default') - (a === 'default') || a.localeCompare(b)) : []
    if (!slots.length) { drop('didn’t say which theme it is about'); continue }
    const unknown = slots.filter((s) => s !== 'default' && !themeNames.has(s))
    if (unknown.length) { drop(`named themes this source doesn’t have (${unknown.join(', ').slice(0, 120)})`); continue }
    // A fixed check on the AI's labels: what each named slot holds now must be one of the choices.
    const raw = raws.get(d.token), view = mine.get(d.token)
    const holds = (slot) => {
      const own = slot !== 'default' && raw?.themes?.[slot] !== undefined
      const value = own ? raw.themes[slot] : raw?.raw
      const linked = value === null || value === undefined || (typeof value === 'string' && value.startsWith('{'))
      try { return toInput(linked ? parseValue(token.type, String(own ? view.themes[slot].value : view.value), false) : value).toLowerCase() } catch { return null }
    }
    const wrong = raw ? slots.filter((s) => !options.some((o) => o.value.toLowerCase() === holds(s))) : []
    if (wrong.length) { drop(`doesn’t include the value now held for ${slotNames(wrong)}`); continue }
    const dispute = { token: token.id, type: token.type, slots, options, choice: null, by: null, reason: '' }
    if (out.some((x) => overlaps(x, dispute))) { drop(`overlaps another one about the same value (${slotNames(slots)})`); continue }
    out.push(dispute)
  }
  if (ignored.size) {
    const ids = [...new Set([...ignored.values()].flatMap((s) => [...s]))]
    dropped.push({ text: `Generated copies differ from the files they are made from, for ${ids.length} token${ids.length === 1 ? '' : 's'}: ${[...ignored.keys()].join(', ')}. The original files’ values are used. ${howKnown(copies, [...ignored.keys()])} Check how the copies are made.`, tokens: ids.slice(0, 30) })
  } else if (copies.size) {
    // Always said, so it is never silent that files were set aside. Nothing is claimed about differences not looked at.
    dropped.push({ text: `Generated copies were not used as a second opinion: ${[...copies.keys()].join(', ')}. Values come from the original files; the copies weren’t compared with them value by value. ${howKnown(copies, [...copies.keys()])}`, tokens: [] })
  }
  return out
}

const howKnown = (copies, paths) => `How we know they are copies: ${[...new Set(paths.map((f) => `“${copies.get(f)}”`))].join(' ')}`

/** Files the source itself says are generated from others, each shown by words that are really in the source. */
export function generatedCopies(source, data) {
  const files = data.files ?? []
  const said = files.map((f) => f.text.toLowerCase().replace(/\s+/g, ' '))
  return new Map((Array.isArray(source.copies) ? source.copies : [])
    .filter((c) => files.some((f) => f.path === c?.path) && typeof c.quote === 'string' && c.quote.length >= 12 && /generat/i.test(c.quote)
      && said.some((t) => t.includes(c.quote.toLowerCase().replace(/\s+/g, ' '))))
    .map((c) => [c.path, c.quote.replace(/\s+/g, ' ').slice(0, 200)]))
}

/** The option a source order picks, or null where ranking can't settle it. */
export function byOrder(dispute, order) {
  if (new Set(dispute.options.flatMap((o) => o.sources)).size < 2) return null
  for (const source of order) {
    const hits = dispute.options.map((o, i) => (o.sources.includes(source) ? i : -1)).filter((i) => i >= 0)
    if (hits.length) return hits.length === 1 ? hits[0] : null
  }
  return null
}
export const orderable = (dispute) => new Set(dispute.options.flatMap((o) => o.sources)).size >= 2 && dispute.options.every((o, i) => dispute.options.every((p, j) => i === j || !o.sources.some((s) => p.sources.includes(s))))

const choose = (d, choice, by, reason = '') => ({ ...d, choice, by, reason, theme: null })
export class DecisionError extends Error {}
/** A draft saved before disputes recorded their slots: nothing in it may be chosen, since the choice could change the wrong value. */
export const outdated = (draft) => draft.disputes.some((d) => !d.slots?.length)
export const OUTDATED = 'This import was made before disputed values recorded their theme. Run the import again; choosing here is turned off.'

/** One decision from the user. Choices already made stay, except the one being changed. */
export function decide(draft, action) {
  const { mode } = action
  if (mode !== 'name-set' && outdated(draft)) throw new DecisionError(OUTDATED)
  if (mode === 'one') {
    const i = draft.disputes.findIndex((d) => d.id === action.dispute)
    if (i < 0 || !Number.isInteger(action.option) || !draft.disputes[i].options[action.option]) throw new DecisionError('That choice doesn’t exist.')
    return { ...draft, disputes: draft.disputes.map((d, n) => (n === i ? choose(d, action.option, 'you') : d)) }
  }
  if (mode === 'order') {
    const ids = draft.sources.map((s) => s.id)
    if (!Array.isArray(action.order) || action.order.length !== ids.length || !ids.every((id) => action.order.includes(id))) throw new DecisionError('Put every source in the order once.')
    return { ...draft, order: action.order, disputes: draft.disputes.map((d) => { const i = d.choice === null && orderable(d) ? byOrder(d, action.order) : null; return i === null ? d : choose(d, i, 'order') }) }
  }
  if (mode === 'themes') {
    if (!draft.themeNote || !draft.sources.some((s) => s.id === action.base)) throw new DecisionError('Themes aren’t offered for this import.')
    return {
      ...draft,
      disputes: draft.disputes.map((d) => {
        const i = d.choice === null && orderable(d) && d.slots.join() === 'default' ? d.options.findIndex((o) => o.sources.includes(action.base)) : -1
        return i < 0 ? d : { ...choose(d, i, 'you', 'Kept as themes'), theme: action.base }
      }),
    }
  }
  if (mode === 'name-set') return nameSet(draft, action)
  throw new DecisionError('That choice doesn’t exist.')
}

/** The user says what a doubtful screen-size set is. Its tokens are renamed to match and are no longer in doubt. */
function nameSet(draft, { question, name }) {
  const q = (draft.questions ?? []).find((x) => x.id === question)
  if (!q) throw new DecisionError('That question doesn’t exist.')
  const to = String(name ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_').replace(/^breakpoint_/, '')
  if (!/^[a-z0-9_]{1,30}$/.test(to)) throw new DecisionError('Use up to 30 letters, numbers and spaces.')
  const from = `sets.breakpoint_${q.set}.`, next = `sets.breakpoint_${to}.`
  if (to !== q.set && draft.tokens.some((t) => t.id.startsWith(next))) throw new DecisionError(`There is already a screen size called ${to}.`)
  const names = new Map(draft.tokens.filter((t) => t.id.startsWith(from)).map((t) => [t.id, next + t.id.slice(from.length)]))
  const rename = (id) => names.get(id) ?? id
  return {
    ...draft,
    tokens: draft.tokens.map((t) => {
      const linked = relinkEntry(t, names)
      return names.has(t.id) ? { ...linked, id: rename(t.id), confidence: t.origin === 'stated' ? null : t.confidence } : linked
    }),
    disputes: draft.disputes.map((d) => ({ ...d, token: rename(d.token), options: d.options.map((o) => ({ ...o, set: o.set && relinkEntry({ themes: {}, ...o.set }, names) })) })),
    questions: draft.questions.map((x) => (x.id === question ? { ...x, set: to, answer: to } : x)),
  }
}

export const decidePrompt = (draft, pending) => `Decide these disagreements from the evidence in the captures. Choose only one of the listed options, by its number. Give a one-sentence reason. If the evidence doesn't clearly favour one, say it is unclear: the user will decide.
"about" says which value of the token is in question: its default, or the named themes.
${JSON.stringify(pending.map((d) => ({ dispute: d.id, token: d.token, about: slotNames(d.slots), options: d.options.map((o, i) => ({ option: i, value: o.value, from: o.sources.map((s) => draft.sources.find((x) => x.id === s)?.url), where: o.where })) })))}
Reply with:
\`\`\`alchemy-decisions
[{"dispute":"d1","option":0,"reason":"..."},{"dispute":"d2","unclear":"why"}]
\`\`\``

export function applyAi(draft, answers) {
  const by = new Map((Array.isArray(answers) ? answers : []).map((a) => [a?.dispute, a]))
  return {
    ...draft,
    disputes: draft.disputes.map((d) => {
      const a = by.get(d.id)
      if (d.choice !== null || !a) return d
      if (Number.isInteger(a.option) && d.options[a.option]) return choose(d, a.option, 'ai', String(a.reason ?? '').slice(0, 300))
      return { ...d, unclear: String(a.unclear ?? 'The evidence doesn’t settle it.').slice(0, 300) }
    }),
  }
}

/** The tokens with every choice applied. */
export function chosen(draft) {
  const picks = new Map()
  for (const d of draft.disputes) if (d.choice !== null && d.slots?.length) picks.set(d.token, [...(picks.get(d.token) ?? []), d])
  const themeName = (id) => label(draft.sources.find((s) => s.id === id).url).replace(/[^\w -]/g, '-').slice(0, 40)
  const allThemes = [...new Set(draft.tokens.flatMap((t) => Object.keys(t.themes ?? {})))]
  const key = (raw, formula, broken) => JSON.stringify([raw, formula, !!broken])
  const out = draft.tokens.map((t) => {
    const mine = picks.get(t.id)
    if (!mine) return t
    let entry = { ...t, themes: { ...t.themes } }
    const claimed = new Set(mine.flatMap((d) => d.slots))
    // The default first, so a theme choice is compared with the default it ends up beside.
    for (const d of [...mine].sort((a, b) => b.slots.includes('default') - a.slots.includes('default'))) {
      const set = d.options[d.choice].set
      if (d.slots.includes('default')) {
        // A theme with no value of its own follows the default. Where it isn't part of this choice, it keeps the old one.
        // ponytail: an old default that was a calculation or a broken link can't be held by a theme, so those still follow.
        if (key(set.raw, set.formula, set.broken) !== key(t.raw, t.formula, t.broken) && t.raw !== null && !t.broken) {
          for (const name of allThemes) if (!claimed.has(name) && entry.themes[name] === undefined) entry.themes[name] = t.raw
        }
        const { broken, written, ...rest } = entry
        entry = { ...rest, raw: set.raw, formula: set.formula, ...(set.broken ? { broken: true, written: set.written } : {}) }
      }
      for (const name of d.slots) {
        if (name !== 'default' && (entry.themes[name] !== undefined || key(set.raw, null) !== key(entry.raw, entry.formula))) entry.themes[name] = set.raw
      }
      if (d.theme) d.options.forEach((o, i) => { if (i !== d.choice && !o.set.broken && o.set.raw !== null) for (const s of o.sources) entry.themes[themeName(s)] = o.set.raw })
    }
    return entry
  })
  // A choice must not tie two tokens into a loop: the chosen value is then written out.
  const view = new Map(build(out).map((t) => [t.id, t]))
  return out.map((t) => {
    const d = view.get(t.id).status === 'circular' && picks.get(t.id)?.find((x) => x.slots.includes('default'))
    return d ? { ...t, raw: parseValue(t.type, d.options[d.choice].value, false), formula: null } : t
  })
}
