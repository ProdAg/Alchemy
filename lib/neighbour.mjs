// Where a new token goes: with the tokens it is named like.
const wordsOf = (id) => id.split(/[.\-_]/).filter(Boolean)
/** The layer shared by the tokens whose names start with the most of the same words, or undefined if none start alike. */
export function layerOfNeighbour(id, tokens) {
  const mine = wordsOf(id)
  let best = 0, layers = []
  for (const t of tokens) {
    if (t.id === id || t.id.startsWith('sets.')) continue
    const theirs = wordsOf(t.id)
    let n = 0
    while (n < mine.length && n < theirs.length && mine[n] === theirs[n]) n++
    if (n > best) { best = n; layers = [] }
    if (n === best && n > 0) layers.push(t.layer)
  }
  if (!best) return undefined
  const count = new Map()
  for (const l of layers) count.set(l, (count.get(l) ?? 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1])[0][0]
}
