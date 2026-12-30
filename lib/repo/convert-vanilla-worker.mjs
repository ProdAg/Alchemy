// Runs in its own process: compiles one vanilla-extract file with vanilla-extract's own compiler (readable class names) and prints what it produced as JSON:
// the final CSS (theme values already resolved) and what the file exports. The repository's code runs here exactly as it does under Storybook.
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'

const [pkgDir, file] = process.argv.slice(2)
const out = (o) => { process.stdout.write(JSON.stringify(o)); process.exit(0) }
try {
  const from = createRequire(join(pkgDir, 'package.json'))
  const find = (name) => { try { return from.resolve(`${name}/package.json`) } catch { return null } }
  // The integration package is a dependency of the Vite plugin, so with pnpm it is only reachable from there.
  const plugin = find('@vanilla-extract/vite-plugin') ?? find('@vanilla-extract/esbuild-plugin') ?? find('@vanilla-extract/webpack-plugin')
  const base = find('@vanilla-extract/integration') ?? (plugin && createRequire(plugin).resolve('@vanilla-extract/integration/package.json'))
  if (!base) out({ skipped: 'vanilla-extract is not installed here' })
  const { compile, processVanillaFile } = createRequire(base)('@vanilla-extract/integration')
  const { source } = await compile({ filePath: file, cwd: pkgDir, identOption: 'debug' })
  const css = []
  const js = await processVanillaFile({ source, filePath: file, identOption: 'debug', serializeVirtualCssPath: ({ source }) => { css.push(source); return `import '__virtual_css__'` } })
  out({ css: css.join('\n'), js })
} catch (e) { out({ skipped: `could not compile it: ${String(e.message).split('\n')[0].slice(0, 200)}` }) }
