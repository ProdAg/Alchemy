// Completion mode: for an import with no repository, Claude proposes what is missing and the app checks every item.
// Nothing Claude says is applied unchecked; anything that fails a check is dropped without a word.
import { build } from '../model.mjs'
import { parseValue } from '../edits.mjs'
import { entry, found } from './verify.mjs'
import { layerOfNeighbour } from '../neighbour.mjs'
export { layerOfNeighbour }

const BASES = { seen: 'seen in use on the site', rule: 'follows a pattern in the existing tokens', 'best-practice': 'best practice, not seen on the site' }
const MAX_ADD = 200

/** Files in the captures that the prompt points to; `notes` are the problems and gaps Claude may mark as settled. */
export const completePrompt = (sources, notes) => `Complete this design system: the user imported it from ${sources.length === 1 ? 'a website' : 'websites'} and wants the system it would be if it were whole, with no questions asked. The tokens found so far are in complete-tokens.json. Evidence of how the site really uses values is in ${sources.map((s) => `${s.id}-variables.txt, ${s.id}-used-*.txt and ${s.id}-pages.txt`).join('; ')}. Best practice notes are in the best-practice-*.md files.
Do this, in order:
1. Connect tokens: where a token's value equals another token's value and its name or the components show it should refer to it, link it ("link"). Never change a value; a link must resolve to the same value.
2. Fill scales: where tokens form a scale (such as sizes 8, 16, 32) and a step is missing, add it when components on the site use that value (basis "seen") or when the pattern clearly needs it (basis "rule").
3. Name what is used but unnamed: values the components use often that no token holds become tokens, named in the system's own style, linked to the token that holds the same value where there is one.
4. Add what a complete system has and this one lacks (for example a missing state colour, a type or radius or shadow scale) from best practice, using your knowledge of well-built design systems (basis "best-practice"). Keep it to what the system plainly needs.
Every added token follows the naming and layers of the existing tokens. Use links "{token.id}" for values that equal an existing token. Do not repeat an existing id. At most ${MAX_ADD} additions.
"notes" lists the system's open problems and gaps. Return in "resolved" the ids of those your work settles, and of those that nothing can be done about (so they would only distract). Leave a note only if a person can act on it.
Reply with:
\`\`\`alchemy-complete
{"add":[{"id":"size.space-24","type":"dimension","value":"24px","layer":"semantic","job":"default gap in cards","basis":"seen","evidence":["24px gap on 9 card elements"]}],"link":[{"token":"size.gap","to":"size.space-16","why":"same value, named for the same job"}],"resolved":["n1"]}
\`\`\`
notes: ${JSON.stringify(notes)}`

/** Checks each proposed token; the ones that pass become entries marked completed, with the basis the pages actually support. */
function addable(list, have, seen, isLink, source, existing = []) {
  const added = []
  for (const t of (Array.isArray(list) ? list : []).slice(0, MAX_ADD)) {
    if (!t || have.has(t.id) || String(t.id).startsWith('sets.')) continue
    const made = entry({ ...t, origin: 'inferred', nameSource: 'tool' }, source)
    if (made.error || made.half) continue
    const e = made.entry
    if (e.formula || e.broken || have.has(e.id)) continue
    // The claimed basis must hold: a value said to be seen has to appear in the collected pages.
    let basis = t.basis in BASES ? t.basis : 'best-practice'
    if (basis === 'seen' && !isLink(e) && !seen(e)) basis = 'best-practice'
    if (basis === 'seen' && isLink(e)) basis = 'rule'
    Object.assign(e, {
      origin: 'completed', confidence: basis === 'best-practice' ? 'low' : 'medium', basis,
      evidence: [`Completed: ${BASES[basis]}.`, ...e.evidence], provenance: ['completed by the import'],
    })
    // A new token sits with the ones it is named like (border-width-2 beside border-width), whatever layer Claude guessed.
    const layer = layerOfNeighbour(e.id, [...existing, ...added])
    if (layer !== undefined) e.layer = layer
    have.add(e.id)
    added.push(e)
  }
  return added
}


