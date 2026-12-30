'use client'
import { Children, useEffect, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize from 'rehype-sanitize'

const post = (body) => fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json())

/** An image that lives in the repository, fetched through the app (the page only allows its own images). */
function RepoImage({ systemId, from, src, alt, ...rest }) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    let stop = false
    post({ action: 'doc-image', id: systemId, from, src }).then((d) => { if (!stop) setUrl(d.dataUrl ?? '') }).catch(() => { if (!stop) setUrl('') })
    return () => { stop = true }
  }, [systemId, from, src])
  if (url === null) return <span className="img-wait" aria-hidden="true" />
  return url ? <img src={url} alt={alt ?? ''} {...rest} /> : <span>[image not found{alt ? `: ${alt}` : ''}]</span>
}

/**
 * Replies and reports can quote imported content: no images are loaded and links are shown, not followed.
 * With `doc` (the Documentation page, which shows the repository's own pages as GitHub does): links open, images from the
 * repository show, and the safe subset of HTML works (centred headings, details). Images from other sites are never loaded.
 */
export default function Markdown({ text, tokenIds, onToken, components, onComponent, block, doc }) {
  const link = (href, children) => {
    if (/^https?:\/\//i.test(href ?? '')) return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
    if (href?.startsWith('#')) return <a href={href}>{children}</a>
    const target = doc?.resolve(href ?? '')
    return target ? <a href={href} onClick={(e) => { e.preventDefault(); doc.open(target) }}>{children}</a> : <span>{children}</span>
  }
  // A component's name written in plain text is a link too (whole words, any capitalisation).
  const names = onComponent && components?.length ? [...components].sort((a, b) => b.name.length - a.name.length) : []
  const re = names.length ? new RegExp(`(?<![\\w-])(${names.map((c) => c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\w-])`, 'i') : null
  const linked = (children) => !re ? children : Children.map(children, (ch) => typeof ch !== 'string' ? ch : ch.split(re).map((part, i) => {
    const c = i % 2 ? names.find((x) => x.name.toLowerCase() === part.toLowerCase()) : null
    return c ? <button type="button" key={i} className="token-link" onClick={() => onComponent(c.id)}>{part}</button> : part
  }))
  const wrap = (Tag) => ({ children }) => <Tag>{linked(children)}</Tag>
  return (
    <div className={doc ? 'prose gh' : 'prose'}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={doc ? [rehypeRaw, rehypeSanitize] : []} components={{
        p: wrap('p'), li: wrap('li'), strong: wrap('strong'), em: wrap('em'), td: wrap('td'), h1: wrap('h1'), h2: wrap('h2'), h3: wrap('h3'),
        img: ({ alt, src, ...rest }) => doc && src && !/^(https?:)?\/\//i.test(src) && !src.startsWith('data:')
          ? <RepoImage systemId={doc.systemId} from={doc.path} src={src} alt={alt} width={rest.width} height={rest.height} />
          : <span>[image not loaded{alt ? `: ${alt}` : ''}]</span>,
        a: ({ href, children }) => doc ? link(href, children) : <span>{children} <code>{href}</code></span>,
        // Only chat replies pass `block`, so text in a report can never become a card.
        pre: ({ children }) => {
          const language = children?.props?.className?.match(/language-(alchemy-[a-z]+)/)?.[1]
          const card = language && block?.(language, String(children.props.children).trim())
          return card || <pre>{children}</pre>
        },
        code: ({ children, className }) => {
          const s = String(children)
          const id = tokenIds?.has(s) ? s : tokenIds?.has(s.replace(/^--/, '')) ? s.replace(/^--/, '') : null
          if (!id) { const c = onComponent && components?.find((x) => x.name === s); if (c) return <button type="button" className="token-link" onClick={() => onComponent(c.id)}>{s}</button> }
          return id ? <button type="button" className="token-link" onClick={() => onToken(id)}>{s}</button> : <code className={className}>{children}</code>
        },
      }}>{text}</ReactMarkdown>
    </div>
  )
}
