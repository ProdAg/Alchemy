// Which AI tool the app uses (Change 32): one small file in raw/, this Mac only. Default Claude Code.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const AI_IDS = ['claude', 'codex']
const file = (root) => join(root, 'raw', 'ai-tool.json')
const rootDir = () => process.env.ALCHEMY_STORE || /*turbopackIgnore: true*/ process.cwd()

export function selectedAi(root = rootDir()) {
  try { const t = JSON.parse(readFileSync(file(root), 'utf8')).tool; return AI_IDS.includes(t) ? t : 'claude' } catch { return 'claude' }
}
export function selectAi(tool, root = rootDir()) {
  if (!AI_IDS.includes(tool)) throw new Error('Unknown AI tool.')
  mkdirSync(join(root, 'raw'), { recursive: true }); writeFileSync(file(root), JSON.stringify({ tool }))
  return tool
}
