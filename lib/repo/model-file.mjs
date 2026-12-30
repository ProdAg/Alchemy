// Change 35, layer 1: one file that says what a system is, in the same shape for every system (`model.json`). It is built from what the app already knows
// (the stack profile, the token list, the component records, the icons, the packages) and rewritten whenever those change; the files stay the truth,
// this is only the index. Views and tools read this instead of each re-scanning the repository.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { profileOf } from './profile.mjs'
import { findStorybook } from './run.mjs'
import { buildsNeeded } from './builds.mjs'

export const MODEL_VERSION = 1
const json = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')) } catch { return null } }
const kind = (f) => /\.(stories|story)\.[jt]sx?$/.test(f) ? 'story' : /\.(test|spec)\.[jt]sx?$/.test(f) ? 'test' : /\.(module\.(css|s[ac]ss)|css|s[ac]ss)$/.test(f) ? 'style' : /\.styles\.ts$|\.css\.ts$/.test(f) ? 'style' : /\.mdx?$/.test(f) ? 'docs' : /\.[jt]sx?$/.test(f) ? 'code' : 'other'

/** The model of one system. `data` is the app's data folder, `raw` its raw/repos/<id> folder; either may be missing (a system with no working copy has only tokens). */
export function buildModel({ id, dir, data, raw }) {
  const system = json(join(data, 'system.json')) ?? {}
  const comps = json(join(raw, 'components.json'))?.components ?? []
  const standardised = json(join(raw, 'standardise.json'))
  const independent = json(join(raw, 'independent.json'))
  const icons = json(join(data, 'icons.json'))
  let profile = null, preview = null
  if (dir && existsSync(dir)) {
    try { profile = profileOf(dir) } catch {}
    try { const sb = findStorybook(dir); if (sb) preview = { kind: 'storybook', in: sb.pkgDir || '.', buildsBeforeStart: buildsNeeded(dir, sb.pkgDir).map((b) => b.name) } } catch {}
  }
  const tokens = system.tokens ?? []
  const groups = {}
  for (const t of tokens) { const g = String(t.id).split('-').slice(0, 2).join('-'); groups[t.type ?? 'other'] = (groups[t.type ?? 'other'] ?? 0) + 1; void g }
  return {
    version: MODEL_VERSION, id, name: system.name ?? id, at: new Date().toISOString(),
    stack: profile && { profile: profile.profile, styling: profile.styling, packageManager: profile.manager, workspace: profile.workspace, packages: profile.packages },
    styling: { method: standardised && !standardised.failed ? 'css-modules' : profile?.main ?? null, converted: standardised?.converted ?? 0, left: standardised?.skipped ?? [] },
    preview,
    tokens: { count: tokens.length, byType: groups, themes: system.themes ?? [] },
    components: comps.map((c) => ({ id: c.id, name: c.name, purpose: c.purpose ?? '', props: c.props ?? [], variants: c.variants ?? [], files: (c.files ?? []).map((f) => ({ path: f, kind: kind(f) })) })),
    icons: { count: Array.isArray(icons) ? icons.length : Array.isArray(icons?.icons) ? icons.icons.length : 0 },
    origin: { independent: !!independent && !independent.failed, scope: independent?.scope ?? null },
  }
}

/** Write it to raw/repos/<id>/model.json and return it. */
export function writeModel({ root, id, dir, dataDir }) {
  const raw = join(root, 'raw/repos', id), model = buildModel({ id, dir, data: dataDir, raw })
  mkdirSync(dirname(join(raw, 'model.json')), { recursive: true })
  writeFileSync(join(raw, 'model.json'), JSON.stringify(model, null, 1))
  return model
}
