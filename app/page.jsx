import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import App from '../components/App'

export const dynamic = 'force-dynamic'
const ORDER = ['adam-documented', 'adam-inferred', 'vibe']

/** One bad file must not hide the other systems. */
function load() {
  const dir = join(process.env.ALCHEMY_STORE || /*turbopackIgnore: true*/ process.cwd(), 'data/systems')
  let ids = []
  try { ids = readdirSync(dir).filter((f) => !f.startsWith('.')) } catch {}
  const rank = (i) => (ORDER.indexOf(i) + 1 || ORDER.length + 1)
  return ids.sort((a, b) => rank(a) - rank(b)).map((id) => {
    try {
      const s = JSON.parse(readFileSync(join(dir, id, 'system.json'), 'utf8'))
      if (!Array.isArray(s.tokens) || !Array.isArray(s.problems) || !Array.isArray(s.gaps)) throw new Error('missing tokens, problems or gaps')
      let report = ''
      try { report = readFileSync(join(dir, id, 'report.md'), 'utf8') } catch {}
      return { ...s, id, report }
    } catch (e) {
      return { id, name: id, run: 'Could not be read', error: e.message, tokens: [], problems: [], gaps: [], themes: [], report: '' }
    }
  })
}

export default function Page() {
  return <App systems={load()} />
}
