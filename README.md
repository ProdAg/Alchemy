# Alchemy Design System Manager

Adopt, maintain, document and publish a design system, worked through AI chat. Alchemy Design System Manager runs on your Mac, edits the real code of your design system and pushes it back to your own GitHub repository.

![Tokens view with the chat beside it](screenshots/tokens.png)

## What you can do

- **Import or build a system.** Import a design system from a public GitHub repository or a website, or start one from scratch. Alchemy works on a copy of the code on your Mac, so what you see is the real thing.
- **Edit tokens visually.** Colours, spacing, type and motion are edited in place. Every change is written into the code, and each token shows what it links to and what links to it. Undo and redo reach back through everything you changed.
- **See themes side by side.** One table shows each token across the default and every other theme.
- **Chat with the AI.** Ask about your system, or ask for a change. Chat uses your own Claude Code or Codex sign-in and proposes changes as cards. Nothing is saved until you apply them.
- **Build with the AI.** Describe a new component in plain words: what it is for and how its states relate. The AI drafts its layers and states, and you refine them on the Build screen. On Save it writes the real component files in your repository's own conventions, then Alchemy checks them (type check, tests, and a visual comparison with your design) and sends any failure back to the AI to fix before anything is written. You can also ask in chat to change the design you have open.
- **Build by hand.** The Build screen has a layers list, properties for every style, states (hover, focus, pressed, your own), and props. Edits to layers the code already draws go straight into the files, with no AI step.
- **Find gaps and problems.** Alchemy lists what the system lacks (no hover colour, no icon library) and what is wrong in it (values written straight into components, tokens that don't exist).
- **Preview and inspect.** Run components from your repository, hover any part to see its styles and the tokens behind them, and edit them in place.
- **Push to GitHub.** Commit and push your changes to a branch on your repository for review, or create the repository from the app. Alchemy never forces a push, and your own GitHub sign-in is used.
- **Publish for consumers.** Publish the system so other people and their AI agents can use it: your Storybook as a documentation site on GitHub Pages, your packages to npm (changed packages get a proposed version bump you can edit), and a component registry hosted on Vercel or Netlify. One window runs them all and retries whatever failed.

![Themes shown side by side](screenshots/themes.png)

![Gaps found in the system](screenshots/gaps.png)

![Start by building a system or importing one](screenshots/start.png)

![Importing a system from links](screenshots/import.png)

The screenshots use a made-up system, Acme.

## Install (Mac)

1. Download the latest `Alchemy-Design-System-Manager-<version>-arm64.dmg` (Apple Silicon) or `Alchemy-Design-System-Manager-<version>-x64.dmg` (Intel) from [Releases](../../releases/latest).
2. Open it and drag **Alchemy Design System Manager** to **Applications**.
3. Open Alchemy Design System Manager from Applications. The first time, Alchemy Design System Manager asks you to connect an AI.

Alchemy Design System Manager updates itself when a new version is released.

## What you need

- **An AI subscription**: [Claude Code](https://claude.com/claude-code) or [Codex CLI](https://github.com/openai/codex), signed in. Alchemy Design System Manager uses your own account; it stores no keys.
- **Git**: on a new Mac, open Terminal once and run `xcode-select --install`, or install it from [git-scm.com](https://git-scm.com/download/mac).
- **Node.js** (LTS, from [nodejs.org](https://nodejs.org)): only to install and preview a repository's components.
- A GitHub account to push to (optional: sign in from Settings).

Alchemy Design System Manager tells you at start-up if Git or Node is missing.

## Where your work is kept

Everything Alchemy Design System Manager saves is in `~/Library/Application Support/Alchemy Design System Manager`. Your design systems' code lives in the folders you choose when you import or build one. Deleting the app does not delete either.

The app listens on this Mac only. It sends nothing anywhere except to the AI and GitHub accounts you connect.

## Run from source

```
npm install
npm run dev        # the app in your browser, with live reload
npm run desktop    # the app in its own window
npm run desktop:build   # a .dmg in dist/ (unsigned unless signing is set up)
```

See [RELEASING.md](RELEASING.md) to publish a version.

## License

Proprietary, source-available: free to download and use, not to copy, modify or redistribute. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Status

Mac only for now. Windows is planned.
