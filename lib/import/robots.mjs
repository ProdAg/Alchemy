// robots.txt, as far as a polite reader needs it: the rules for everyone, longest match wins.
export function rules(text) {
  const out = []
  let agents = [], inRules = false
  for (const line of String(text).split('\n')) {
    const [, key, value] = line.replace(/#.*/, '').match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i) ?? []
    if (!key) continue
    const k = key.toLowerCase()
    if (k === 'user-agent') { if (inRules) { agents = []; inRules = false } agents.push(value.toLowerCase()) }
    else if (k === 'allow' || k === 'disallow') { inRules = true; if (value && agents.includes('*')) out.push({ allow: k === 'allow', path: value }) }
  }
  return out
}

export function allowed(list, path) {
  let best = null
  for (const r of list) {
    const anchored = r.path.endsWith('$')
    const pattern = new RegExp('^' + (anchored ? r.path.slice(0, -1) : r.path).split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (anchored ? '$' : ''))
    if (pattern.test(path) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r
  }
  return best ? best.allow : true
}
