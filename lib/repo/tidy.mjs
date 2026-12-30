// An import keeps only what is useful to the system (Change 21, Adam 2026-12-13). Fixed rules by path decide what is the original
// organisation's own tooling; nothing under packages/ is ever removed here. Deletions are ordinary uncommitted changes (shown in
// Changes, restored with git checkout). Needed-but-theirs files are replaced: a plain CI workflow and pull request template written here
// from facts, and CLAUDE.md by the documentation step.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, rmdirSync, readdirSync, writeFileSync, renameSync } from 'node:fs'
import { join, dirname } from 'node:path'

/** [pattern, why]. Anchored at the root, so a folder deeper down (packages/) is never matched. */
export const REMOVE = [
  [/^\.claude\//, 'Claude Code skills and settings written for the original team'],
  [/^\.cursor\//, 'editor rules for the original team'],
  [/^\.cursorrules$/, 'editor rules for the original team'],
  [/^CNAME$/, 'the original’s documentation domain'],
  [/^\.github\/(CODEOWNERS|FUNDING\.yml|dependabot\.ya?ml|labeler\.ya?ml|release\.ya?ml)$/, 'the original’s teams and automation'],
  [/^\.github\/ISSUE_TEMPLATE\//, 'the original’s issue process'],
  [/^\.github\/(workflows|actions)\//, 'the original’s release and CI automation (publishes under its own accounts)'],
  [/^\.github\/PULL_REQUEST_TEMPLATE\.md$/, 'replaced by a plain template'],
  [/^\.circleci\//, 'the original’s CI'], [/^\.gitlab-ci\.ya?ml$/, 'the original’s CI'], [/^\.changeset\//, 'the original’s release notes tooling'],
  [/^(renovate\.json|\.releaserc[\w.]*|release\.config\.[\w.]+)$/, 'the original’s release automation'],
]
/** Folder names that are usually the original's own tooling. Only suggested, never removed. */
const SUGGEST = /(codemod|migrat|mcp|release|publish)/i

// Files git lists that are gone from disk (deleted, not yet committed) are not there to tidy.
const tracked = (dir) => execFileSync('git', ['-C', dir, 'ls-files', '-z'], { maxBuffer: 5e7 }).toString().split('\0').filter((f) => f && existsSync(join(dir, f)))

const MARK = '# Written by Alchemy from the scripts in package.json.'
export const PR_TEMPLATE = `## What changed

## Why

## How it was checked
`

/** A plain CI workflow from scripts that exist. Null when there is nothing it could honestly run. */
export function ciWorkflow(dir) {
  let pkg
  try { pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) } catch { return null }
  const scripts = pkg.scripts ?? {}
  const files = tracked(dir)
  const pm = /^pnpm@/.test(pkg.packageManager ?? '') || files.includes('pnpm-lock.yaml') ? 'pnpm' : /^yarn@/.test(pkg.packageManager ?? '') || files.includes('yarn.lock') ? 'yarn' : 'npm'
  const berry = /^yarn@([2-9]|\d\d)/.test(pkg.packageManager ?? '')
  const install = { npm: files.includes('package-lock.json') ? 'npm ci' : 'npm install', yarn: berry ? 'yarn install --immutable' : 'yarn install --frozen-lockfile', pnpm: 'pnpm install --frozen-lockfile' }[pm]
  const run = (s) => `${pm === 'npm' ? 'npm run' : pm} ${s}`
  const steps = ['build', 'lint', 'test'].filter((s) => scripts[s]).map((s) => ({ name: s, cmd: s === 'test' && pm === 'npm' ? 'npm test' : run(s) }))
  if (!steps.length) return null
  const node = files.includes('.nvmrc') ? 'node-version-file: .nvmrc' : 'node-version: lts/*'
  return `${MARK}
name: CI

on:
  push:
  pull_request:

jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          ${node}${pm === 'pnpm' ? '' : `\n          cache: ${pm}`}
      - run: ${install}
${steps.map((s) => `      - name: ${s.name}\n        run: ${s.cmd}`).join('\n')}
`
}

/** What would change, without changing anything. */
export function planTidy(dir) {
  const files = tracked(dir)
  const removed = []
  // Files this step wrote earlier are the replacements, not the original's.
  const ours = (f) => { try { const t = readFileSync(join(dir, f), 'utf8'); return t.startsWith(MARK) || (f === '.github/PULL_REQUEST_TEMPLATE.md' && t === PR_TEMPLATE) } catch { return false } }
  for (const f of files) { const hit = REMOVE.find(([re]) => re.test(f)); if (hit && !ours(f)) removed.push({ path: f, why: hit[1] }) }
  const referenced = new Set()
  const jsons = files.filter((f) => /(^|\/)package\.json$/.test(f)).slice(0, 200)
  for (const j of jsons) { try { for (const v of Object.values(JSON.parse(readFileSync(join(dir, j), 'utf8')).scripts ?? {})) for (const m of String(v).matchAll(/scripts\/[\w./-]+/g)) referenced.add(m[0]) } catch {} }
  const loose = files.filter((f) => /^scripts\//.test(f) && ![...referenced].some((r) => f === r || f.startsWith(r))).slice(0, 20)
  const suggest = [...new Set(files.filter((f) => /^packages\/[^/]+\/package\.json$/.test(f)).map((f) => f.split('/')[1]).filter((n) => SUGGEST.test(n)))]
  return { removed, loose, suggest }
}

export const cachePath = (root, id) => join(root, 'raw/repos', id, 'tidy.json')
export function readCache(root, id) { try { return JSON.parse(readFileSync(cachePath(root, id), 'utf8')) } catch { return null } }
const save = (root, id, c) => { const p = cachePath(root, id); mkdirSync(dirname(p), { recursive: true }); writeFileSync(`${p}.tmp`, JSON.stringify(c)); renameSync(`${p}.tmp`, p) }

/** Remove the original's tooling and write the replacements. Safe to run again: it finds nothing more to remove. */
export function tidy({ root, id, dir }) {
  const plan = planTidy(dir)
  const replaced = []
  for (const { path } of plan.removed) {
    rmSync(join(dir, path), { force: true })
    // Folders left empty go too (git doesn't keep them, but the folder would stay on disk).
    for (let d = dirname(path); d && d !== '.'; d = dirname(d)) { try { if (readdirSync(join(dir, d)).length) break; rmdirSync(join(dir, d)) } catch { break } }
  }
  const ci = ciWorkflow(dir)
  if (ci && !existsSync(join(dir, '.github/workflows/ci.yml'))) { mkdirSync(join(dir, '.github/workflows'), { recursive: true }); writeFileSync(join(dir, '.github/workflows/ci.yml'), ci); replaced.push({ path: '.github/workflows/ci.yml', why: 'a plain build and test workflow from the scripts that exist; it never publishes' }) }
  if (plan.removed.some((r) => r.path === '.github/PULL_REQUEST_TEMPLATE.md') && !existsSync(join(dir, '.github/PULL_REQUEST_TEMPLATE.md'))) { mkdirSync(join(dir, '.github'), { recursive: true }); writeFileSync(join(dir, '.github/PULL_REQUEST_TEMPLATE.md'), PR_TEMPLATE); replaced.push({ path: '.github/PULL_REQUEST_TEMPLATE.md', why: 'a plain template' }) }
  // New files are marked as additions so Changes lists them and Commit and push includes them.
  for (const r of replaced) { try { execFileSync('git', ['-C', dir, 'add', '-N', '--', r.path], { stdio: 'ignore' }) } catch {} }
  const result = { state: 'done', at: new Date().toISOString(), removed: plan.removed, replaced, loose: plan.loose, suggest: plan.suggest }
  const before = readCache(root, id)
  // A second run finds nothing to remove; keep what the first one did, so the report still tells it.
  save(root, id, plan.removed.length || replaced.length || !before ? result : { ...before, loose: plan.loose, suggest: plan.suggest })
  return result
}
