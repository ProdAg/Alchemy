// One looping scene for each stage of an import: grey on white, drawn as static SVG (no data, nothing from outside).
// Each runs on a six-second loop (app/art.css) in which everything fades out and back in, so the loop has no visible seam.
// Keys are step-key prefixes from lib/import/worker.mjs.
const svg = (inner) => `<svg viewBox="0 0 280 160" width="280" height="160" focusable="false">${inner}</svg>`
const card = (x, y, w, h, cls = '') => `<rect class="a-card ${cls}" x="${x}" y="${y}" width="${w}" height="${h}" rx="13"/>`
const pill = (x, y, w, h = 10, cls = '') => `<rect class="a-pill ${cls}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}"/>`
const dot = (cx, cy, r, cls = '') => `<circle class="a-soft ${cls}" cx="${cx}" cy="${cy}" r="${r}"/>`
const tick = (x, y) => `<path class="a-tick" d="M${x - 4} ${y} l3.5 3.5 l6.5 -7.5" pathLength="1"/>`
const star = (x, y, s = 1) => `<path class="a-star" transform="translate(${x} ${y}) scale(${s})" d="M0 -9 L2.4 -2.4 L9 0 L2.4 2.4 L0 9 L-2.4 2.4 L-9 0 L-2.4 -2.4 Z"/>`
const g = (cls, d, inner, extra = '') => `<g class="${cls}" style="--d:${d}s;${extra}">${inner}</g>`
const badge = (cx, cy, d) => g('a-pop', d, `${dot(cx, cy, 9.5, 'a-ring')}${tick(cx, cy)}`)

