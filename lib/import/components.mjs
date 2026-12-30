// Components found in a repository (Change 13). Claude lists them; the app keeps only what holds up against the system and the files.
export const MAX_COMPONENTS = 10 // ponytail: Adam's first-test limit (D45); Button is always kept. Remove it later.

export const componentsPrompt = (source, count) => `Find the components of this design system in the repository ${source.url} (import source ${source.id}).
Files: ${source.id}-found.txt lists every file read, with its kind and the name it is saved under (${source.id}-files/…). Read the component code, styles, types and stories. complete-tokens.json holds the ${count} tokens of the system: use only these ids for "uses".
A component is something the code defines and exports for others to use (a React, Vue or web component). List at most ${MAX_COMPONENTS}: Button first, then those the most other components use, then those that use the most tokens.
For each give {"name","purpose" (one plain sentence),"files" (the repository paths where it is written, from the found list),"props" (names),"variants" ([{"name","values":[]}], such as size small, medium, large),"uses" ([{"token":"token.id","where":"background"}]: the tokens its styles refer to, with what for: background, text, border, padding, radius, shadow, motion...),"untokenised" (values it writes straight into its styles instead of a token, such as "#ffffff background")}.
A style that says var(--x) uses the token named x. Never invent a token or a file.
Reply with:
\`\`\`alchemy-components
[{"name":"Button","purpose":"…","files":["src/Button/Button.tsx"],"props":["size","kind"],"variants":[{"name":"size","values":["small","medium"]}],"uses":[{"token":"button-bg","where":"background"}],"untokenised":[]}]
\`\`\``

const clip = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '')
const list = (v, max, each) => (Array.isArray(v) ? v.slice(0, max).map(each).filter(Boolean) : [])

/** reply: what Claude sent. known: { tokens: Set of ids, files: Set of paths or null }. Returns the components, notes about what was left out, and the names not imported. */
/** Notes written before problems and gaps were told apart: a value written straight into a component, a use of a token that doesn't exist, or a colour no token holds is a problem (wrong or improvable), not a gap. */
export const IS_PROBLEM = /straight into its styles|which is not a token in this system|colours in use that no token holds/

export function checkComponents(reply, { tokens, files = null }) {
  const gaps = [], problems = [], seen = new Set(), made = []
  for (const c of Array.isArray(reply) ? reply : []) {
    const name = clip(c?.name, 60)
    if (!/^[A-Za-z][\w .-]{0,59}$/.test(name) || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    const uses = [], used = new Set()
    for (const u of Array.isArray(c.uses) ? c.uses.slice(0, 80) : []) {
      const token = clip(u?.token, 200), where = clip(u?.where, 40) || 'used'
      if (!token) continue
      if (!tokens.has(token)) { problems.push({ text: `${name} uses ${token}, which is not a token in this system. It was left out of ${name}’s uses. Create the token or change what ${name} uses.`, tokens: [] }); continue }
      if (!used.has(`${token}|${where}`)) { used.add(`${token}|${where}`); uses.push({ token, where }) }
    }
    for (const v of list(c.untokenised, 5, (x) => clip(x, 80))) problems.push({ text: `${name} writes ${v} straight into its styles instead of using a token. Make it a token so it can change in one place.`, tokens: [] })
    made.push({
      id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), name, purpose: clip(c.purpose, 200),
      files: list(c.files, 8, (f) => (typeof f === 'string' && f.length <= 300 && (!files || files.has(f)) ? f : null)),
      props: [...new Set(list(c.props, 30, (p) => clip(p, 30)))],
      variants: list(c.variants, 12, (v) => { const n = clip(v?.name, 30); return n ? { name: n, values: list(v.values, 12, (x) => clip(x, 30)) } : null }),
      uses,
    })
  }
  // Button first, then the order given, up to the limit.
  made.sort((a, b) => (/^button$/i.test(b.name) ? 1 : 0) - (/^button$/i.test(a.name) ? 1 : 0))
  const kept = made.slice(0, MAX_COMPONENTS)
  return { components: kept, gaps, problems, notImported: made.slice(MAX_COMPONENTS).map((c) => c.name) }
}
