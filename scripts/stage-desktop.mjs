// Puts exactly what the installed app needs in `stage/`: the built app, the source it runs from, and its production packages only (a clean
// node_modules, so the app is small and the packager never meets the development tools). electron-builder then packs `stage/`.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

const root = process.cwd(), stage = join(root, 'stage')
if (!existsSync(join(root, '.next-desktop'))) { console.error('Run `ALCHEMY_DIST=.next-desktop next build` first.'); process.exit(1) }
rmSync(stage, { recursive: true, force: true }); mkdirSync(stage)
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const app = { name: pkg.name, productName: pkg.build.productName, version: pkg.version, description: pkg.description, author: pkg.author, homepage: pkg.homepage, repository: pkg.repository, main: pkg.main, type: pkg.type, dependencies: pkg.dependencies }
writeFileSync(join(stage, 'package.json'), JSON.stringify(app, null, 2))
cpSync(join(root, 'package-lock.json'), join(stage, 'package-lock.json'))
for (const f of ['desktop', 'lib', 'public', 'next.config.mjs', 'proxy.js']) cpSync(join(root, f), join(stage, f), { recursive: true, filter: (s) => !/\.test\.mjs$/.test(s) })
cpSync(join(root, '.next-desktop'), join(stage, '.next-desktop'), { recursive: true, filter: (s) => !s.includes('.next-desktop/cache') })
const r = spawnSync('npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], { cwd: stage, stdio: 'inherit' })
process.exit(r.status ?? 1)