export const ART = {
  // A browser window; three links are checked in turn, then the whole set earns a badge.
  check: svg(`${card(46, 20, 188, 122)}${dot(62, 34, 3)}${dot(72, 34, 3)}${dot(82, 34, 3)}${pill(96, 29, 110, 10, 'a-faint')}
    ${[0, 1, 2].map((i) => g('a-slidel', i * 0.9, `${dot(70, 66 + i * 26, 8)}${pill(88, 61 + i * 26, [78, 92, 64][i], 10)}${pill(88 + [78, 92, 64][i] + 8, 61 + i * 26, 20, 10, 'a-faint')}`) + badge(208, 66 + i * 26, i * 0.9 + 0.5)).join('')}
    ${g('a-pop', 3.4, `<circle class="a-seal" cx="226" cy="22" r="13"/>${tick(226, 22)}`)}`),
  // Pages flying in one after another and stacking on a tray.
  collect: svg(`<path class="a-trail" d="M24 38 C 60 10, 100 40, 118 84"/>
    <rect class="a-tray" x="76" y="116" width="128" height="14" rx="7"/>
    ${[0, 1, 2, 3].map((i) => g('a-fly', i * 1.05, `${card(92, 84 - i * 11, 96, 44)}${pill(104, 94 - i * 11, 40)}${pill(104, 110 - i * 11, 64, 7, 'a-faint')}`, `--r:${[-3, 2, -2, 3][i]}deg`)).join('')}
    ${[0, 1, 2, 3].map((i) => g('a-pop', i * 1.05 + 0.5, dot(116 + i * 16, 146, 3.5, 'a-lit'))).join('')}`),
  // A magnifier sweeps over a page and each thing it finds pops out as a swatch.
  look: svg(`${card(44, 22, 128, 116)}${pill(58, 36, 56)}<rect class="a-soft" x="58" y="54" width="100" height="26" rx="7"/>${[0, 1, 2].map((i) => pill(58, 92 + i * 14, [96, 72, 84][i], 7, 'a-faint')).join('')}
    ${[0, 1, 2, 3].map((i) => g('a-pop', 0.7 + i * 1.15, `${dot(212, 36 + i * 30, 11)}${dot(212, 36 + i * 30, 5, 'a-lit')}${pill(230, 32 + i * 30, 22, 8, 'a-faint')}`)).join('')}
    <g class="a-sweep"><circle class="a-glass" cx="0" cy="0" r="18"/><path class="a-handle" d="M13 13 L28 28"/></g>`),
  // Three ways to read it: each card lifts as the pointer reaches it, then one is chosen.
  approach: svg(`${[0, 1, 2].map((i) => {
    const cx = 67 + i * 76
    const glyph = [`M${cx - 4} 63 l-5 5 l5 5 M${cx + 4} 63 l5 5 l-5 5`, `M${cx} 62 v12 M${cx - 6} 68 h12`, `M${cx - 7} 66 h14 M${cx - 7} 71 h9`][i]
    return `<g class="a-lift${i}">${card(36 + i * 76, 42, 62, 76)}${dot(cx, 68, 13)}<path class="a-glyph" d="${glyph}"/>${pill(cx - 17, 92, 34, 7, 'a-faint')}${pill(cx - 11, 104, 22, 6, 'a-faint')}</g>`
  }).join('')}
    <rect class="a-pick" x="32" y="38" width="70" height="84" rx="17"/>
    ${g('a-late', 0, star(240, 28))}`),
  // Lines of code being typed, then the output chips appear.
  run: svg(`${card(34, 16, 212, 98)}${dot(50, 30, 3)}${dot(60, 30, 3)}${dot(70, 30, 3)}
    ${[[50, 46, 70], [62, 60, 96], [62, 74, 58], [50, 88, 82]].map(([x, y, w], i) => g('a-type', i * 0.7 + 0.2, pill(x, y, w, 8))).join('')}
    <g class="a-cursor-move"><rect x="0" y="0" width="6" height="11" rx="2"/></g>
    <g class="a-play"><circle class="a-ring-soft" cx="222" cy="32" r="11"/><path class="a-glyph-fill" d="M219 26 l10 6 l-10 6 z"/></g>
    ${[0, 1, 2].map((i) => g('a-pop', 2.7 + i * 0.4, `${card(34 + i * 72, 124, 64, 26, 'a-tight')}${dot(48 + i * 72, 137, 5, 'a-lit')}${pill(60 + i * 72, 133, 30, 8, 'a-faint')}`)).join('')}`),
  // A scan line moves down a table of values, ticking each one.
  values: svg(`${card(44, 16, 192, 128)}
    ${[0, 1, 2, 3].map((i) => `${dot(68, 44 + i * 26, 8, 'a-lit')}${pill(84, 39 + i * 26, [58, 72, 50, 64][i], 10)}${pill(150, 39 + i * 26, 28, 10, 'a-faint')}${badge(214, 44 + i * 26, i * 1.04)}`).join('')}
    <rect class="a-scan" x="52" y="30" width="176" height="28" rx="12"/>`),
  // Bars are redrawn on each try, the try counter steps up, and a loop turns.
  improve: svg(`${card(36, 24, 140, 112)}${[0, 1, 2, 3].map((i) => g('a-morph', i * 0.35, pill(52, 44 + i * 20, 108, 10), `--w0:${[.4, .3, .5, .35][i]};--w1:${[.9, .7, 1, .8][i]}`)).join('')}
    <g transform="translate(222 62)"><g class="a-spin"><path class="a-arc" d="M-16 0 a16 16 0 0 1 28 -10"/><path class="a-arc" d="M16 0 a16 16 0 0 1 -28 10"/><path class="a-arrow" d="M12 -18 l1 8 l-8 -1 M-12 18 l-1 -8 l8 1"/></g></g>
    ${[0, 1, 2].map((i) => g('a-pop', i * 1.7, dot(204 + i * 18, 108, 5, i === 2 ? 'a-lit' : '')) ).join('')}
    ${g('a-pop', 4.2, star(158, 34, 0.9))}`),
  // Two lists slide together and become one, ticked.
  combine: svg(`<g class="a-meetl">${card(26, 36, 84, 88)}${dot(44, 58, 7)}${pill(58, 53, 38)}${dot(44, 82, 7, 'a-lit')}${pill(58, 77, 30, 10, 'a-faint')}${pill(38, 102, 56, 8, 'a-faint')}</g>
    <g class="a-meetr">${card(170, 36, 84, 88)}${dot(188, 58, 7)}${pill(202, 53, 38)}${dot(188, 82, 7, 'a-lit')}${pill(202, 77, 30, 10, 'a-faint')}${pill(182, 102, 56, 8, 'a-faint')}</g>
    <g class="a-plus"><circle class="a-seal" cx="140" cy="80" r="12"/><path class="a-glyph" d="M134 80 h12 M140 74 v12"/></g>
    <g class="a-late">${card(96, 28, 88, 104)}${[0, 1, 2].map((i) => `${dot(116, 54 + i * 24, 7, i === 1 ? 'a-lit' : '')}${pill(130, 49 + i * 24, [38, 30, 36][i])}`).join('')}${dot(172, 118, 9, 'a-ring')}${tick(172, 118)}</g>`),
  // Loose swatches fly into a tidy list under a filling header.
  prepare: svg(`${card(56, 18, 168, 126)}${pill(72, 30, 96, 8, 'a-faint')}${g('a-grow', 0.4, pill(72, 30, 96, 8))}
    ${[0, 1, 2, 3].map((i) => g('a-sort', i * 0.3, `${dot(80, 62 + i * 25, 8, i % 2 ? 'a-lit' : '')}${pill(98, 57 + i * 25, [74, 52, 82, 60][i], 10)}${pill(184, 57 + i * 25, 22, 10, 'a-faint')}`, `--x:${[-90, 100, -70, 90][i]}px;--y:${[-40, -20, 50, 40][i]}px;--r:${[-14, 12, -9, 15][i]}deg`)).join('')}`),
  // Gaps in a list are filled in one by one by a star.
  complete: svg(`${card(46, 18, 188, 124)}${g('a-rise', 0, `${dot(70, 44, 8)}${pill(88, 39, 72)}`)}${g('a-rise', 0.3, `${dot(70, 70, 8)}${pill(88, 65, 90)}`)}
    <rect class="a-hole" x="62" y="88" width="148" height="18" rx="9"/><rect class="a-hole" x="62" y="114" width="118" height="18" rx="9"/>
    ${g('a-grow', 1.2, `${dot(70, 97, 8)}${pill(88, 92, 104)}`)}${g('a-grow', 3.0, `${dot(70, 123, 8, 'a-lit')}${pill(88, 118, 80)}`)}
    ${g('a-pop', 1.9, star(206, 92, 0.7))}${g('a-pop', 3.7, star(190, 122, 0.7))}
    <g class="a-wand">${star(0, 0, 1.1)}</g>`),
  // Warning badges are ticked off by a pointer as a bar fills.
  solve: svg(`${card(44, 16, 192, 128)}
    ${[0, 1, 2].map((i) => `${pill(62, 41 + i * 28, [88, 70, 80][i], 10)}${pill(62, 56 + i * 28 - 1, [60, 52, 56][i], 6, 'a-faint')}<g class="a-warnout" style="--d:${0.9 + i * 1.3}s"><circle class="a-warn" cx="208" cy="${48 + i * 28}" r="9.5"/><path class="a-bang" d="M208 43.5 v5.5 M208 52.5 v.5"/></g>${badge(208, 48 + i * 28, 0.9 + i * 1.3)}`).join('')}
    ${pill(62, 128, 156, 6, 'a-faint')}${g('a-fillbar', 0, pill(62, 128, 156, 6))}
    <path class="a-pointer" d="M0 0 l0 14 l4 -4 l3 7 l3 -1.5 l-3 -7 l5.5 0 z"/>`),
}

/** The picture for a step, or null. */
export const artFor = (key = '') => {
  const k = String(key)
  if (k.startsWith('check')) return 'check'
  if (k.startsWith('collect')) return 'collect'
  if (k.startsWith('look')) return 'look'
  if (k.startsWith('approach') || k.startsWith('decide')) return 'approach'
  if (k.startsWith('run-')) return 'run'
  if (k.startsWith('values-')) return 'values'
  if (k.startsWith('improve-')) return 'improve'
  if (k === 'combine') return 'combine'
  if (k === 'prepare') return 'prepare'
  if (k === 'complete') return 'complete'
  if (k === 'solve') return 'solve'
  return null
}
