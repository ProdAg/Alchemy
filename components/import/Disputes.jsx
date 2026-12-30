'use client'
import Select from '../Select'
import { useState } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { swatch } from '../../lib/model.mjs'
import { about, label } from './label'

const Swatch = ({ type, value }) => (swatch(type, value) ? <span className="swatch" style={{ '--c': value }} aria-hidden="true" /> : null)
const from = (draft, option) => option.sources.map((id) => draft.sources.find((s) => s.id === id)?.name).join(', ')

/** Shown only when sources disagree. Each choice is saved at once; switching approach keeps earlier choices. */
export default function Disputes({ draft, onDecide, busy }) {
  const pending = draft.disputes.filter((d) => d.choice === null)
  const canOrder = pending.some((d) => d.orderable)
  const [mode, setMode] = useState(null)
  const [order, setOrder] = useState(draft.order)
  const [base, setBase] = useState(draft.order[0])
  const made = draft.disputes.length - pending.length
  const move = (i, by) => { const next = [...order]; [next[i], next[i + by]] = [next[i + by], next[i]]; setOrder(next) }
  const choices = [
    canOrder && ['order', 'Choose a source order', 'Rank the sources; the highest one’s value wins.'],
    ['review', 'Review disputed values', 'See what each source says and choose.'],
    ['ai', 'Let AI decide', 'Claude chooses from the evidence and says why. Unclear ones stay with you.'],
    canOrder && draft.themeNote && ['themes', 'Keep as themes', draft.themeNote],
  ].filter(Boolean)
  const shown = mode === 'order' && !canOrder ? 'review' : mode === 'themes' && !(canOrder && draft.themeNote) ? null : mode
  return (
    <section>
      <h3>{pending.length} disputed value{pending.length === 1 ? '' : 's'}</h3>
      {draft.outdated && <p role="alert">{draft.outdated}</p>}
      <p>Your sources disagree. {made > 0 ? `${made} already chosen; these choices stay. ` : ''}Choose how to settle {made > 0 ? 'the rest' : 'them'}. Everything stays a draft until you create the system.</p>
      <div className="dispute-modes" role="group" aria-label="How to settle disputed values">
        {choices.map(([key, title, help]) => (
          <button key={key} type="button" className="mode" aria-pressed={shown === key} disabled={busy || !!draft.outdated} onClick={() => setMode(key)}><strong>{title}</strong><span>{help}</span></button>
        ))}
      </div>
      {shown === 'order' && (
        <div className="dispute-panel">
          <ol className="source-order">
            {order.map((id, i) => {
              const s = draft.sources.find((x) => x.id === id)
              return (
                <li key={id}>
                  <span>{i + 1}. {s.name}<small>{{ system: 'has a design system', none: 'no design system', repo: 'code repository' }[s.kind]}</small></span>
                  <button type="button" className="icon-btn" aria-label={`Move ${s.name} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={15} /></button>
                  <button type="button" className="icon-btn" aria-label={`Move ${s.name} down`} disabled={i === order.length - 1} onClick={() => move(i, 1)}><ArrowDown size={15} /></button>
                </li>
              )
            })}
          </ol>
          {pending.some((d) => !d.orderable) && <p className="hint">Ranking can’t settle {pending.filter((d) => !d.orderable).length} of these, because one source gives more than one value. They stay for you to review or for AI.</p>}
          <button type="button" className="button primary" disabled={busy} onClick={() => onDecide({ mode: 'order', order })}>Apply this order</button>
        </div>
      )}
      {shown === 'ai' && <div className="dispute-panel"><p>Claude will decide the {pending.length} remaining. This uses your subscription.</p><button type="button" className="button primary" disabled={busy} onClick={() => onDecide({ mode: 'ai' })}>Let AI decide</button></div>}
      {shown === 'themes' && (
        <div className="dispute-panel">
          <label>Default theme <Select className="select" value={base} onChange={(e) => setBase(e.target.value)}>{draft.sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></label>
          <p className="hint">Each other site’s value becomes a theme named after it.</p>
          <button type="button" className="button primary" disabled={busy} onClick={() => onDecide({ mode: 'themes', base })}>Keep as themes</button>
        </div>
      )}
      {(shown === 'review' || draft.disputes.some((d) => d.unclear && d.choice === null)) && (
        <ul className="disputes">
          {pending.map((d) => (
            <li key={d.id}>
              <fieldset disabled={busy || !!draft.outdated}>
                <legend><code>{d.token}</code> <span className="badge">{about(d.slots)}</span></legend>
                {d.unclear && <p className="hint">AI left this for you: {d.unclear}</p>}
                {/* Buttons, not radios: arrowing through radios would save a choice. */}
                {d.options.map((o, i) => (
                  <button key={i} type="button" className="option" onClick={() => onDecide({ mode: 'one', dispute: d.id, option: i })}>
                    <Swatch type={d.type} value={o.value} />
                    <span><code>{o.value}</code><small>{from(draft, o)}{o.where ? `: ${o.where}` : ''}</small></span>
                    <span className="use">Use this</span>
                  </button>
                ))}
              </fieldset>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** In the review: every disputed value, who chose it, and a way to change it. */
export function Chosen({ draft, onDecide, busy }) {
  return (
    <ul className="disputes">
      {draft.disputes.map((d) => (
        <li key={d.id}>
          <p><code>{d.token}</code> <span className="badge">{about(d.slots)}</span> <span className="badge">{d.theme ? 'Themes' : { you: 'Chosen by you', ai: 'Chosen by AI', order: 'By source order' }[d.by]}</span></p>
          {d.reason && !d.theme && <p className="hint">{d.reason}</p>}
          <div className="chosen-row">
            <Swatch type={d.type} value={d.options[d.choice].value} />
            <Select className="select" aria-label={`Value for ${d.token}, ${about(d.slots)}`} value={d.choice} disabled={busy} onChange={(e) => onDecide({ mode: 'one', dispute: d.id, option: Number(e.target.value) })}>
              {d.options.map((o, i) => <option key={i} value={i}>{o.value} ({from(draft, o)})</option>)}
            </Select>
          </div>
        </li>
      ))}
    </ul>
  )
}
