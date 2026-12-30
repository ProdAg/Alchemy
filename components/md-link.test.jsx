// @vitest-environment node
import { test, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import Markdown from './Markdown'

const components = [{ id: 'tooltip', name: 'Tooltip' }, { id: 'tt', name: 'Tooltip Text' }]
const html = (text) => renderToStaticMarkup(<Markdown text={text} components={components} onComponent={() => {}} />)

test('a component name in plain text is a link, whole words and longest name first', () => {
  const out = html('The Tooltip is fine. Tooltip Text too, but not Tooltips or a-Tooltip. **Tooltip** and `Tooltip`. The tooltip uses it.')
  expect(out.match(/token-link/g).length).toBe(5)
  expect(out).not.toContain('>Tooltips<')
  expect(out).toContain('>Tooltip Text</button>')
})
