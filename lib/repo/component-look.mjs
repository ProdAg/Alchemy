// The look check (Adam, 2026-12-27): the saved component, drawn as its Overview story draws it, must look like the design preview the user approved in
// the Build tab. Both pages are drawn by the repository's own running Storybook server (plain pages, no story list, so no restart), in
// headless Chromium at the same size, and compared pixel by pixel. A difference comes back as text and three pictures for Claude to read.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { launchChromium } from '../browser.mjs'
import { entryFor, previewStyles } from './coffee-components.mjs'
import { HERE } from './component-draft.mjs'

const SIZE = { width: 900, height: 700 }
const PIXEL = 28 // a colour channel off by more than this counts as different (anti-aliasing stays under it)

/** Writes the page that draws the component's real file, beside the draft page. Returns its address, or null when no file draws it. */
export function writeRealPage(dir, name, files) {
  const main = files.find((f) => new RegExp(`/${name}\\.(tsx|jsx|ts|js)$`).test(f.path) && !/\.(stories|spec|test)\./.test(f.path))
  if (!main) return null
  const base = join(dir, HERE)
  const html = readFileSync(join(base, 'draft.html'), 'utf8')
  mkdirSync(base, { recursive: true })
  // The component is drawn as its Overview story draws it (the story's args), since a design's default look is often an opened or filled-in one.
  const story = files.find((f) => /\.stories\.(tsx|jsx|ts|js)$/.test(f.path))
  const imports = `${previewStyles(dir).map((x) => `import ${JSON.stringify(x)}\n`).join('')}import * as M from '/@fs${join(dir, main.path)}'\n${story ? `import * as S from '/@fs${join(dir, story.path)}'\n` : ''}`
  const body = `const C = M.default ?? M.${name}\nconst args = ${story ? '{ ...(S.default && S.default.args), ...(S.Overview && S.Overview.args) }' : '{}'}\nconst App = () => <C {...args} />`
  writeFileSync(join(base, 'real-main.jsx'), entryFor(dir).replace("import App from './coffee.jsx'", `${imports}${body}`))
  writeFileSync(join(base, 'real.html'), html.replace('draft-main.jsx', 'real-main.jsx'))
  return `/@fs${encodeURI(join(base, 'real.html'))}`
}

/** `draftUrl` and the real page are paths on the Storybook server at `port`. Returns [] when they match, else the problem lines. */
export async function lookCheck({ port, draftUrl, realUrl, outDir, name, ratio = 0.03 }) {
  const browser = await launchChromium()
  try {
    const shoot = async (url) => {
      const page = await browser.newPage({ viewport: SIZE }), errors = []
      page.on('pageerror', (e) => errors.push(String(e.message).split('\n')[0]))
      await page.goto(`http://127.0.0.1:${port}${url}`, { waitUntil: 'load', timeout: 45000 })
      await page.waitForFunction(() => document.getElementById('root')?.firstElementChild, null, { timeout: 30000 }).catch(() => {})
      await page.waitForTimeout(400)
      const root = page.locator('#root'), png = await root.screenshot().catch(() => null)
      await page.close()
      return { png, errors }
    }
    const [a, b] = [await shoot(draftUrl), await shoot(realUrl)]
    if (b.errors.length) return [`The component throws when it is drawn with its Overview story's props: ${b.errors[0].slice(0, 200)}`]
    if (!b.png) return [`The component draws nothing with its Overview story's props (the design preview shows something).`]
    if (!a.png) return null // the design preview itself did not draw: nothing to compare with
    const page = await browser.newPage()
    const r = await page.evaluate(async ([x, y, px]) => {
      const load = (s) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = `data:image/png;base64,${s}` })
      const [ia, ib] = [await load(x), await load(y)]
      const w = Math.max(ia.width, ib.width), h = Math.max(ia.height, ib.height)
      const draw = (img) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0); return { c, d: g.getImageData(0, 0, w, h) } }
      const [A, B] = [draw(ia), draw(ib)], out = document.createElement('canvas'); out.width = w; out.height = h
      const og = out.getContext('2d'), od = og.createImageData(w, h)
      let diff = 0
      for (let i = 0; i < A.d.data.length; i += 4) {
        const bad = Math.abs(A.d.data[i] - B.d.data[i]) > px || Math.abs(A.d.data[i + 1] - B.d.data[i + 1]) > px || Math.abs(A.d.data[i + 2] - B.d.data[i + 2]) > px
        if (bad) diff++
        od.data[i] = bad ? 220 : 255; od.data[i + 1] = bad ? 30 : 255; od.data[i + 2] = bad ? 30 : 255; od.data[i + 3] = 255
      }
      og.putImageData(od, 0, 0)
      return { diff, total: w * h, sa: [ia.width, ia.height], sb: [ib.width, ib.height], png: out.toDataURL('image/png').split(',')[1] }
    }, [a.png.toString('base64'), b.png.toString('base64'), PIXEL])
    await page.close()
    const share = r.diff / r.total, sizeOff = Math.abs(r.sa[0] - r.sb[0]) > 6 || Math.abs(r.sa[1] - r.sb[1]) > 6
    if (share <= ratio && !sizeOff) return []
    mkdirSync(outDir, { recursive: true })
    writeFileSync(join(outDir, 'look-design.png'), a.png); writeFileSync(join(outDir, 'look-component.png'), b.png); writeFileSync(join(outDir, 'look-diff.png'), Buffer.from(r.png, 'base64'))
    return [`The saved ${name} does not look like its design preview. Drawn as its Overview story, it is ${r.sb[0]}x${r.sb[1]} px and the design is ${r.sa[0]}x${r.sa[1]} px; ${(share * 100).toFixed(1)}% of the picture differs. Open look-design.png (what the design shows), look-component.png (what your files draw) and look-diff.png (red where they differ), then change the component's markup, CSS or default props until it draws the design's default look as its Overview story.`]
  } finally { await browser.close() }
}
