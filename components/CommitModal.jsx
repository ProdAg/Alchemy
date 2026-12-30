'use client'
import Select from './Select'
import { useEffect, useRef, useState } from 'react'
import { X, Pencil, LoaderCircle } from 'lucide-react'
import RepoModal from './RepoModal'
import { describeChanges } from '../lib/repo/describe.mjs'
import { branchName } from '../lib/repo/branch.mjs'
import { needsOf, askSignIn } from '../lib/needs'
import ConnectionsPanel from './ConnectionsPanel'
import CodeBoxes from './CodeBoxes'

// A pasted address (https://name.vercel.app/r) becomes just its project name.
const projectName = (v) => v.trim().toLowerCase().replace(/^https?:\/\//, '').split(/[./\s]/)[0].replace(/[^a-z0-9-]/g, '')

async function call(body) {
  try {
    const res = await fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const data = await res.json().catch(() => ({ error: res.status === 403 ? 'Restart the app with npm start.' : 'The server sent an unreadable reply.' }))
    if (!res.ok) throw new Error(data.error)
    return data
  } catch (e) { throw e.message === 'Failed to fetch' ? new Error('The local server is not responding. Run npm start again.') : e }
}

/** What would be committed, then Commit and push. Nothing runs until the button. */
export default function CommitModal({ system, onClose, onDone, onPublished }) {
  const ref = useRef(null)
  const [info, setInfo] = useState(null)
  const [message, setMessage] = useState('')
  const [newBranch, setNewBranch] = useState(true)
  const [notes, setNotes] = useState(false)
  const [remote, setRemote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [repoOpen, setRepoOpen] = useState(false)
  const [fresh, setFresh] = useState(false)
  const [rights, setRights] = useState(null) // what this Mac may do on GitHub: { ok: true | false | null, reason }
  const noRights = !!info?.remote && rights?.ok === false
  // After GitHub (Change 25): what else this push publishes. The ticks are remembered per system in this browser.
  const memory = `alchemy-push-${system.id}`
  const saved = useRef(null)
  if (saved.current === null) { try { saved.current = JSON.parse(localStorage.getItem(memory) ?? '{}') } catch { saved.current = {} } }
  const [offer, setOffer] = useState(null) // { storybook: {url}|null, npm: {packages} }
  const [sbOn, setSbOn] = useState(!!saved.current.storybook)
  const [npmOn, setNpmOn] = useState(!!saved.current.npm)
  const [picks, setPicks] = useState({}) // package name -> { on, version }
  const [otp, setOtp] = useState('')
  const [tab, setTab] = useState('push') // 'push' | 'publish'
  const [gh, setGh] = useState(null) // GitHub's status: null while checking
  useEffect(() => { call({ action: 'connection-status', service: 'github' }).then(setGh).catch(() => setGh({ state: 'out' })) }, [])
  const [host, setHost] = useState(null) // { vercel, netlify } statuses: null while checking
  useEffect(() => { Promise.all(['vercel', 'netlify'].map((service) => call({ action: 'connection-status', service }).catch(() => ({ state: 'out' })))).then(([vercel, netlify]) => setHost({ vercel, netlify })) }, [])
  const hostOn = (id) => host?.[id]?.state === 'connected'
  const needHost = !!host && !hostOn('vercel') && !hostOn('netlify') // no host signed in: the Publish tab shows only the way to sign in
  useEffect(() => { if (host && !hostOn(regHost) && hostOn(regHost === 'vercel' ? 'netlify' : 'vercel')) setRegHost(regHost === 'vercel' ? 'netlify' : 'vercel') }, [host])
  const needGh = !!gh && gh.state !== 'connected' // not signed in: the Push tab shows only the sign-in
  const [regOn, setRegOn] = useState(!!saved.current.registry)
  const [regProject, setRegProject] = useState(saved.current.registryProject ?? '')
  const [regHost, setRegHost] = useState(saved.current.registryHost === 'netlify' ? 'netlify' : 'vercel')
  const [regBranch, setRegBranch] = useState('main')
  const [regBranches, setRegBranches] = useState(['main'])
  const [regCheck, setRegCheck] = useState(null) // { busy } | { ok, text }
  const [regRun, setRegRun] = useState(null) // { busy } | { ok, text }
  const [vc, setVc] = useState(null) // { installed, user } | null while loading
  const [vcBusy, setVcBusy] = useState('') // '' | 'install' | 'login'
  const [vcLogin, setVcLogin] = useState(null) // { url, code } while the person approves on vercel.com
  const [vcError, setVcError] = useState('')
  const [nameState, setNameState] = useState(null) // { free, reason }
  const refreshVc = () => call({ action: 'vercel-status' }).then(setVc).catch(() => setVc({ installed: false, user: null }))
  useEffect(() => { if (tab === 'publish') refreshVc() }, [tab])
  // While the person approves on vercel.com, ask every 2 s whether the sign-in has gone through.
  useEffect(() => {
    if (!vcLogin) return
    const t = setInterval(() => call({ action: 'vercel-status' }).then((s) => { if (s.user) { setVc(s); setVcLogin(null); setVcBusy('') } }).catch(() => {}), 2000)
    return () => clearInterval(t)
  }, [vcLogin])
  // First time: start from the system's name.
  useEffect(() => { if (tab === 'publish' && !regProject) call({ action: 'vercel-name', name: '', system: system.name }).then((r) => setRegProject((p) => p || r.suggestion || '')).catch(() => {}) }, [tab])
  useEffect(() => {
    setNameState(null)
    if (tab !== 'publish' || !regProject || regHost !== 'vercel') return
    const t = setTimeout(() => call({ action: 'vercel-name', name: regProject, system: system.name }).then(setNameState).catch(() => {}), 500)
    return () => clearTimeout(t)
  }, [tab, regProject, regHost])
  async function installVc() { setVcBusy('install'); setVcError(''); try { const r = await call({ action: 'vercel-install' }); if (!r.ok) setVcError(r.error); await refreshVc() } catch (e) { setVcError(e.message) } setVcBusy('') }
  async function connectVc() {
    setVcBusy('login'); setVcError('')
    try {
      const r = await call({ action: 'vercel-login' })
      if (r.error) { setVcError(r.error); setVcBusy(''); return }
      setVcLogin(r); window.open(r.url, '_blank', 'noopener')
    } catch (e) { setVcError(e.message); setVcBusy('') }
  }
  async function cancelVc() { await call({ action: 'vercel-login-cancel' }).catch(() => {}); setVcLogin(null); setVcBusy('') }
  const regUrl = regProject ? `https://${regProject}.${regHost}.app/r` : ''
  const [npmRights, setNpmRights] = useState(null)
  useEffect(() => { call({ action: 'publish-plan', id: system.id }).then((o) => { setOffer(o); setPicks(Object.fromEntries(o.npm.packages.map((p) => [p.name, { on: p.changed && !p.blocked, version: p.next ?? p.version }]))) }).catch(() => setOffer({ storybook: null, npm: { packages: [] } })) }, [system.id])
  useEffect(() => { if (npmOn && !npmRights) call({ action: 'rights', id: system.id, npm: true }).then((r) => setNpmRights(r.npm)).catch(() => {}) }, [npmOn, system.id, npmRights])
  const chosen = offer ? offer.npm.packages.filter((p) => picks[p.name]?.on && !p.blocked).map((p) => ({ name: p.name, version: picks[p.name].version })) : []
  const willSb = sbOn && !!offer?.storybook, willNpm = npmOn && !!offer?.npm.packages.length
  const npmNo = willNpm && (npmRights?.ok === false || !chosen.length)
  const [branch, setBranch] = useState('')
  const branchEdited = useRef(false)
  useEffect(() => { if (!ref.current.open) ref.current.showModal(); call({ action: 'status', id: system.id }).then((i) => { setInfo(i); setMessage((m) => m || describeChanges(i.files, i.diff)); if (!i.remote) setNewBranch(false) }).catch((e) => setError(e.message)) }, [system.id])
  useEffect(() => { setRights(null); if (info?.remote) call({ action: 'rights', id: system.id }).then((r) => setRights(r.github)).catch(() => {}) }, [info?.remote, system.id])
  // Opening this window brings the documentation up to date; follow it until it is done, and keep the push until then.
  const docsRunning = info?.docs?.state === 'running'
  const polls = useRef(0)
  useEffect(() => {
    if (!info || (!docsRunning && polls.current >= 1)) return
    const t = setTimeout(() => { polls.current += 1; call({ action: 'status', id: system.id }).then((i) => setInfo((old) => (old ? { ...i } : i))).catch(() => {}) }, docsRunning ? 2500 : 1500)
    return () => clearTimeout(t)
  }, [info, docsRunning, system.id])
  useEffect(() => { if (tab === 'publish') call({ action: 'registry-branches', id: system.id }).then((r) => setRegBranches(r.branches)).catch(() => {}) }, [tab, system.id])
  // Publish the registry from the last pushed commit of a branch. It does not need a push, and never reads unpushed work.
  async function publishRegistryNow() {
    setRegRun({ busy: true }); setRegCheck(null)
    try {
      try { localStorage.setItem(memory, JSON.stringify({ storybook: sbOn, npm: npmOn, registry: regOn, registryProject: regProject, registryHost: regHost })) } catch {}
      const r = await call({ action: 'registry-publish', id: system.id, branch: regBranch, project: regProject, host: regHost })
      onPublished?.({ name: system.name, items: r.items, branch: r.branch, address: r.address.replace(/\/r\/?$/, '/') })
      setRegRun({ ok: true, skipped: r.skipped ?? [], unresolved: r.unresolved ?? [], text: `Published ${r.commit} from ${r.branch}: “${r.message}”. ${r.items} items at ${r.address}.${r.newer ? ' Your working copy has newer changes that are not in this version.' : ''}` })
    } catch (e) { setRegRun({ ok: false, text: e.message }); const need = needsOf(e.message); if (need) askSignIn(need, publishRegistryNow) }
  }
  // Which version is live: the server reads the registry's index (the browser may not read other sites).
  async function checkRegistry() {
    setRegCheck({ busy: true })
    try {
      const j = await call({ action: 'registry-check', address: regUrl })
      setRegCheck({ ok: true, text: `Live: ${j.items} items${j.version ? `, version ${j.version}` : ''}${j.builtAt ? `, built ${new Date(j.builtAt).toLocaleString()}` : ''}.` })
    } catch (e) { setRegCheck({ ok: false, text: e.message }) }
  }
  async function go() {
    setBusy(true); setError('')
    try {
      try { localStorage.setItem(memory, JSON.stringify({ storybook: sbOn, npm: npmOn, registry: regOn, registryProject: regProject, registryHost: regHost })) } catch {}
      const done = await call({ action: 'commit', id: system.id, message, newBranch, branchName: branch, freshHistory: fresh, notes, remote, storybook: willSb, npm: willNpm ? chosen : [], otp })
      onDone(done)
    } catch (e) { setError(e.message); const need = needsOf(e.message); if (need) askSignIn(need, go) } finally { setBusy(false) }
  }
  // The branch name follows the message until it is edited by hand.
  useEffect(() => { if (!branchEdited.current) setBranch(branchName(message)) }, [message])
  const nothing = info && !fresh && !info.files.length && !info.unpushed && !(notes && info.hasNotes)
  return (
    <dialog ref={ref} className="modal push-modal" aria-labelledby="commit-title" onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose() }}>
      <div className="modal-head"><h2 id="commit-title">Push/Publish</h2><span className="saved-in" title={system.repo.dir}>Saved in {system.repo.dir}</span><button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button></div>
      <div className="modal-main" aria-live="polite">
        {noRights && !(tab === 'push' && needGh) && !(tab === 'publish' && needHost) && <><p className="notice" role="alert">{rights.reason}</p>{tab === 'push' && <ConnectionsPanel only={['github']} onStatus={(m) => setGh(m.github)} />}</>}
        <div className="tabs" role="tablist" aria-label="Push or publish">
          {[['push', 'Push'], ['publish', 'Publish']].map(([k, label]) => <button key={k} type="button" role="tab" id={`push-tab-${k}`} aria-selected={tab === k} aria-controls="push-tab-panel" className="tab" onClick={() => setTab(k)}>{label}</button>)}
        </div>
        {info && !(tab === 'push' && needGh) && !(tab === 'publish' && needHost) && <div className="import-field"><span>Pushes to</span><button type="button" className="repo-field" onClick={() => setRepoOpen(true)} aria-label={info.remote ? 'Change repository' : 'Connect to GitHub'}><span>{info.remote ? info.remote.replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '') : 'Connect to GitHub'}</span><Pencil size={14} aria-hidden="true" /></button></div>}
        {!info && !error && !(tab === 'push' && needGh) && !(tab === 'publish' && needHost) && <p className="hint">Checking the files…</p>}
        {tab === 'push' && needGh && <><p>Sign in to GitHub to push.</p><ConnectionsPanel only={['github']} onStatus={(m) => setGh(m.github)} /></>}
        {info && tab === 'push' && !needGh && <>
          {docsRunning && <p className="working" role="status"><LoaderCircle size={15} className="spin" /> Updating the documentation… {info.docs.done} of {info.docs.total} pages</p>}
          {info.docs?.state === 'done' && info.docs.written.length > 0 && <p className="hint">Documentation updated: {info.docs.written.join(', ')}.</p>}
          <p><strong>{info.files.length}</strong> changed {info.files.length === 1 ? 'file' : 'files'}{info.unpushed ? `, ${info.unpushed} commit${info.unpushed > 1 ? 's' : ''} not pushed` : ''}. Now on <code>{info.branch}</code>.</p>
          {info.files.length > 0 && <details><summary>Changes</summary><ul>{info.files.map((f) => <li key={f.path}><code>{f.state} {f.path}</code></li>)}</ul><pre className="diff">{info.diff}</pre></details>}
          <label className="check-row"><input type="checkbox" checked={fresh} onChange={(e) => { setFresh(e.target.checked); if (e.target.checked) { setNewBranch(false); setMessage((m) => m || 'Initial commit') } }} /> Start a new history: push one commit, without the earlier ones</label>
          {fresh && <p className="hint">GitHub gets one commit with the current files, by you. The earlier commits stay in this folder on the old branch. Use an empty repository: one that already has history refuses it.</p>}
          {nothing ? <p className="hint">Nothing to commit.</p> : <>
            <label className="import-field">Message<input value={message} maxLength={200} onChange={(e) => setMessage(e.target.value)} autoFocus /></label>
            {!info.remote && <label className="import-field">GitHub repository<input value={remote} placeholder="https://github.com/owner/name" onChange={(e) => setRemote(e.target.value)} /><span className="hint">This system has no repository yet. Create an empty one on GitHub and paste its link.</span></label>}
            <label className="check-row"><input type="checkbox" checked={newBranch} onChange={(e) => setNewBranch(e.target.checked)} /> Push to a new branch (recommended)</label>
            {newBranch && <label className="import-field">Branch name<input value={branch} maxLength={100} placeholder="Named from the message" onChange={(e) => { branchEdited.current = true; setBranch(e.target.value) }} /></label>}
            {offer && offer.storybook && <fieldset className="destinations">
              <legend>Also publish</legend>
              <label className="check-row"><input type="checkbox" checked disabled /> GitHub</label>
              {offer.storybook && <label className="check-row"><input type="checkbox" checked={sbOn} onChange={(e) => setSbOn(e.target.checked)} /> Storybook to GitHub Pages{offer.storybook.url ? <span className="hint"> {offer.storybook.url}</span> : null}</label>}
              {sbOn && <p className="hint">Built from the pushed commit and put on the repository’s gh-pages branch. Turn on GitHub Pages for that branch in the repository’s settings once. Needs the preview set up first.</p>}
            </fieldset>}
            {info.hasNotes && <label className="check-row"><input type="checkbox" checked={notes} onChange={(e) => setNotes(e.target.checked)} /> Include the app’s notes (groups, section names)</label>}
          </>}
        </>}
        {tab === 'publish' && needHost && <><p>Sign in to a host to publish. Choose Vercel or Netlify.</p><ConnectionsPanel only={['vercel', 'netlify']} onStatus={(m) => setHost({ vercel: m.vercel, netlify: m.netlify })} /></>}
        {tab === 'publish' && host && !needHost && <div id="push-tab-panel" role="tabpanel" aria-labelledby="push-tab-publish" className="publish-tab">
          <p className="hint">Publish uses the last version you pushed to GitHub. You do not need to push first, and changes you have not pushed are never included.</p>
          <fieldset className="destinations">
            <legend>Registry (components and tokens, shadcn style)</legend>
            <div className="npm-picks" style={{ marginLeft: 0 }}>
              <label className="import-field">Host<Select value={regHost} onChange={(e) => setRegHost(e.target.value)}><option value="vercel">Vercel</option><option value="netlify">Netlify</option></Select><span className="hint">Where the registry is put on the web. Sign in to it in Settings, or when you publish.</span></label>
              {regHost === 'vercel' && <div className="vercel-connect">
                {!vc ? <span className="hint">Checking Vercel…</span>
                  : !vc.installed ? <><button type="button" className="button" disabled={!!vcBusy} onClick={installVc}>{vcBusy === 'install' ? 'Installing…' : 'Install Vercel command'}</button><span className="hint"> Runs <code>npm install -g vercel</code> on this Mac.</span></>
                  : vc.user ? <span className="hint">Connected to Vercel as <strong>{vc.user}</strong></span>
                  : vcLogin ? <><span className="hint">Approve in the Vercel tab{vcLogin.code ? ' and enter this code' : ''}. This page continues by itself.{vcLogin.code && <CodeBoxes code={vcLogin.code} />}</span> <button type="button" className="button" onClick={cancelVc}>Cancel</button> <a className="text-link" href={vcLogin.url} target="_blank" rel="noopener noreferrer">Open again</a></>
                  : <button type="button" className="button" disabled={!!vcBusy} onClick={connectVc}>{vcBusy === 'login' ? 'Opening Vercel…' : 'Connect to Vercel'}</button>}
                {vcError && <p className="notice" role="alert">{vcError}</p>}
              </div>}
              <label className="import-field">{regHost === 'netlify' ? 'Netlify site name' : 'Vercel project name'}<input value={regProject} placeholder="my-system-registry" onChange={(e) => { setRegProject(projectName(e.target.value)); setRegCheck(null); setRegRun(null) }} /><span className="hint">{regUrl ? `The registry address will be ${regUrl}${nameState?.free === true ? ' · available' : nameState?.free === false ? ` · ${nameState.reason}` : ''}` : 'Letters, digits and dashes. The project is created if it does not exist.'}</span></label>
              <label className="import-field">Publish from branch<Select value={regBranch} onChange={(e) => setRegBranch(e.target.value)}>{regBranches.map((b) => <option key={b} value={b}>{b}</option>)}</Select><span className="hint">The last pushed commit of this branch. Main unless you change it.</span></label>
              <div className="row-actions"><button type="button" className="button primary" disabled={regRun?.busy || !regProject} onClick={publishRegistryNow}>{regRun?.busy ? 'Publishing…' : 'Publish registry'}</button> <button type="button" className="button" disabled={regCheck?.busy || !regProject} onClick={checkRegistry}>{regCheck?.busy ? 'Checking…' : 'Check what is live'}</button></div>
              {regUrl && <div className="hint">How anyone installs from it, in their own project. Whole system, one item, or only the tokens:<br /><code className="path">npx alchemy-ds add {regUrl}</code><br /><code className="path">npx alchemy-ds add {regUrl} &lt;item name&gt;</code><br /><code className="path">npx alchemy-ds add {regUrl} tokens</code><br />Also <code>pnpm dlx</code>, <code>yarn dlx</code> or <code>bunx</code> in place of <code>npx</code>. Item names: <code>npx alchemy-ds list {regUrl}</code>. Each item also installs the items and npm packages it needs.</div>}
              {regRun?.busy && <p className="working" role="status"><LoaderCircle size={15} className="spin" /> Building and deploying. This takes about a minute.</p>}
              {regRun?.text && <p className={regRun.ok ? 'hint' : 'notice'} role={regRun.ok ? 'status' : 'alert'}>{regRun.text}</p>}
              {regRun?.ok && (regRun.skipped?.length > 0 || regRun.unresolved?.length > 0) && <div className="notice" role="status">
                {regRun.skipped.length > 0 && <p>Left out: {regRun.skipped.map((x) => `${x.name} (${x.reason})`).join('; ')}.</p>}
                {regRun.unresolved.length > 0 && <p>{regRun.unresolved.length} imports could not be followed, so those components may need packages installed by name: {[...new Set(regRun.unresolved.map((u) => `${u.spec} in ${u.component}`))].slice(0, 5).join(', ')}.</p>}
              </div>}
              {regCheck?.text && <p className={regCheck.ok ? 'hint' : 'notice'} role={regCheck.ok ? 'status' : 'alert'}>{regCheck.text}</p>}
            </div>
          </fieldset>
          <details className="guide"><summary>How to set up a registry on Vercel</summary>
            <ol>
              <li>Go to vercel.com and sign up. The free plan is enough. “Continue with GitHub” is simplest.</li>
              <li>Install Node.js if you have not (nodejs.org), then in Terminal run <code>npm install -g vercel</code>.</li>
              <li>In Terminal run <code>vercel login</code> and finish the sign-in in the browser. The app never sees your password: it uses this sign-in.</li>
              <li>Choose a project name above, for example <code>my-system-registry</code>. Publish creates the project the first time. Names are global on Vercel: if it is taken, pick another.</li>
              <li>Push the system to GitHub (the Push tab). Publish builds from what is on GitHub, not from unsaved work.</li>
              <li>Choose Publish registry. When it finishes, the address is <code>https://&lt;project name&gt;.vercel.app/r</code>. Choose Check what is live to see the version and time.</li>
              <li>To use the registry, a project fetches <code>&lt;address&gt;/registry.json</code>, and each item is at <code>&lt;address&gt;/&lt;item name&gt;.json</code>.</li>
              <li>You do not connect the project to GitHub, and you should not: a connected project would publish on every push.</li>
            </ol>
          </details>
          <fieldset className="destinations">
            <legend>npm (packages)</legend>
            {offer && offer.npm.packages.length > 0 ? <>
              <label className="check-row"><input type="checkbox" checked={npmOn} onChange={(e) => setNpmOn(e.target.checked)} /> Publish to npm with the next push: {offer.npm.packages.length} packages <span className="hint">Each is built first with its own build script.</span></label>
              {npmOn && <div className="npm-picks">
                {npmRights?.reason && <p className={npmRights.ok === false ? 'notice' : 'hint'} role={npmRights.ok === false ? 'alert' : undefined}>{npmRights.reason}</p>}
                <details open={chosen.length < 12}><summary>{chosen.length} of {offer.npm.packages.length} packages</summary>
                  <ul>{[...offer.npm.packages].sort((a, b) => Number(b.changed) - Number(a.changed)).map((p) => <li key={p.name}>
                    <label className="check-row"><input type="checkbox" disabled={!!p.blocked} checked={!!picks[p.name]?.on && !p.blocked} onChange={(e) => setPicks((x) => ({ ...x, [p.name]: { ...x[p.name], on: e.target.checked } }))} /> <code>{p.name}</code> {p.version} →</label>
                    <input className="version" aria-label={`Version of ${p.name}`} value={picks[p.name]?.version ?? ''} disabled={!!p.blocked} onChange={(e) => setPicks((x) => ({ ...x, [p.name]: { ...x[p.name], version: e.target.value } }))} />
                    {p.blocked && <span className="hint"> {p.blocked}</span>}</li>)}</ul></details>
                <label className="import-field">One-time code<input value={otp} inputMode="numeric" maxLength={8} placeholder="Only if your npm account asks" onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} /></label>
                {chosen.length > 0 && <p className="hint">Publishes {chosen.length} {chosen.length === 1 ? 'package' : 'packages'} to npm{npmRights?.user ? ` as ${npmRights.user}` : ''}, after the push: {chosen.slice(0, 4).map((p) => `${p.name}@${p.version}`).join(', ')}{chosen.length > 4 ? `, and ${chosen.length - 4} more` : ''}. Runs each package’s own publish scripts. Versions on npm can’t be reused or taken back.</p>}
              </div>}
            </> : <p className="hint">{offer ? 'This system has no npm packages to publish.' : 'Checking for packages…'}</p>}
          </fieldset>
          <details className="guide"><summary>How to set up npm publishing</summary>
            <ol>
              <li>Go to npmjs.com and create an account. Confirm the email address they send.</li>
              <li>Turn on two-factor authentication under Account, then Two-Factor Authentication. npm requires it to publish. Use an authenticator app.</li>
              <li>If your package names start with a scope, such as <code>@your-name/system</code>, the scope must be your username or an organisation you belong to. To make an organisation, choose Add Organization on npmjs.com. Public packages are free.</li>
              <li>In Terminal on this Mac, run <code>npm login</code> and follow the browser steps. The app never sees your password. It uses this sign-in.</li>
              <li>Back here, turn on npm and pick the packages and versions. A version on npm can never be reused or removed, so check the number.</li>
              <li>If your account asks for a one-time code when publishing, type the 6 digits from your authenticator app into the One-time code field before you choose Commit, push and publish.</li>
            </ol>
          </details>
        </div>}
        {error && <p className="notice" role="alert">{error}</p>}
        {error && needsOf(error)?.services.includes('github') && <ConnectionsPanel only={['github']} onStatus={(m) => setGh(m.github)} />}
      </div>
      <div className="modal-foot"><button type="button" className="button" onClick={onClose}>Cancel</button>{tab === 'push' && !needGh && <button type="button" className="button primary" disabled={busy || docsRunning || !info || nothing || noRights || npmNo || !offer || !message.trim() || (!info.remote && !remote.trim())} onClick={go}>{busy ? 'Pushing…' : willSb || willNpm ? 'Commit, push and publish' : 'Push'}</button>}</div>
    {repoOpen && <RepoModal systemId={system.id} systemName={system.name} current={info?.remote} onClose={() => setRepoOpen(false)} onSaved={(i) => { setInfo(i); setRepoOpen(false); if (i.remote) setNewBranch(true) }} />}
    </dialog>
  )
}
