// Fixes a note can state and the app can make with no judgement call, applied once when a system is created.
// Anything that deletes or renames tokens, or has to guess a value, stays a problem for the user.
import { fixesIn, startFor, suggestFor, isBroken, referenceTo } from './view.mjs'
import { EditError } from './edits.mjs'

const DANGLING = /^\s*(?:\{|var\(--)\s*([\w.-]+)\s*$/ // a link whose closing brace or bracket is missing, and nothing else

/** Returns the log texts of what was fixed. Each fix is saved like the user's own edit and logged as automatic. */
export function autoFix(store, systemId, now) {
  const fixed = []
  const state = () => { const system = store.rebuild(systemId); return { system, byId: new Map(system.tokens.map((t) => [t.id, t])) } }
  const save = (request) => { try { store.save({ systemId, auto: true, ...request }, now); return true } catch (e) { if (e instanceof EditError) return false; throw e } }
  // A link missing only its closing brace, when the import found what it points at.
  let { system, byId } = state()
  for (const t of system.tokens.filter(isBroken)) {
    const ref = t.proposedFix?.confidence === 'high' ? t.proposedFix.ref : null
    if (ref && byId.has(ref) && DANGLING.exec(t.input ?? '')?.[1] === ref && save({ tokenId: t.id, field: 'value', value: referenceTo(ref, system.css) })) fixed.push(`${t.id}: added the missing closing brace`)
  }
  // A token that other tokens link to but that doesn't exist: create it with the value its siblings share.
  ;({ system, byId } = state())
  for (const { name, users } of fixesIn(system, byId).groups) {
    const start = users[0].type === 'typography' && users[0].part ? startFor(users[0].input, users[0].part) : null
    if (!start) continue
    const s = suggestFor(name, start, byId)
    // Only a value taken from similar tokens. A bare starting value is a guess, so a person decides.
    if (!/^(Same as|Most common)/.test(s.why)) continue
    if (save({ tokenId: name, field: 'add', value: s.value, type: s.type })) { fixed.push(`${name}: created with ${s.value}. ${s.why}`); ;({ byId } = state()) }
  }
  return fixed
}
