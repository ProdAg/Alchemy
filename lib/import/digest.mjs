// Short, readable summaries of a capture, in pieces small enough for the AI's reading tool.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

const LIMIT = 90000
const GROUPS = {
  colours: ['color', 'background-color', 'border-top-color', 'outline-color', 'background-image'],
  type: ['font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-transform'],
  shape: ['border-radius', 'border-top-width', 'box-shadow', 'outline-width', 'opacity', 'z-index'],
  space: ['padding-top', 'padding-left', 'margin-bottom', 'row-gap', 'column-gap', 'max-width'],
  motion: ['transition-duration', 'transition-timing-function', 'transition-property'],
}
const NOTHING = { 'background-color': 'rgba(0, 0, 0, 0)', 'background-image': 'none', 'box-shadow': 'none', 'z-index': 'auto', 'max-width': 'none', 'letter-spacing': 'normal', 'text-transform': 'none', 'row-gap': 'normal', 'column-gap': 'normal' }

export function usage(data) {
  const out = new Map() // property -> value -> { count, examples, pages }
  for (const page of data.pages) {
    for (const e of page.elements[1440] ?? []) {
      for (const [prop, value] of Object.entries(e.s)) {
        if (value === NOTHING[prop] || value === '') continue
        // A border or outline that isn't drawn has no colour or width worth reading.
        if (prop.startsWith('border-top-') && (e.s['border-top-style'] === 'none' || e.s['border-top-width'] === '0px')) continue
        if (prop.startsWith('outline-') && e.s['outline-style'] === 'none') continue
        if (prop === 'color' && !e.text) continue
        const values = out.get(prop) ?? out.set(prop, new Map()).get(prop)
        const v = values.get(value) ?? values.set(value, { count: 0, examples: new Set(), pages: new Set() }).get(value)
        v.count++
        v.pages.add(page.id)
        if (v.examples.size < 4) v.examples.add(`${e.tag}${e.cls ? '.' + e.cls.trim().split(/\s+/).slice(0, 3).join('.') : ''}${e.text ? ` "${e.text.slice(0, 24)}"` : ''}`)
      }
    }
  }
  return out
}

/** A summary too long for one read continues in numbered files (name-2.txt, name-3.txt). Nothing is dropped. */
export function split(name, lines, file = (i) => `${name}${i ? `-${i + 1}` : ''}.txt`) {
  const parts = [[]]
  let size = 0
  // A single line longer than a part is carried over in pieces.
  for (const line of lines.flatMap((l) => (l.length < LIMIT ? [l] : l.match(new RegExp(`[^]{1,${LIMIT - 1}}`, 'g'))))) {
    if (size + line.length + 1 > LIMIT) { parts.push([]); size = 0 }
    parts.at(-1).push(line)
    size += line.length + 1
  }
  const note = (i) => (parts.length > 1 ? [`(part ${i + 1} of ${parts.length}${i + 1 < parts.length ? `; continues in ${file(i + 1)}` : ''})`] : [])
  return Object.fromEntries(parts.map((p, i) => [file(i), [...note(i), ...p].join('\n') + '\n']))
}
const variableLines = (data) => data.variables.map((v) => `--${v.name}: ${v.value}   [${v.selector}] (${v.file})`.replace(/\s*\n\s*/g, ' '))

export function writeDigest(data, dir) {
  if (data.repo) return writeRepoDigest(data, dir)
  const files = {}
  const used = usage(data)
  for (const [group, props] of Object.entries(GROUPS)) {
    Object.assign(files, split(`${data.id}-used-${group}`, props.flatMap((prop) => {
      const values = [...(used.get(prop) ?? [])].sort((a, b) => b[1].count - a[1].count).slice(0, 80)
      return values.length ? [`## ${prop}`, ...values.map(([value, v]) => `${value}  — ${v.count} elements on ${v.pages.size} pages, e.g. ${[...v.examples].join('; ')}`), ''] : []
    })))
  }
  // Page text, design-system pages first, in files named -text-1.txt onwards.
  const first = (p) => /design|style|token|brand|color|colour|typograph|spacing|component/i.test(p.url)
  Object.assign(files,
    split(`${data.id}-variables`, variableLines(data)),
    split(`${data.id}-pages`, data.pages.map((p) => `${p.id}  ${p.url}  "${p.title}"  (${(p.elements[1440] ?? []).length} elements)`)),
    split(`${data.id}-states`, data.pages.flatMap((p) => p.states.filter((s) => Object.keys(s.hover).length || Object.keys(s.focus).length).map((s) => `${p.id} ${s.tag}.${s.cls.split(/\s+/).join('.')} "${s.text}"  hover=${JSON.stringify(s.hover)}  focus=${JSON.stringify(s.focus)}`))),
    split(`${data.id}-text`, [...data.pages].sort((a, b) => first(b) - first(a)).flatMap((p) => [`=== ${p.id} ${p.url}`, ...p.text.split('\n'), '']), (i) => `${data.id}-text-${i + 1}.txt`))
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
  return Object.keys(files)
}

function writeRepoDigest(data, dir) {
  const files = {
    ...split(`${data.id}-found`, data.files.map((f) => `${f.kind}  ${f.id}.txt  ${f.path}  (${f.text.length} characters)`)),
    ...split(`${data.id}-variables`, variableLines(data)),
  }
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
  return Object.keys(files)
}
