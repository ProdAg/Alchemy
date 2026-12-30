// Change 35 M4c: a converted component must keep every CSS declaration the original had, including the ones no story shows (focus rings, disabled looks, media queries).
// Both sides are reduced to "where it applies | property | value" and the original's must all be found in the new CSS. Class names are ignored (they are renamed);
// what a rule applies under is kept: the pseudo-classes of its last part (:hover, :focus-visible...), the attribute or class conditions as "when", and any @media/@supports.
export const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '')
const norm = (v) => v.replace(/\s+/g, ' ').replace(/\s*,\s*/g, ',').replace(/\s*([()])\s*/g, '$1').replace(/;$/, '').trim().toLowerCase().replace(/^0(px|rem|em|%)$/, '0').replace(/\b0\.(\d)/g, '.$1')
const vendor = /^-(webkit|moz|ms|khtml|o)-/

export function blocks(css, ctx = '') {
  const out = []
  let i = 0
  while (i < css.length) {
    const open = css.indexOf('{', i); if (open < 0) break
    const head = css.slice(i, open).trim()
    let depth = 1, j = open + 1
    while (j < css.length && depth) { if (css[j] === '{') depth++; else if (css[j] === '}') depth--; j++ }
    const body = css.slice(open + 1, j - 1)
    if (/^@(media|supports|container|layer)/i.test(head)) out.push(...blocks(body, `${ctx}${head.replace(/\s+/g, ' ')} `))
    else if (!head.startsWith('@')) out.push({ ctx, selector: head, body })
    i = j
  }
  return out
}

/** The pseudo-classes of the last compound in one selector, in order: ".a .b:hover:not(.c)" -> ":hover:not". Attribute and class conditions on the last compound become "when". */
function where(sel) {
  const last = sel.trim().split(/\s*[>+~]\s*|\s+/).pop() ?? ''
  const pseudos = [...last.matchAll(/::?[a-z-]+/g)].map((m) => m[0]).sort().join('')
  const classes = (last.match(/\.[\w-]+/g) ?? []).length > 1 || /\[[^\]]+\]/.test(last) ? 'cond' : ''
  return `${pseudos}|${classes}`
}

/** The set of "context|where|property|value" keys of a stylesheet. */
export function declarations(css) {
  const keys = new Set(), latest = new Map()
  for (const { ctx, selector, body } of blocks(strip(css))) {
    for (const sel of selector.split(',')) {
      const w = where(sel)
      for (const d of body.split(';')) {
        const k = d.indexOf(':'); if (k < 0) continue
        const prop = d.slice(0, k).trim().toLowerCase(), value = norm(d.slice(k + 1))
        if (!prop || !value || prop.startsWith('--') && false || vendor.test(prop)) continue
        latest.set(`${ctx}|${w}|${prop}`, value) // the same property set twice for the same kind of rule: the later one is the one in force
      }
    }
  }
  for (const [k, v] of latest) { const [ctx, pseudos, cond, prop] = k.split('|'); keys.add(`${ctx}|${pseudos}|${cond}|${prop}|${v}`) }
  return keys
}

/** What the original declares that the new CSS does not: as short lines. A rule with a class or attribute condition (".a.disabled") may be written any other way in the
 *  new CSS, so only its declaration must exist somewhere in the same @media; a rule on a plain element or a pseudo-class (:hover, :focus-visible) must keep that pseudo-class. */
export function cssLost(beforeCss, afterCss, max = 8) {
  const after = [...declarations(afterCss)].map((k) => k.split('|')), seen = new Set(after.map((p) => p.join('|')))
  const lost = []
  for (const k of declarations(beforeCss)) {
    const [ctx, pseudos, cond, prop, ...v] = k.split('|'), value = v.join('|')
    const ok = cond === 'cond' ? after.some((p) => p[0] === ctx && p[3] === prop && p.slice(4).join('|') === value)
      : seen.has(k) || seen.has(`${ctx}|${pseudos}|cond|${prop}|${value}`)
    if (!ok) lost.push(`${ctx.trim() ? ctx.trim() + ' ' : ''}${pseudos || 'base'}: ${prop}: ${value}`)
  }
  return lost.length > max ? [...lost.slice(0, max), `and ${lost.length - max} more`] : lost
}
