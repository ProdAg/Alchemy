'use client'
import { useState } from 'react'
import { Copy, Check } from 'lucide-react'

// A small highlighter for JSX/JS: comments, strings, tags, keywords, numbers. Not a parser; unknown text is left plain.
const RE = /(\/\/.*|\/\*[\s\S]*?\*\/)|('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`)|(<\/?[A-Za-z][\w.]*)|\b(import|export|from|const|let|var|return|function|default|true|false|null|undefined|new)\b|\b(\d+(?:\.\d+)?)\b/g
const CLS = [null, 'c', 's', 't', 'k', 'n']

export function highlight(code) {
  const out = []
  let last = 0, m
  RE.lastIndex = 0
  while ((m = RE.exec(code))) {
    if (m.index > last) out.push(code.slice(last, m.index))
    out.push(<span key={m.index} className={`hl-${CLS[m.findIndex((x, i) => i && x != null)]}`}>{m[0]}</span>)
    last = m.index + m[0].length
  }
  out.push(code.slice(last))
  return out
}

export function CopyButton({ text }) {
  const [done, setDone] = useState(false)
  const copy = async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500) } catch {} }
  return <button type="button" className="button copy-btn" onClick={copy} aria-label="Copy story code">{done ? <Check size={13} /> : <Copy size={13} />} {done ? 'Copied' : 'Copy'}</button>
}

export default function CodeView({ code }) {
  return <pre className="code-block code-lined"><code>{code.replace(/\n$/, '').split('\n').map((l, i) => <span key={i} className="code-line">{highlight(l)}</span>)}</code></pre>
}
