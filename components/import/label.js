export const label = (url) => {
  try {
    const u = new URL(url), host = u.host.replace(/^www\./, '')
    return host === 'github.com' ? u.pathname.split('/').slice(1, 3).join('/') || host : host
  } catch { return url }
}
/** Which of a token's values a dispute is about. */
export const about = (slots) => (slots?.length ? slots.map((s) => (s === 'default' ? 'Default value' : `${s} theme`)).join(', ') : 'Theme not recorded')
