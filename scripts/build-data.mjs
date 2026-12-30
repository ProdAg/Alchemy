// Builds data/systems/<id>/system.json (what the app and the chat read) from the saved import runs.
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { walk } from '../lib/model.mjs'
import { compose } from '../lib/edits.mjs'
import { storeAt } from '../lib/store.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const T = join(ROOT, 'tests/extract-tokens')
const json = (p) => JSON.parse(readFileSync(join(T, p), 'utf8'))
const x = (t) => t.$extensions?.alchemy ?? {}

function dtcg(file) {
  return walk(json(file)).map(([id, t]) => {
    const m = x(t)
    const raw = m.formula ? `{${m.formula.ref}}` : t.$value
    return {
      id, type: t.$type, layer: m.layer ?? null, origin: m.origin ?? null, confidence: m.confidence ?? null,
      evidence: [].concat(m.evidence ?? []).map((e) => (typeof e === 'string' ? e : JSON.stringify(e))),
      provenance: [].concat(m.provenance ?? []).map((p) => (typeof p === 'string' ? p : Object.values(p).join(' '))),
      nameSource: m.nameSource ?? null,
      raw: m.brokenReference ? m.statedValue : raw,
      formula: m.formula ?? null,
      proposedFix: m.proposedFix ?? null,
      broken: !!m.brokenReference,
      resolved: m.formula ? t.$value : null,
      themes: {}, contexts: m.contexts ?? null, responsive: m.responsive ?? null,
    }
  })
}

function documented() {
  return dtcg('adamgraydesign/full/tokens.stated.json').map(({ resolved, ...e }) => ({
    ...e,
    // A broken reference stays as written and has no value. A formula is worked out by the model.
    raw: e.broken || e.formula ? null : e.raw,
    written: e.broken ? e.raw : undefined,
  }))
}

function vibe() {
  const file = json('vibe/tokens.stated.json')
  return Object.entries(file).map(([id, t]) => {
    const m = x(t)
    const asRaw = (v) => (typeof v === 'string' ? v : null)
    return {
      id, type: t.$type, layer: m.layer === 'not stated' ? null : m.layer, origin: 'stated', confidence: null, evidence: [],
      provenance: [m.provenance], nameSource: m.nameSource, raw: asRaw(m.statedValue), formula: null, proposedFix: null,
      themes: m.themes ?? {}, contexts: null, responsive: null,
    }
  })
}

