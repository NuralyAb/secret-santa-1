// Brand mark: a Santa hat over a masquerade mask, the secret Santa in one sign.
export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <g className="logo-hat">
        <path d="M10 24Q14 7 30 8Q39 9 40 17Q35 13 31 15Q28 18 33 24Z" fill="var(--lg-hat)" />
        <circle cx="40" cy="17.5" r="3.8" fill="var(--lg-fur)" />
        <rect x="7" y="21" width="32" height="6.5" rx="3.2" fill="var(--lg-fur)" />
      </g>
      <path
        fillRule="evenodd"
        fill="var(--lg-mask)"
        d="M5 31Q5 28 9 28H39Q43 28 43 31Q43 41 33 41Q28 41 26 37Q24 35 22 37Q20 41 15 41Q5 41 5 31ZM10.5 33.5a4.3 2.8 0 1 0 8.6 0a4.3 2.8 0 1 0-8.6 0ZM28.9 33.5a4.3 2.8 0 1 0 8.6 0a4.3 2.8 0 1 0-8.6 0Z"
      />
    </svg>
  )
}

export function Logo({ dark, size = 30 }: { dark?: boolean; size?: number }) {
  return (
    <span className={dark ? 'logo on-dark' : 'logo'} role="img" aria-label="SantaMatch">
      <LogoMark size={size} />
      <span className="logo-word" aria-hidden="true">
        Santa<b>Match</b>
      </span>
    </span>
  )
}
