// Which part of the story stays outlined in the preview (the app tells the helper page; the page draws it).
// Order: a proposed change's rule, then the part whose drawer is open, then the part whose hover card is showing.
import { describeEdit, previewSelectors } from './code-proposals.mjs'

const TEXT_PROPS = /^(color|font|text|letter|line-height)/

/** picked: the drawer open now. held: the part the card was on when a drawer opened from it. hover: the card showing, if any. */
export function pinFor({ picked, held, hover }) {
  if (picked?.kind === 'proposal') {
    const d = describeEdit(picked), selectors = previewSelectors(d.selector)
    return selectors.length ? { selectors, part: TEXT_PROPS.test(d.changes[0]?.prop ?? '') ? 'text' : 'box' } : null
  }
  if (picked?.kind === 'style' && picked.locator) return { locator: picked.locator, part: picked.part }
  if (picked) return held ?? null
  return hover?.info?.locator ? { locator: hover.info.locator, part: hover.info.part } : null
}
