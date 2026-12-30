// The style a new text layer starts with: the system's own body-text tokens (family, size, weight, line height, letter spacing, colour),
// the way a designer would pick them, so the layer looks like text from the system at once. Pure; the builder applies it.

const px = (v) => { const m = /^(-?[\d.]+)(px|rem|em)?$/.exec(String(v ?? '').trim()); return m ? parseFloat(m[1]) * (m[2] === 'px' || !m[2] ? 1 : 16) : null }
const own = (t) => !String(t.id).startsWith('sets.')
const link = (t) => `var(--${t.id})`
const HEADING = /(^|[-_])(h\d|title|heading|display|headline)([-_]|$)/
const MAIN = /paragraph|body|base/
const BODY = /paragraph|body|base|text|default|regular|medium|md|general/
const near = (list, target, get) => [...list].sort((a, b) => Math.abs(get(a) - target) - Math.abs(get(b) - target))[0]

// How dark a colour is, 0 (black) to 1 (white), from a hex or rgb() value; null when it can't be read. A see-through colour is taken as on white.
function lightness(v) {
  const t = String(v ?? '').trim().toLowerCase()
  let r, g, b, a = 1, m
  if ((m = /^#([\da-f]{3,8})$/.exec(t))) {
    const h = m[1].length <= 4 ? [...m[1]].map((c) => c + c).join('') : m[1]
    if (h.length !== 6 && h.length !== 8) return null
    r = parseInt(h.slice(0, 2), 16); g = parseInt(h.slice(2, 4), 16); b = parseInt(h.slice(4, 6), 16); if (h.length === 8) a = parseInt(h.slice(6, 8), 16) / 255
  } else if ((m = /^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(t))) {
    r = +m[1]; g = +m[2]; b = +m[3]; if (m[4] !== undefined) a = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : +m[4]
  } else return null
  const mix = (c) => 255 * (1 - a) + c * a
  const lin = (c) => { const x = mix(c) / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}
const SKIP = /(^|-)(on|disabled|muted|inverted|brand|placeholder|link|error|negative|positive|warning|success)(-|$)/

/** The colour token for text or icons that is closest to black: among colours whose name says text (or icon), the darkest. */
function darkest(ts, kind) {
  const c = ts.filter((t) => t.type === 'color' && kind.test(t.id) && !SKIP.test(t.id)).map((t) => [t, lightness(t.value)]).filter(([, l]) => l !== null)
  if (!c.length) return null
  const best = Math.min(...c.map(([, l]) => l))
  const near = c.filter(([, l]) => l <= best + 0.004).map(([t]) => t) // near-black ties go to the primary one
  return near.find((t) => /primary/.test(t.id)) ?? near[0]
}

/** What a new icon layer starts with: the system's icon colour closest to black, else its text colour. */
export function iconDefaults(tokens = []) {
  const ts = tokens.filter(own)
  const c = darkest(ts, /icon/) ?? darkest(ts, /text|font|foreground/)
  return c ? { color: link(c) } : {}
}

export function textDefaults(tokens = []) {
  const ts = tokens.filter(own)
  const of = (re, types) => ts.filter((t) => re.test(t.id) && (!types || types.includes(t.type)))
  const out = {}

  const fam = ts.filter((t) => t.type === 'fontFamily')
  const family = fam.find((t) => t.id === 'font-family') ?? fam.find((t) => !HEADING.test(t.id)) ?? fam[0]
  if (family) out.fontFamily = link(family)

  const sizes = of(/font-size|text-size|fontsize/, ['dimension', 'number']).filter((t) => px(t.value) !== null)
  const bodySizes = sizes.filter((t) => !HEADING.test(t.id))
  const size = bodySizes.find((t) => MAIN.test(t.id)) ?? bodySizes.find((t) => BODY.test(t.id)) ?? near(bodySizes.length ? bodySizes : sizes, 16, (t) => px(t.value))
  if (size) out.fontSize = link(size)

  const weights = ts.filter((t) => t.type === 'fontWeight' || /font-weight/.test(t.id)).filter((t) => Number.isFinite(parseFloat(t.value)) || /normal|regular/.test(String(t.value)))
  const weight = weights.find((t) => /normal|regular|default/.test(t.id)) ?? (weights.length ? near(weights, 400, (t) => (Number.isFinite(parseFloat(t.value)) ? parseFloat(t.value) : 400)) : null)
  if (weight) out.fontWeight = link(weight)

  const leads = of(/line-height|leading/, ['dimension', 'number']).filter((t) => px(t.value) !== null || Number.isFinite(parseFloat(t.value)))
  const suffix = size ? size.id.replace(/^.*font-size-?/, '') : ''
  const lead = (suffix && leads.find((t) => t.id.endsWith(`-${suffix}`))) ?? leads.filter((t) => !HEADING.test(t.id)).find((t) => BODY.test(t.id)) ?? (size && leads.length ? near(leads, px(size.value) * 1.5, (t) => px(t.value) ?? 0) : null)
  if (lead) out.lineHeight = link(lead)

  const tracks = of(/letter-spacing|tracking/, ['dimension', 'number']).filter((t) => !HEADING.test(t.id))
  out.letterSpacing = tracks.length ? link(tracks.find((t) => /normal|default|body|text/.test(t.id)) ?? tracks[0]) : 'normal'
  out.textAlign = 'left'

  const colour = darkest(ts, /text|font|foreground/)
  if (colour) out.color = link(colour)
  return out
}
