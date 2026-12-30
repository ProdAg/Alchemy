// Reads one source: the AI picks an approach, may write a script, and gets up to three tries.
import { firstPrompt, ask, block, jsonBlock } from './ai.mjs'
import { runScript } from './sandbox.mjs'
import { checkResult, indexOf, notes } from './verify.mjs'

export const TRIES = 3

const summarise = (c, result) => `${c.entries.length} tokens passed the check; ${c.rejected.length} were refused.
${c.rejected.slice(0, 40).map((r) => `refused ${r.id}: ${r.why}`).join('\n')}
${c.missed.length ? `Colours used often that no token holds: ${c.missed.map((m) => `${m.value} (${m.count})`).join(', ')}` : 'No often-used colour is missing.'}
Gaps reported: ${notes(result.gaps).length}. Passing tokens by type: ${JSON.stringify(c.entries.reduce((a, e) => ({ ...a, [e.type]: (a[e.type] ?? 0) + 1 }), {}))}
First 30 passing: ${c.entries.slice(0, 30).map((e) => e.id).join(', ')}`

/**
 * `on(event, detail)` reports progress. `script` runs code, `morePages` fetches pages the AI asked for.
 * Returns { tokens, rejected, missed, gaps, problems, disputes, method, tries, scripts }.
 */
export async function extractSource({ source, data, cwd, model, command, on = () => {}, morePages, script = runScript, saveScript = () => {} }) {
  let text = firstPrompt(source), sessionId, tries = 0, askedPages = false, best = null, lastProblem = 'no usable reply', strays = 0
  let index = indexOf(data)
  while (tries < TRIES) {
    on('thinking', { try: tries + 1 })
    const turn = await ask({ cwd, command, sessionId, model, text, onActivity: (kind, detail) => on(kind, { try: tries + 1, detail }) })
    sessionId = turn.sessionId
    if (best && block(turn.reply, 'alchemy-accept') !== null) break
    let result = null, method = null
    try {
      const wanted = !askedPages && morePages ? jsonBlock(turn.reply, 'alchemy-pages') : null
      if (wanted) {
        askedPages = true
        const got = await morePages(Array.isArray(wanted) ? wanted : [])
        index = indexOf(data)
        text = got
        continue
      }
      const code = block(turn.reply, 'alchemy-script')
      if (code !== null) {
        tries++
        method = 'script'
        saveScript(tries, code)
        on('running', { try: tries })
        result = await script(code, data)
      } else {
        result = jsonBlock(turn.reply, 'alchemy-result')
        if (result) { tries++; method = 'judgement' }
      }
      if (!result) {
        if (++strays > 1) break
        text = 'Reply with one alchemy-script or alchemy-result block' + (best ? ', or an empty alchemy-accept block to keep the last result.' : '.')
        continue
      }
      on('checking', { try: tries })
      const checked = checkResult(result, data, index)
      if (!checked.entries.length) throw new Error(`No token passed the check. ${checked.rejected.slice(0, 10).map((r) => `${r.id}: ${r.why}`).join('; ')}`)
      // A later try that finds much less is a mistake, not an improvement.
      if (!best || checked.entries.length >= best.tokens.length * 0.5) {
        best = { tokens: checked.entries, rejected: checked.rejected, missed: checked.missed, gaps: notes(result.gaps), problems: [...notes(result.problems), ...checked.repairs], questions: checked.questions, copies: Array.isArray(result.copies) ? result.copies.slice(0, 40) : [], disputes: Array.isArray(result.disputes) ? result.disputes.slice(0, 100) : [], method, tries }
      }
      if (tries >= TRIES) break
      text = `Try ${tries} of ${TRIES}. ${summarise(checked, result)}\nIf this can be better, reply with a new alchemy-script or alchemy-result block (complete, not only the changes). If it is as good as the captures allow, reply with an empty block:\n\`\`\`alchemy-accept\n\n\`\`\``
    } catch (e) {
      lastProblem = e.message
      if (!result && method !== 'script') tries++
      if (tries >= TRIES) break
      text = `Try ${tries} of ${TRIES} failed: ${String(e.message).slice(0, 2000)}\nReply with a corrected alchemy-script or alchemy-result block${best ? ', or an empty alchemy-accept block to keep the earlier result' : ''}.`
    }
  }
  if (!best) throw new Error(`Could not be read after ${tries} ${tries === 1 ? 'try' : 'tries'}: ${String(lastProblem).slice(0, 300)}`)
  return { ...best, tries }
}
