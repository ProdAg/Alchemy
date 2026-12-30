// The only way the capture browser reaches the web. It allows public web addresses and nothing else:
// not this Mac, not the home network. It checks each address and connects to the exact one it checked,
// so a name that changes its answer afterwards (DNS rebinding) gains nothing.
import http from 'node:http'
import net from 'node:net'
import { lookup as dnsLookup } from 'node:dns/promises'

const blocked = new net.BlockList()
for (const [ip, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) blocked.addSubnet(ip, bits)
// For IPv6 only ordinary global addresses pass, minus the ranges that can hide another address.
const global6 = new net.BlockList(); global6.addSubnet('2000::', 3, 'ipv6')
const odd6 = new net.BlockList()
for (const [ip, bits] of [['2001::', 32], ['2001:db8::', 32], ['2002::', 16]]) odd6.addSubnet(ip, bits, 'ipv6')

export function isPublicIp(ip) {
  const family = net.isIP(ip)
  if (family === 4) return !blocked.check(ip)
  if (family === 6) return global6.check(ip, 'ipv6') && !odd6.check(ip, 'ipv6')
  return false
}

export class Refused extends Error {}

/** The address to connect to, or a refusal. `allow` is only for tests, which serve pages from this Mac. */
export async function checkHost(host, port, { allow = [], lookup = dnsLookup } = {}) {
  const name = String(host).replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase()
  if (allow.includes(`${name}:${port}`)) return name
  if (![80, 443].includes(Number(port))) throw new Refused('only ordinary web ports are allowed (remove the port number)')
  if (net.isIP(name)) { if (isPublicIp(name)) return name; throw new Refused('that address is on this Mac or a private network (use a public one)') }
  if (!name.includes('.') || /\.(local|localhost|internal|home|lan|home\.arpa)$/.test(name) || name === 'localhost') throw new Refused('that name is on this Mac or a private network')
  let found
  try { found = await lookup(name, { all: true }) } catch { throw new Refused('that address could not be found (check the spelling)') }
  if (!found.length || found.some((a) => !isPublicIp(a.address))) throw new Refused('that name leads to this Mac or a private network (use a public address)')
  return found[0].address
}

/** A link the user typed: http or https, no sign-in details, a public address. Returns the cleaned URL. */
export async function checkLink(text, options) {
  let url
  try { url = new URL(String(text).trim()) } catch { throw new Refused('that is not a full web address (start it with https://)') }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Refused('only http and https links work (start it with https://)')
  if (url.username || url.password) throw new Refused('links with a user name or password are not allowed (remove them)')
  await checkHost(url.hostname, url.port || (url.protocol === 'https:' ? 443 : 80), options)
  url.hash = ''
  return url.href
}

/** A small proxy on this Mac that the capture browser is forced through. */
export async function startGate(options = {}) {
  const refused = []
  const open = new Set()
  let requests = 0
  const server = http.createServer(async (req, res) => {
    try {
      requests++
      const url = new URL(req.url)
      if (url.protocol !== 'http:' || !['GET', 'HEAD'].includes(req.method)) throw new Refused('only reading is allowed')
      const port = url.port || 80
      const address = await checkHost(url.hostname, port, options)
      const headers = { ...req.headers, host: url.host }
      delete headers['proxy-connection']
      const out = http.request({ host: address, port, path: url.pathname + url.search, method: req.method, headers }, (from) => { res.writeHead(from.statusCode, from.headers); from.pipe(res) })
      out.setTimeout(30000, () => out.destroy())
      out.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end() })
      out.end()
    } catch (e) {
      refused.push(`${req.url}: ${e.message}`)
      res.writeHead(403).end('refused')
    }
  })
  // https: the browser asks for a tunnel to a name and port.
  server.on('connect', async (req, socket, head) => {
    socket.on('error', () => {})
    try {
      requests++
      const at = new URL(`http://${req.url}`)
      const port = Number(req.url.slice(req.url.lastIndexOf(':') + 1))
      const address = await checkHost(at.hostname, port, options)
      const out = net.connect(port, address, () => { socket.write('HTTP/1.1 200 Connection Established\r\n\r\n'); out.write(head); out.pipe(socket); socket.pipe(out) })
      open.add(out)
      out.on('close', () => { open.delete(out); socket.destroy() })
      out.on('error', () => socket.destroy())
      socket.on('close', () => out.destroy())
    } catch (e) {
      refused.push(`${req.url}: ${e.message}`)
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    }
  })
  server.on('connection', (s) => { open.add(s); s.on('close', () => open.delete(s)) })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return { port: server.address().port, refused, get requests() { return requests }, close: () => { for (const s of open) s.destroy(); server.close() } }
}