const states = (tokens) => new Map(build(tokens).map((t) => [t.id, [t.status, ...Object.values(t.themes).map((x) => x.status)].join()]))
const stays = (before, after, except = new Set()) => [...before].every(([id, st]) => except.has(id) || !after.has(id) || !/^ok(,ok)*$/.test(st) || after.get(id) === st || /^ok(,ok)*$/.test(after.get(id)))

const normal = (v) => JSON.stringify(v)

/**
 * tokens: the combined entries. indexes: one per source (see verify.indexOf). Returns the completed entries and what changed.
 * Every added token is checked: a valid entry, a new id, a value that holds, and links that resolve.
 */
export function applyCompletion({ tokens, reply, indexes, source }) {
  const have = new Set(tokens.map((t) => t.id))
  const seen = (e) => !e.formula && e.raw !== null && indexes.some((i) => found(e.raw, e.type, i))
  const isLink = (e) => typeof e.raw === 'string' && /^\{[^{}]+\}$/.test(e.raw)
  let added = addable(reply?.add, have, seen, isLink, source, tokens)
  // A link may only point at a token that exists and must not loop; drop the added tokens that fail, until none do.
  for (;;) {
    const built = new Map(build([...tokens, ...added]).map((t) => [t.id, t]))
    const bad = added.filter((e) => built.get(e.id).status !== 'ok')
    if (!bad.length) break
    added = added.filter((e) => !bad.includes(e))
  }
  const next = [...tokens, ...added], linked = []
  for (const l of (Array.isArray(reply?.link) ? reply.link : []).slice(0, MAX_ADD)) {
    const i = next.findIndex((t) => t.id === l?.token), target = next.find((t) => t.id === l?.to)
    const e = next[i]
    if (!e || !target || e.id === target.id || e.id.startsWith('sets.') || e.formula || e.broken || e.raw === null || isLink(e) || e.type !== target.type) continue
    const before = new Map(build(next).map((t) => [t.id, t]))
    if (before.get(e.id).status !== 'ok' || before.get(target.id).status !== 'ok' || normal(before.get(e.id).value) !== normal(before.get(target.id).value)) continue
    const trial = next.map((t, n) => (n === i ? { ...t, raw: `{${target.id}}` } : t))
    const after = new Map(build(trial).map((t) => [t.id, t]))
    if ([...after.values()].some((t) => t.status !== before.get(t.id).status) || normal(after.get(e.id).value) !== normal(before.get(e.id).value)) continue
    next[i] = { ...e, raw: `{${target.id}}`, evidence: [...e.evidence, `Linked to ${target.id} by completion: same value, same job.`] }
    linked.push({ id: e.id, to: target.id })
  }
  return { tokens: next, added: added.map((e) => ({ id: e.id, basis: e.basis })), linked, resolved: [...new Set((Array.isArray(reply?.resolved) ? reply.resolved : []).filter((x) => typeof x === 'string'))] }
}

/** One line for the change log. */
export const completionText = ({ added, linked }) => `Completed from the site and best practice: ${added.length} token${added.length === 1 ? '' : 's'} added (${['seen', 'rule', 'best-practice'].map((b) => [b, added.filter((a) => a.basis === b).length]).filter(([, n]) => n).map(([b, n]) => `${n} ${b === 'best-practice' ? 'from best practice' : b === 'seen' ? 'seen in use' : 'by pattern'}`).join(', ') || 'none'}), ${linked.length} link${linked.length === 1 ? '' : 's'} made.`

