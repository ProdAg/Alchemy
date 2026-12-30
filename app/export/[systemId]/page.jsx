import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { notFound } from 'next/navigation'
import { storeAt } from '../../../lib/store.mjs'

export const dynamic = 'force-dynamic'
const ORDER = ['CHANGES.md', 'tokens.css', 'tokens.json']

/** The latest push of one system, read-only. */
export default async function Export({ params }) {
  const { systemId } = await params
  const store = storeAt(process.env.ALCHEMY_STORE || /*turbopackIgnore: true*/ process.cwd())
  // Only a known import's id is ever turned into a path; file names come from the folder itself.
  if (!store.ids().includes(systemId)) notFound()
  const folder = store.publishedDir(systemId)
  let names = []
  try { names = readdirSync(folder) } catch {}
  const rank = (n) => (ORDER.indexOf(n) + 1 || ORDER.length + 1)
  const files = names.filter((n) => !n.startsWith('.') && n !== 'release.json').sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  let release = null
  try { release = JSON.parse(readFileSync(join(folder, 'release.json'), 'utf8')) } catch {}
  return (
    <main className="export-page">
      <h1>{release ? `Export: version ${release.version}` : 'Nothing has been pushed yet'}</h1>
      {release && <p>The latest push of this system. Folder on this Mac: <code className="path">{folder}</code></p>}
      {files.map((name, i) => (
        <details key={name} open={i === 0}>
          <summary><code>{name}</code></summary>
          <pre tabIndex={0}>{readFileSync(join(folder, name), 'utf8')}</pre>
        </details>
      ))}
    </main>
  )
}
