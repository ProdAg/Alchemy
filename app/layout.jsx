import './globals.css'
import './art.css'
export const metadata = { title: 'alchemy-2', robots: 'noindex' }
export default function Layout({ children }) {
  return <html lang="en"><body>{children}</body></html>
}
