// Changes to component code that chat proposes (Change 23). Like token changes they are only data until the user applies them.
// Shared by the server and the card on screen, so both refuse the same things.
export const MAX_EDITS = 60
export const MAX_FILES = 20
export const MAX_FILE = 200 * 1024
const FIND = 4000, REPLACE = 8000
const EXT = /\.(tsx?|jsx?|mjs|cjs|css|scss|less|mdx)$/i
// Never editable from chat: git's own files, installed packages, the app's folder, workflows, lock files, project settings, environment files.
const NOT = [/(^|\/)(\.git|node_modules|\.alchemy|\.github|\.husky|\.storybook)(\/|$)/, /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|package\.json|tsconfig[^/]*\.json|\.env[^/]*)$/i, /(^|\/)[^/]*\.config\.[cm]?[jt]s$/i]

/** Why a path can't be edited from chat, or null. */
export function refusedPath(file) {
  if (typeof file !== 'string' || !file || file.length > 300) return 'That file name is not usable.'
  if (file.startsWith('/') || file.includes('\\') || file.includes('\0') || file.split('/').some((p) => p === '..' || p === '.' || p === '')) return `${file} is not a path inside the repository.`
  if (NOT.some((re) => re.test(file))) return `${file} can't be changed from chat (settings, installed packages and tooling are off limits).`
  if (!EXT.test(file)) return `${file} is not a script or style file.`
  return null
}

/** The text of an `alchemy-code` block as a list of edits, or why it can't be used. */
export function parseCodeProposal(text) {
  let list
  try { list = JSON.parse(text) } catch { return { error: 'This list of code changes could not be read.' } }
  if (!Array.isArray(list) || !list.length) return { error: 'This list of code changes could not be read.' }
  if (list.length > MAX_EDITS) return { error: `This holds ${list.length} changes; ${MAX_EDITS} is the most for one card. Ask for them in smaller sets.` }
  const edits = []
  for (const c of list) {
    if (!c || typeof c.find !== 'string' || !c.find.length || c.find.length > FIND || typeof c.replace !== 'string' || c.replace.length > REPLACE || c.find === c.replace) {
      return { error: `One change is not usable: each needs a file, the exact text to find (1 to ${FIND} characters) and different text to put in its place.` }
    }
    const why = refusedPath(c.file)
    if (why) return { error: why }
    edits.push({ file: c.file, find: c.find, replace: c.replace })
  }
  if (new Set(edits.map((e) => e.file)).size > MAX_FILES) return { error: `This touches more than ${MAX_FILES} files. Ask for fewer at a time.` }
  return { edits }
}

/** What one proposed edit changes, in plain parts: each property whose value differs (line by line), and the rule it sits in when the text shows it. */
export function describeEdit(e) {
  const a = e.find.split('\n'), b = e.replace.split('\n')
  const decl = (l) => /^\s*([\w-]+)\s*:\s*(.*?);?\s*$/.exec(l)
  const changes = []
  if (a.length === b.length) a.forEach((l, i) => { const x = decl(l), y = decl(b[i]); if (l !== b[i] && x && y && x[1] === y[1]) changes.push({ prop: x[1], from: x[2], to: y[2] }) })
  const open = a.find((l) => l.includes('{'))
  return { changes, selector: e.selector || (open ? open.replace(/\{.*$/, '').trim() : '') } // e.selector: the rule the app read from the file
}

/** A rule's selector as the preview can look it up: class names in a built page carry a hash (Tooltip_link__x1y2), so `.link` becomes `[class*="link"]`; states and nesting marks are dropped. */
export function previewSelector(sel) {
  return String(sel || '').split(',').map((part) => part
    .replace(/::?[a-zA-Z-]+(\([^)]*\))?/g, '').replace(/&/g, '')
    .replace(/\.([\w-]+)/g, '[class*="$1"]').replace(/\s+/g, ' ').trim())
    .filter((x) => x && /^[\w\s\[\]*="\->+~]+$/.test(x)).join(', ').slice(0, 400)
}

/** The rule's selector, then looser ones with the last part dropped each time (`.a .b .c`, `.a .b`, `.a`), because the story on screen often draws only the outer part. */
export function previewSelectors(sel) {
  const first = String(sel || '').split(',')[0]
  const parts = previewSelector(first).split(/\s+(?![^\[]*\])/).filter(Boolean)
  const out = []
  for (let n = parts.length; n > 0; n--) { const c = parts.slice(0, n).join(' '); if (!/[>+~]$/.test(c)) out.push(c) }
  return out
}