const note = (text, tokens = []) => ({ text, tokens })
const SYSTEMS = [
  {
    id: 'adam-documented', name: 'adamgraydesign.com', run: 'From your documentation', captured: '2026-11-28',
    summary: 'Tokens published on the token naming page, extracted by script. No inferred tokens are added.',
    report: 'adamgraydesign/full/report.md', tokens: documented,
    problems: () => [
      ...json('adamgraydesign/full/problems.json').map((p) => note(p)),
      note('Changing color.brand.primary does not change the primary button token (color.button.bg_scheme_one).', ['color.brand.primary', 'color.button.bg_scheme_one']),
      note('Live site: the button tested on /about does not change colour on hover; the custom cursor passes over it.'),
      note('Live site: keyboard focus on that button shows the browser default blue outline, not the documented ring.'),
      note('heading-small is documented as Open Sans but renders in Lora.'),
      note('"Heading xLarge" is documented as 32px with REM 3; it renders at 48px.'),
      note('The documented rounded radius resolves to 112; live buttons use 50px and design-system buttons 100px.'),
    ],
    gaps: () => [
      note('12 colours used on non-documentation pages are not in the published token set, including pink section colours, the AI purple and third-party brand colours.'),
      note('Typography is documented on its own page and is not in this token set.'),
      note('Motion driven by Webflow interactions and Lottie files was not captured.'),
      note('Colours inside images, SVG, video and embeds were not inspected.'),
    ],
  },
  {
    id: 'adam-inferred', name: 'adamgraydesign.com', run: 'Inferred from ordinary pages', captured: '2026-11-28',
    summary: 'Test run without the design system pages: roles and links inferred by AI from the live site. Known errors are listed under Problems.',
    report: 'adamgraydesign/blind/report.md', tokens: () => dtcg('adamgraydesign/blind/tokens.json').map(({ resolved, broken, proposedFix, formula, ...e }) => ({ ...e, formula: null, proposedFix: null })),
    problems: () => [
      note('Known error: button text is given as #6a6266 (the button container). The visible label is #50494d.', ['color.button.text', 'color.action.primary.text']),
      note('Known miss: no size scale. The published sizes are base 16 times a multiplier; this run made unlinked spacing values.'),
      note('Names differ from your documentation (peach and pink, not salmon and zinc), and there are no 50–900 scales because unseen shades are never created.'),
      note('Choosing peach as the main call to action is a judgement: the base button style is blue and themed pages swap the fill.', ['color.action.primary.background']),
    ],
    gaps: () => ['Button and link hover', 'A designed focus style', 'Pressed, disabled and visited states', 'Form fields', 'Error and status colours', 'A dark theme', 'Motion', 'Letter spacing, so no combined type styles'].map((g) => note(`Not seen, so not created: ${g}.`)),
  },
  {
    id: 'vibe', name: 'vibe.monday.com', run: 'Published CSS variables', captured: '2026-11-28',
    summary: 'CSS variables published in Vibe’s stylesheet, extracted by script. Stated tokens only: no roles or links have been inferred.',
    report: null, tokens: vibe,
    // A rebrand dark or black body also carries the plain dark or black class, so it inherits that theme.
    themeBases: { 'rebrand dark': 'dark', 'rebrand black': 'black' },
    problems: () => json('vibe/problems.json').map((p) => note(p, [p.match(/^--([\w-]+)/)?.[1]].filter(Boolean))),
    gaps: () => [
      note('Inference has not been run: tokens that hold a plain value have no inferred links, roles or layers.'),
      note('Values have not been compared with how the components render.'),
      note('Variables scoped to a single part of the page, and the Storybook copies (--sb-*), are left out.'),
      note('Type styles, breakpoints and motion rules written outside CSS variables are not included.'),
    ],
  },
]

/** One import, as it came in: token entries plus its notes. Edits are applied on top of this. */
export function buildImport(s) {
  const tokens = s.tokens()
  const ids = new Set(tokens.map((t) => t.id))
  const mentions = (n) => ({ ...n, tokens: n.tokens.length ? n.tokens.filter((i) => ids.has(i)) : [...ids].filter((i) => i.includes('.') && new RegExp(`(^|[\\s{(])${i.replaceAll('.', '\\.')}($|[\\s}),:;]|\\.$)`).test(n.text)) })
  const { tokens: _t, problems, gaps, report, ...meta } = s
  // Names in CSS variable imports are whole names; elsewhere they are dotted paths.
  return { ...meta, css: s.id === 'vibe', tokens, problems: problems().map(mentions), gaps: gaps().map(mentions) }
}

export const buildSystem = (s, edits = []) => compose(buildImport(s), edits)

export { SYSTEMS }

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const store = storeAt(process.env.ALCHEMY_STORE || ROOT)
  for (const s of SYSTEMS) {
    if (store.isDeleted(s.id)) { console.log(s.id, 'was deleted: not rebuilt'); continue }
    const base = buildImport(s)
    store.writeImport(s.id, base)
    const built = store.rebuild(s.id)
    const report = join(store.dataDir(s.id), 'report.md')
    if (s.report) copyFileSync(join(T, s.report), report)
    else writeFileSync(report, `# ${s.name}: ${s.run}\n\n${s.summary}\n\n## Counts\n- ${built.tokens.length} tokens\n- ${built.tokens.filter((t) => t.refs.length).length} point to another token by default\n- Themes: ${built.themes.join(', ')}\n\n## Not done\n${built.gaps.map((g) => `- ${g.text}`).join('\n')}\n`)
    const c = (f) => built.tokens.filter(f).length
    console.log(s.id, 'tokens', built.tokens.length, '| with refs', c((t) => t.refs.length), '| broken', c((t) => t.status === 'broken'), '| circular', c((t) => t.status === 'circular'), '| edited', c((t) => t.edited), '| problems', built.problems.length, '| gaps', built.gaps.length)
  }
  // Systems imported from the app are rebuilt from their own saved import.
  for (const id of store.ids().filter((id) => !SYSTEMS.some((s) => s.id === id))) console.log(id, 'tokens', store.rebuild(id).tokens.length, '(imported in the app)')
}
