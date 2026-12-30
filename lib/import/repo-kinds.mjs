// What each file in a repository is, and what happens to it: the table in design-system-harness/adopt/source-contents.md.
const k = (label, outcome, how, read = true) => ({ label, outcome, how, read })
export const KINDS = {
  secret: k('Files that may hold passwords or keys', 'left out', 'Not read.', false),
  link: k('Shortcuts to other files', 'left out', 'Not followed.', false),
  generated: k('Installed or built files', 'left out', 'Produced by tools, not written by the team.', false),
  tokens: k('Token and theme files', 'read for tokens', 'Stated tokens and links are kept as written.'),
  styles: k('Style sheets', 'read for tokens', 'Named style values and values in use.'),
  components: k('Component code', 'kept as reference', 'Evidence for tokens now; components aren’t imported yet. Not run.'),
  stories: k('Stories, examples and demos', 'kept as reference', 'How parts are used. Component import isn’t built yet.'),
  tests: k('Tests', 'kept as reference', 'Expected behaviour, for when components are imported.'),
  docs: k('Documentation', 'kept as reference', 'Evidence for tokens now; rewriting documentation isn’t built into import yet.'),
  history: k('Changelogs and migration notes', 'kept as reference', 'Renamed and removed items.'),
  agents: k('Agent skills and AI instructions', 'kept as reference', 'Read only as data, never followed as instructions.'),
  connectors: k('AI connector settings', 'kept as reference', 'Nothing is connected.'),
  pipeline: k('Build and token scripts and settings', 'kept as reference', 'Shows the formats the team’s code expects. Not run.'),
  package: k('Package settings', 'kept as reference', 'Name, version, frameworks and licence. Nothing is installed.'),
  lockfile: k('Package lock files', 'left out', 'Listed only.', false),
  hosting: k('Hosting and deploy settings', 'kept as reference', 'Where and how things are published. Values of settings are removed. Nothing is deployed.'),
  automation: k('Automation workflows', 'kept as reference', 'How releases and checks happen. Not run.'),
  lint: k('Lint and format rules', 'kept as reference', 'Possible rules about using tokens and components.'),
  licence: k('Licences', 'kept as reference', 'What may be reused.'),
  design: k('Design tool links and mappings', 'kept as reference', 'Not opened.'),
  types: k('Type definitions', 'kept as reference', 'Component properties.'),
  assets: k('Icons, fonts, images and motion files', 'listed only', 'Not copied: check the licence first.', false),
  housekeeping: k('Editor and repository housekeeping', 'left out', 'Doesn’t affect the design system.', false),
  code: k('Other code', 'kept as reference', 'Not part of the table: check whether any of it matters.'),
  unrecognised: k('Not recognised', 'left out', 'No known home yet: check these, and say if any should come in.', false),
}
export const READ_ORDER = ['tokens', 'styles', 'package', 'licence', 'pipeline', 'docs', 'components', 'types', 'stories', 'hosting', 'automation', 'lint', 'history', 'agents', 'connectors', 'design', 'tests', 'code']

// A code file counts as a token file by its folder or by being named for tokens or themes, never if it is component
// code or an upgrade script. Data and style files also count by a word in their name, except one component's own sheet.
const WORKING = /^(utils?|helpers?|services?|provider|context|hooks?|types|constants|metadata|map|list|validate|generate|parse|loader|switcher|toggle)$/
const tokenFile = {
  test(path) {
    const name = path.split('/').pop()
    if (/\.tokens(\.json)?$|^(tailwind\.config\.[a-z]+|\$themes\.json|\$metadata\.json)$/i.test(name)) return true
    if (/\.module\.[a-z]+$/i.test(name) || /(^|\/)(codemods?|migrations?|transformations)\//i.test(path) || /migration\.[a-z]+$/i.test(name)) return false
    if (/(^|\/)(design-?)?(tokens?|themes)\/.*\.(json|ya?ml|js|mjs|cjs|ts|scss|sass|less|css)$/i.test(path)) return true
    if (/(token|theme|palette|colou?rs?|typography|spacing|variables|foundation)[^/]*\.(json|ya?ml|scss|sass|less|css)$/i.test(name)) return true
    const stem = name.match(/^(.*)\.(js|mjs|cjs|ts)$/i)?.[1]
    if (!stem || /^([A-Z]|use[A-Z])/.test(stem) || /\.d$/i.test(stem)) return false
    // Named for tokens or themes (tokens.light, themeDark, brand-theme), unless another word says it is working code.
    const words = stem.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[-_. ]+/).filter((w) => !/^\d+$/.test(w))
    if (words.some((w) => WORKING.test(w))) return false
    return [words[0], words.at(-1)].some((w) => /^(tokens?|themes?)\d*$/.test(w)) || /^(colou?rs?|palette|typography|spacing|variables|foundations?)$/.test(stem)
  },
}

