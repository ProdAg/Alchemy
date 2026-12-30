// The other AI tools that can stand in for Claude Code (Change 32, C1): Codex CLI. Each is built from the tool's own
// documentation and is NOT verified: none was installed or signed in when it was written. Each states what it can and cannot limit.
// They get the same instructions and the same job: read the files in the working folder and reply; the app does everything else.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

export const OTHER_TOOLS = {
  codex: { label: 'Codex CLI', bin: 'codex', verified: false, limits: 'Runs in Codex’s read-only mode. Codex reads through shell commands, so it can read files outside the data folder that this Mac allows. A reply that edits files, calls another tool or searches the web is stopped. No conversation memory between messages.' },
}

const join = (system, text) => `${system}\n\n---\n\n${text}`

/** The command line and the prompt's route for one tool. */
export function commandFor(tool, { cwd, system, text }) {
  const full = join(system, text)
  if (tool === 'codex') return { args: ['exec', '--json', '-s', 'read-only', '--skip-git-repo-check', '-C', cwd, '-'], stdin: full }
  throw new Error('Unknown AI tool.')
}

/** One line of `codex exec --json` to the events the screen needs. */
export function codexEvents(m) {
  if (m.type === 'thread.started') return [{ type: 'session', id: '' }]
  if (m.type === 'item.completed' && m.item?.type === 'agent_message') return [{ type: 'block' }, { type: 'text', text: String(m.item.text ?? '') }]
  if ((m.type === 'item.started' || m.type === 'item.completed') && ['file_change', 'mcp_tool_call', 'web_search'].includes(m.item?.type)) return [{ type: 'unsafe', message: `Chat was stopped: Codex tried to use ${m.item.type.replace(/_/g, ' ')}.` }]
  if (m.type === 'item.started' && m.item?.type === 'command_execution') return [{ type: 'tool', name: 'Shell', detail: String(m.item.command ?? '').slice(0, 120) }]
  if (m.type === 'turn.completed') return [{ type: 'done' }]
  if (m.type === 'turn.failed' || m.type === 'error') return [{ type: 'error', message: String(m.error?.message ?? m.message ?? 'Codex reported an error') }]
  return []
}

export function runOther(tool, { cwd, system, text, onEvent, timeoutMs = 300000, spawnFn = spawn, env }) {
  const info = OTHER_TOOLS[tool], { args, stdin } = commandFor(tool, { cwd, system, text })
  const child = spawnFn(info.bin, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] })
  let ended = false, err = ''
  const end = (event) => { if (ended) return; ended = true; clearTimeout(timer); if (event) onEvent(event); onEvent(null) }
  const stop = (message) => { try { child.kill('SIGKILL') } catch {} end(message ? { type: 'error', message } : null) }
  const timer = setTimeout(() => stop(`${info.label} took too long and was stopped.`), timeoutMs)
  child.on('error', (e) => end({ type: 'error', message: e.code === 'ENOENT' ? `${info.label} was not found. Install it and sign in, then try again.` : e.message }))
  child.stderr.on('data', (d) => { err = (err + d).slice(-600) })
  child.stdin.on('error', () => {})
  child.stdin.end(stdin ?? '')
  if (tool === 'codex') {
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (ended) return
      let m; try { m = JSON.parse(line) } catch { return }
      for (const e of codexEvents(m)) {
        if (e.type === 'unsafe') return stop(e.message)
        if (e.type === 'done' || e.type === 'error') end(e); else onEvent(e)
      }
    })
    child.on('close', (code) => end({ type: 'error', message: err.trim() || `${info.label} stopped without a reply (code ${code}). Check it is signed in in Settings.` }))
  } else {
    // Plain text: whatever the tool prints is the reply.
    let any = false
    onEvent({ type: 'session', id: '' })
    child.stdout.on('data', (d) => { if (ended) return; if (!any) { any = true; onEvent({ type: 'block' }) } onEvent({ type: 'text', text: String(d) }) })
    child.on('close', (code) => end(code === 0 && any ? { type: 'done' } : { type: 'error', message: err.trim() || `${info.label} stopped without a reply (code ${code}). Check it is signed in in Settings.` }))
  }
  return () => stop(null)
}
