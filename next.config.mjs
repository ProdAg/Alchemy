import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

// Nothing may load from outside this app: imported content and AI replies must not be able to send data anywhere.
const dev = process.env.NODE_ENV !== 'production'
const csp = [
  "default-src 'self'", `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`, "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:", "connect-src 'self'", "font-src 'self'", "frame-src 'self' http://127.0.0.1:*", "frame-ancestors 'none'", "form-action 'self'", "base-uri 'none'", "object-src 'none'",
].join('; ')

export default {
  // A test run on another port builds elsewhere, so it can't disturb the files the user's running app is serving.
  distDir: process.env.ALCHEMY_DIST ? process.env.ALCHEMY_DIST : process.env.ALCHEMY_PORT ? `.next-test-${process.env.ALCHEMY_PORT}` : process.env.ALCHEMY_DEV ? '.next-dev' : '.next',
  // The development server also refuses pages opened under another name, so the phone's Tailscale name is allowed.
  allowedDevOrigins: process.env.ALCHEMY_TAIL_HOST ? [process.env.ALCHEMY_TAIL_HOST.split(':')[0]] : [],
  poweredByHeader: false,
  devIndicators: false,
  turbopack: { root: dirname(fileURLToPath(import.meta.url)) },
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'Content-Security-Policy', value: csp },
      { key: 'Referrer-Policy', value: 'no-referrer' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
    ] }]
  },
}
