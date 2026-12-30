// Change 35, M1: Save without Claude. When the component is new (and the repository keeps its components in one folder) or was written by generateComponent,
// its files are written from the design by code. Returns null when this does not apply, so Save asks Claude as before.
import { dirname, join, posix, basename } from 'node:path'
import { generateComponent, isGenerated } from './generate-component.mjs'
import { readText } from './read.mjs'
import { knownPackages } from './component-draft.mjs'

/** The props a story gives its component, read from the first `args: { ... }` of the story file: only plain true/false, numbers and strings. */
export function storyArgsOf(text) {
  const m = /args\s*:\s*\{([^{}]*)\}/.exec(String(text ?? '')); if (!m) return {}
  const out = {}
  for (const [, k, v] of m[1].matchAll(/([A-Za-z_]\w*)\s*:\s*(true|false|-?\d+(?:\.\d+)?|"[^"\n]*"|'[^'\n]*')\s*(?:,|$)/gm)) out[k] = v === 'true' ? true : v === 'false' ? false : /^-?\d/.test(v) ? Number(v) : v.slice(1, -1)
  return out
}

const mainFile = (c) => (c.files ?? []).find((x) => /\.(tsx|jsx)$/.test(x) && !/\.(stories|types|test|spec)\./.test(x))
const rel = (from, to) => { let r = posix.relative(from, to.replace(/\.(tsx|jsx|ts|js)$/, '')); if (!r.startsWith('.')) r = './' + r; return r.replace(/\/index$/, '') }

/** Where each component used as a layer lives, as an import from `folder`, and the props its Overview story gives it. */
/** The extension the repository's style modules use: scss when it has `.module.scss` files and no `.module.css`. */
export const styleExtFor = (files) => (files.some((f) => /\.module\.scss$/.test(f)) && !files.some((f) => /\.module\.css$/.test(f)) ? 'scss' : 'css')

export function nestedFor({ dir, spec, components = [], tracked, folder }) {
  const imports = {}, defaults = {}
  const walk = (n) => { if (n.type === 'component' && n.component) { const c = components.find((x) => x.name === n.component), f = c && mainFile(c); if (f) { const text = readText(dir, f) ?? ''; const named = new RegExp(`export\\s+(?:const|function|class)\\s+${n.component}\\b|export\\s*\\{[^}]*\\b${n.component}\\b`).test(text); imports[n.component] = { from: rel(folder, f), ...(named ? { named: n.component } : {}) }
    const story = (c.files ?? []).find((x) => /\.stories\./.test(x)) ?? [...tracked].find((x) => /\.stories\.(tsx?|jsx?)$/.test(x) && basename(x).split('.')[0].toLowerCase() === n.component.toLowerCase())
    if (story) defaults[n.component] = storyArgsOf(readText(dir, story)) } } n.children.forEach(walk) }
  walk(spec.root)
  return { imports, defaults }
}

export function planGenerated({ dir, spec, components = [], existing = [], tracked, roots = [], icons = {}, edit = false }) {
  let folder
  if (edit) {
    const tsx = existing.find((f) => f.endsWith(`/${spec.name}.tsx`) && isGenerated(readText(dir, f)))
    if (!tsx) return null
    folder = dirname(tsx)
  } else {
    if (roots.length !== 1) return null
    folder = `${roots[0].replace(/\/$/, '')}/${spec.name}`
  }
  const { imports, defaults } = nestedFor({ dir, spec, components, tracked, folder })
  const pk = knownPackages(dir, tracked), storybook = ['@storybook/react', '@storybook/react-vite', '@storybook/nextjs'].find((x) => pk.has(x)) ?? null
  const gen = generateComponent(spec, { imports, icons, defaults, storybook, styleExt: styleExtFor([...tracked]) })
  return { files: gen.files.map((f) => ({ path: `${folder}/${f.name}`, content: f.content })), folder }
}
