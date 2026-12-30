// What stack a working copy is made of, read from its files (no AI, nothing run). Every later step keys off this: how its components are styled (so which
// writer the Build tab uses and whether they can be converted), how its packages resolve (so the preview can read source instead of building), where
// its tokens live. A system can mix styles; `styling` lists each with how many component style files use it, and `main` is the most used.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'

// Files git lists that are gone from disk (deleted, not yet committed) are not part of the stack any more; files added with intent-to-add are.
const tracked = (dir) => { try { return execFileSync('git', ['-C', dir, 'ls-files', '-z'], { maxBuffer: 5e7 }).toString().split('\0').filter((f) => f && existsSync(join(dir, f))) } catch { return [] } }
const json = (dir, f) => { try { return JSON.parse(readFileSync(join(dir, f), 'utf8')) } catch { return null } }
const OUT = /(^|\/)(node_modules|dist|build|storybook-static|\.next|coverage)\//

/** How a style file is written: the styling kinds the app knows. */
export function stylingOf(file) {
  if (/\.css\.ts$/.test(file)) return 'vanilla-extract'
  if (/\.module\.s[ac]ss$/.test(file)) return 'scss-modules'
  if (/\.module\.css$/.test(file)) return 'css-modules'
  if (/\.s[ac]ss$/.test(file)) return 'scss'
  if (/\.css$/.test(file)) return 'css'
  return null
}

export function profileOf(dir, files = tracked(dir)) {
  const own = files.filter((f) => !OUT.test(f))
  // A component's own style files decide the main kind: tokens, demo apps and documentation sites use plain CSS whatever the components do.
  const NOT_COMPONENT = /(^|\/)(apps?|examples?|docs?|website|\.unicornix|stories|storybook[^/]*)\//i
  const comp = own.filter((f) => /(^|\/)components?\//i.test(f) && !NOT_COMPONENT.test(f))
  const count = (list) => { const o = {}; for (const f of list) { const k = stylingOf(f); if (k) o[k] = (o[k] ?? 0) + 1 } return o }
  const styles = Object.keys(count(comp)).length ? count(comp) : count(own)
  const root = json(dir, 'package.json') ?? {}
  const pkgs = own.filter((f) => /(^|\/)package\.json$/.test(f)).map((f) => ({ dir: dirname(f) === '.' ? '' : dirname(f), json: json(dir, f) ?? {} }))
  const deps = new Set(pkgs.flatMap((p) => ['dependencies', 'devDependencies', 'peerDependencies'].flatMap((k) => Object.keys(p.json[k] ?? {}))))
  const has = (re) => [...deps].some((d) => re.test(d))
  const manager = existsSync(join(dir, 'pnpm-workspace.yaml')) || existsSync(join(dir, 'pnpm-lock.yaml')) ? 'pnpm' : existsSync(join(dir, 'yarn.lock')) ? 'yarn' : existsSync(join(dir, 'package-lock.json')) ? 'npm' : 'npm'
  const workspace = !!(root.workspaces || existsSync(join(dir, 'pnpm-workspace.yaml')) || existsSync(join(dir, 'lerna.json')))
  const cssInJs = ['styled-components', '@emotion/react', '@emotion/styled', '@stitches/react', '@mui/material', '@mui/system'].filter((d) => deps.has(d))
  const tailwind = deps.has('tailwindcss')
  // The kind that styles the most files: CSS-in-JS and Tailwind have no style files of their own, so they count when the dependency is there and no file kind is.
  const ranked = Object.entries(styles).sort((a, b) => b[1] - a[1])
  const main = ranked[0]?.[0] ?? (cssInJs.length ? 'css-in-js' : tailwind ? 'tailwind' : null)
  // Packages that are only reachable once built: their package.json points main/module/exports at dist, and a src folder exists to read instead.
  const sourceReadable = pkgs.filter((p) => p.json.name && /(^|[/"])(\.\/)?(dist|build|lib)\//.test(JSON.stringify([p.json.main, p.json.module, p.json.exports, p.json.types]))
    && own.some((f) => f.startsWith(`${p.dir ? p.dir + '/' : ''}src/`))).map((p) => ({ name: p.json.name, dir: p.dir }))
  const storybook = own.some((f) => /(^|\/)\.storybook\/main\.[cm]?[jt]s$/.test(f))
  const profile = main === 'vanilla-extract' || (styles['vanilla-extract'] && !styles['scss-modules'] && !styles['css-modules']) ? 'vanilla-extract'
    : main === 'scss-modules' || main === 'scss' ? 'scss-monorepo'
    : main === 'css-modules' ? 'css-modules'
    : main === 'css' ? 'plain-css'
    : main === 'css-in-js' ? 'css-in-js' : main === 'tailwind' ? 'tailwind' : 'unknown'
  return { profile, main, styling: Object.fromEntries(ranked), manager, workspace, cssInJs, tailwind, sourceReadable, storybook, packages: pkgs.filter((p) => p.json.name).length }
}
