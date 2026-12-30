// Starts the headless Chromium the importers and checks draw pages with. An installed app has no browser of its own yet: the first time one is
// needed it is fetched with Playwright's own installer (about 150 MB, once), then the launch is tried again.
import { chromium } from 'playwright'
import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

let installing = null
function install() {
  const cli = join(dirname(createRequire(import.meta.url).resolve('playwright/package.json')), 'cli.js')
  installing ??= new Promise((ok, fail) => execFile(process.execPath, [cli, 'install', 'chromium'], { timeout: 600_000, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }, (err, _o, se) => (err ? fail(new Error(`The browser for imports could not be downloaded. ${String(se).slice(-300)}`)) : ok()))).finally(() => { installing = null })
  return installing
}
export async function launchChromium(options) {
  try { return await chromium.launch(options) } catch (e) {
    if (!/Executable doesn't exist|playwright install/i.test(String(e?.message))) throw e
    await install()
    return chromium.launch(options)
  }
}
