// Open a file of the working copy in the user's code editor (VS Code when it is installed, else the Mac's default text editor).
import { execFileSync, spawn } from 'node:child_process'
import { lstatSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

/** The path to open: a file git tracks in this working copy, a plain file (not a link). Anything else is refused. */
export function openTarget(dir, file) {
  const f = String(file ?? '')
  if (!f || f.startsWith('/') || f.split('/').includes('..')) throw new Error('That isn’t a file of this system.')
  const tracked = execFileSync('git', ['-C', dir, 'ls-files', '-z', '--', f], { maxBuffer: 5e6 }).toString().split('\0').filter(Boolean)
  if (!tracked.includes(f)) throw new Error('That isn’t a file of this system.')
  const abs = join(realpathSync(dir), f)
  if (!lstatSync(abs).isFile()) throw new Error('That isn’t a file of this system.')
  return abs
}

const has = (cmd) => { try { execFileSync('which', [cmd], { stdio: 'ignore' }); return true } catch { return false } }
export function openInEditor(dir, file, line, { run = (cmd, args) => spawn(cmd, args, { stdio: 'ignore', detached: true }).unref() } = {}) {
  const abs = openTarget(dir, file), n = Number.isInteger(line) && line > 0 && line < 1e6 ? line : 1
  if (has('code')) run('code', ['-g', `${abs}:${n}`])
  else if (process.platform === 'darwin') run('open', ['-t', abs])
  else run('xdg-open', [abs])
}
