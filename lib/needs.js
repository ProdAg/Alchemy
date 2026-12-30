// Which service an error message is asking the user to sign in to (Change 32, C8). Plain text matching on what each tool says.
const RULES = [
  { services: ['github'], why: 'Uploading workflow files needs one more GitHub permission.', re: /(workflow permission|without [`'"]?workflow[`'"]? scope)/i },
  { services: ['github'], why: 'Pushing needs your GitHub sign-in.', re: /(terminal prompts disabled|could not read Username|Authentication failed|Invalid username or token|Permission denied \(publickey\)|Support for password authentication was removed)/i },
  { services: ['vercel', 'netlify'], why: 'Publishing needs a hosting sign-in.', re: /(Vercel isn’t signed in|Vercel isn't signed in|not signed in to (Vercel|Netlify)|netlify.*not logged in)/i },
  { services: ['npm'], why: 'Publishing packages needs your npm sign-in.', re: /(E401|ENEEDAUTH|need auth|not logged in to npm|npm login)/i },
  { services: ['ai'], why: 'The AI tool needs you to sign in.', re: /(not signed in|Please run \/login|run "claude" in Terminal|Invalid API key|Not logged in|logged out|stopped without a reply)/i },
]
const OFF = /Disconnected from the app: (\w+)/
/** { services, why } or null. `services: ['ai']` means the AI tool in use. */
export function needsOf(message) {
  const text = String(message ?? '')
  const off = OFF.exec(text); if (off) return { services: [off[1]], why: 'This was disconnected from the app.' }
  const hit = RULES.find((r) => r.re.test(text))
  return hit ? { services: hit.services, why: hit.why } : null
}
/** Open the sign-in window where the user is. `retry` runs when they press Continue. */
export function askSignIn(need, retry) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('alchemy-sign-in', { detail: { ...need, retry } }))
}