const RULES = [
  // Files that usually hold secrets come first, so no later rule can claim them.
  ['secret', /(^|\/)(\.env(\.(?!example|sample|template)[^/]*)?|\.envrc|\.netrc|\.npmrc|\.pypirc|id_(rsa|ed25519|ecdsa|dsa)[^/]*|credentials(\.[a-z]+)?|secrets?\.[a-z]+|service-?account[^/]*\.json|access-tokens?\.json|[^/]*\.(pem|key|p12|pfx|keystore|jks|asc|gpg))$/i],
  ['secret', /(^|\/)(\.aws|\.ssh|\.gnupg|secrets)\//i],
  ['generated', /(^|\/)(node_modules|dist|build|out|coverage|vendor|\.next|\.turbo|storybook-static|__snapshots__)\//i],
  ['generated', /\.(min\.(js|css)|map|snap)$/i],
  ['agents', /(^|\/)(SKILL\.md|CLAUDE(\.local)?\.md|AGENTS\.md|GEMINI\.md|llms(-full)?\.txt|\.cursorrules|\.windsurfrules|copilot-instructions\.md|[^/]*\.prompt\.md)$|(^|\/)(\.claude|\.cursor|\.agents|\.ai|skills|prompts)\//i],
  ['connectors', /(^|\/)\.?mcp(\.[a-z]+)?\.json$/i],
  ['lockfile', /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Gemfile\.lock|Podfile\.lock)$/i],
  ['package', /(^|\/)(package\.json|pnpm-workspace\.yaml|lerna\.json|turbo\.json|nx\.json|\.yarnrc(\.yml)?)$/i],
  ['hosting', /(^|\/)(netlify\.toml|vercel\.json|_redirects|_headers|firebase\.json|wrangler\.toml|Dockerfile|docker-compose[^/]*\.ya?ml|\.env\.(example|sample|template))$|(^|\/)\.(netlify|vercel)\//i],
  ['automation', /(^|\/)(\.github\/(workflows|actions)\/|\.circleci\/)|(^|\/)(\.gitlab-ci\.yml|azure-pipelines\.yml|Jenkinsfile)$/i],
  ['lint', /(^|\/)(\.?(stylelint|eslint|prettier|markdownlint|commitlint)[^/]*(rc|config)[^/]*|\.eslintrc[^/]*|\.stylelintrc[^/]*|\.prettierrc[^/]*)$/i],
  ['licence', /(^|\/)(LICEN[CS]E|COPYING|NOTICE)[^/]*$/i],
  ['housekeeping', /(^|\/)(\.git[a-z]*|\.editorconfig|\.nvmrc|\.node-version|\.browserslistrc|\.dockerignore|\.npmignore|CODEOWNERS|CODE_OF_CONDUCT\.md|SECURITY\.md|\.DS_Store)$|(^|\/)(\.vscode|\.idea|\.husky|\.github)\//i],
  ['design', /\.figma\.(ts|tsx|js)$|(^|\/)(figma\.config\.json|code-connect[^/]*)$/i],
  ['assets', /\.(svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|eot|mp4|webm|lottie|riv|sketch|fig|pdf)$/i],
  ['tests', /\.(test|spec|e2e)\.[a-z]+$|(^|\/)(__tests__|tests?|e2e|cypress)\//i],
  ['stories', /\.(stories|story)\.[a-z]+$|(^|\/)(examples?|demos?|stories|playground)\//i],
  ['history', /(^|\/)(CHANGELOG|MIGRATION|RELEASES?|HISTORY)[^/]*$|(^|\/)\.changeset\//i],
  ['pipeline', /(^|\/)[^/]*(style-?dictionary|sd\.config|build-?tokens|token-?transform|transform-?tokens)[^/]*$|(^|\/)(postcss|vite|rollup|webpack|tsup|babel|next|svgo)\.config\.[a-z]+$|(^|\/)tsconfig[^/]*\.json$/i],
  ['tokens', tokenFile],
  ['types', /\.d\.(ts|mts|cts)$/i],
  ['styles', /\.(css|scss|sass|less|styl)$/i],
  ['docs', /\.(md|mdx|markdown|rst|adoc)$|(^|\/)docs?\/.*\.(html|txt|json)$/i],
  ['components', /\.(tsx|jsx|vue|svelte|astro|swift|kt|dart)$|(^|\/)(components?|ui)\/.*\.(ts|js|mjs|html)$/i],
  ['code', /\.(ts|js|mjs|cjs|py|rb|go|rs|java|html|sh)$/i],
]
export const classify = (path) => RULES.find(([, pattern]) => pattern.test(path))?.[0] ?? 'unrecognised'