export const solvePrompt = (sources, notes) => `Solve every open problem and gap in this design system yourself: the user imported it from ${sources.length === 1 ? 'a website' : 'websites'}, wants a working system and will not be asked anything. Decide the way a careful design system maintainer would, using the evidence in the captures (${sources.map((s) => `${s.id}-*.txt`).join(', ')}), the tokens in complete-tokens.json and the best-practice-*.md notes. Where the evidence doesn't settle it, pick the better-practice answer and say why.
For each note give one solution:
- "decision": one plain sentence saying what you decided and why ("Kept font-h1-bold as current: the other set is older and unused").
- "actions" (may be empty when the system is already fine as it is):
  - {"add":{"id","type","value","layer","job","basis","evidence":[]}}: a missing token. Use a link "{token.id}" where it equals an existing token.
  - {"set":{"token","value","theme"}}: change a token's value ("theme" only for a theme's own value). A link is "{token.id}".
  - {"delete":"token.id"}: remove a token that is a mistake, such as a misspelling of another token. Nothing may be left pointing at it.
Make a solution only from what you can justify; leave a note out if you really can't solve it.
Reply with:
\`\`\`alchemy-solutions
[{"note":"p1","decision":"...","actions":[{"set":{"token":"font-h1","value":"{font-h1-bold}"}}]}]
\`\`\`
notes: ${JSON.stringify(notes)}`

/**
 * Applies each solution as a whole or not at all: if any action fails a check, or would break a token that worked, that solution is dropped
 * and its note stays for a person. `held` are tokens with a disputed value, which a solution may not touch.
 */
export function applySolutions({ tokens, reply, indexes, source, held = new Set() }) {
  let current = tokens
  const solved = []
  const seen = (e) => !e.formula && e.raw !== null && indexes.some((i) => found(e.raw, e.type, i))
  const isLink = (e) => typeof e.raw === 'string' && /^\{[^{}]+\}$/.test(e.raw)
  for (const sol of (Array.isArray(reply) ? reply : []).slice(0, 300)) {
    const decision = typeof sol?.decision === 'string' ? sol.decision.trim().slice(0, 300) : ''
    if (!decision || typeof sol.note !== 'string' || solved.some((x) => x.note === sol.note)) continue
    let work = current.map((t) => ({ ...t }))
    const done = { note: sol.note, decision, added: [], changed: [], deleted: [] }
    const touched = new Set()
    let ok = true
    for (const act of (Array.isArray(sol.actions) ? sol.actions : []).slice(0, 20)) {
      if (act?.add) {
        const [e] = addable([act.add], new Set(work.map((t) => t.id)), seen, isLink, source, work)
        if (!e) { ok = false; break }
        work.push(e); done.added.push({ id: e.id, basis: e.basis })
      } else if (act?.set) {
        const i = work.findIndex((t) => t.id === act.set.token), e = work[i]
        if (!e || held.has(e.id) || e.id.startsWith('sets.') || typeof act.set.value !== 'string') { ok = false; break }
        let parsed
        try { parsed = parseValue(e.type, act.set.value, false) } catch { ok = false; break }
        const theme = typeof act.set.theme === 'string' && /^[\w -]{1,40}$/.test(act.set.theme) && act.set.theme.toLowerCase() !== 'default' ? act.set.theme : null
        work[i] = theme
          ? { ...e, themes: { ...e.themes, [theme]: parsed }, evidence: [...e.evidence, `Changed by AI: ${decision}`] }
          : { ...e, raw: parsed, formula: null, broken: false, written: undefined, proposedFix: null, evidence: [...e.evidence, `Changed by AI: ${decision}`] }
        touched.add(e.id); done.changed.push(e.id)
      } else if (typeof act?.delete === 'string') {
        if (!work.some((t) => t.id === act.delete) || held.has(act.delete) || act.delete.startsWith('sets.')) { ok = false; break }
        work = work.filter((t) => t.id !== act.delete)
        touched.add(act.delete); done.deleted.push(act.delete)
      } else { ok = false; break }
    }
    if (!ok) continue
    // Nothing that worked may stop working, and every token the solution changed must work afterwards.
    try {
      const before = states(current), after = states(work)
      if (!stays(before, after, new Set(done.deleted))) continue
      if ([...touched].some((id) => after.has(id) && !/^ok(,ok)*$/.test(after.get(id)))) continue
      if (done.added.some((a) => !/^ok(,ok)*$/.test(after.get(a.id) ?? ''))) continue
    } catch { continue }
    current = work
    solved.push(done)
  }
  return { tokens: current, solved }
}

export const solvedText = (s) => `Solved by AI: ${s.decision}`
