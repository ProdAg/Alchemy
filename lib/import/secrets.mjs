// Removes what looks like a password, key or email address from a repository's text before anything keeps or reads it.
// ponytail: pattern based, so an unusual secret can slip through; the raw folder is never put in git.
const GONE = '[removed]'
const PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b(AKIA|ASIA)[0-9A-Z]{16}\b/g, /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, /\bsk-[A-Za-z0-9_-]{20,}\b/g,
  /\bxox[abeoprs]-[A-Za-z0-9-]{10,}\b/g, /\bAIza[0-9A-Za-z_-]{35}\b/g, /\bnpm_[A-Za-z0-9]{36}\b/g, /\b[sr]k_(live|test)_[A-Za-z0-9]{16,}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
]
// A value given to a name that says it is secret. "token" alone is not enough: design tokens are full of it.
const NAMED = /((?:api|secret|private|access|auth|client)[_-]?(?:key|token|secret)|password|passwd|_authToken|secret)(["']?\s*[:=]\s*["']?)(?!\[removed\])([^\s"',;]{8,})/gi
const CREDENTIAL_URL = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@:"']+:[^\s/@"']+@/gi
const EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.(com|org|net|io|co|uk|dev|app|ai|de|fr|eu|us|me|info)\b/g

/** In settings files, the names of variables are useful and their values are not kept. */
function stripSettings(text, path) {
  if (/vercel\.json$|firebase\.json$/i.test(path)) {
    try {
      const walk = (node, inside) => (node && typeof node === 'object'
        ? Object.fromEntries(Object.entries(node).map(([key, v]) => [key, walk(v, inside || /env|secret/i.test(key))]))
        : inside ? GONE : node)
      return JSON.stringify(walk(JSON.parse(text), false), (k, v) => v, 2)
    } catch { return GONE }
  }
  if (/\.env\.(example|sample|template)$/i.test(path)) return text.replace(/^(\s*(?:export\s+)?[A-Za-z_][\w.]*\s*=).*$/gm, `$1${GONE}`)
  if (/netlify\.toml$|wrangler\.toml$/i.test(path)) {
    let inside = false
    return text.split('\n').map((line) => {
      if (/^\s*\[/.test(line)) inside = /environment|vars|env\b/i.test(line)
      return inside ? line.replace(/^(\s*[\w."'-]+\s*=).*$/, `$1 "${GONE}"`) : line
    }).join('\n')
  }
  if (/\.ya?ml$/i.test(path) && /(workflows|actions|circleci|gitlab|docker-compose|pipelines)/i.test(path)) {
    let depth = -1
    return text.split('\n').map((line) => {
      const indent = line.search(/\S/)
      if (depth >= 0 && indent >= 0 && indent <= depth) depth = -1
      if (/^\s*(env|environment|secrets|variables):\s*$/.test(line)) { depth = indent; return line }
      return depth >= 0 ? line.replace(/^(\s*(?:-\s*)?[\w.-]+\s*[:=])\s*.+$/, `$1 ${GONE}`) : line
    }).join('\n')
  }
  return text
}

export function clean(text, path) {
  let out = stripSettings(text, path)
  const settings = out !== text
  const before = out
  for (const p of PATTERNS) out = out.replace(p, GONE)
  out = out.replace(NAMED, (whole, name, join, value) => (/^(\{|\$|var\(|process\.|env\.|<|#[0-9a-f]{3,8}\b)/i.test(value) ? whole : `${name}${join}${GONE}`)).replace(CREDENTIAL_URL, `$1${GONE}@`)
  const secret = out !== before
  out = out.replace(EMAIL, '[email removed]')
  return { text: out, removed: secret || settings }
}
