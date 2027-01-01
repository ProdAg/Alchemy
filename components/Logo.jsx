// The Alchemy mark (alchemy-logo-icon.svg). Uses the text colour, so it follows the theme.
export default function Logo({ size = 22 }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 83 83" fill="none" role="img" aria-label="Alchemy">
      <path d="M41.5 1.5L81.7702 81L1.22982 81L41.5 1.5Z" stroke="currentColor" strokeWidth="16" strokeLinejoin="miter" clipPath="url(#alchemy-mark-clip)" />
      <clipPath id="alchemy-mark-clip"><path d="M41.5 1.5L81.7702 81L1.22982 81L41.5 1.5Z" /></clipPath>
      <rect x="2" y="40.2524" width="79" height="6.83871" fill="currentColor" />
    </svg>
  )
}
