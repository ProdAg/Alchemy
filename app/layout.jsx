import './globals.css'
import './art.css'
export const metadata = { title: 'Alchemy', robots: 'noindex' }
export default function Layout({ children }) {
  return <html lang="en"><body>{children}</body></html>
}
