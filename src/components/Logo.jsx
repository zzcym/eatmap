export default function Logo({ compact = false }) {
  return (
    <div className={`brand ${compact ? 'brand-compact' : ''}`}>
      <span className="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 48 48" role="img">
          <circle className="brand-ring" cx="24" cy="24" r="19" />
          <ellipse className="brand-ring soft" cx="24" cy="24" rx="8.5" ry="19" />
          <path className="brand-line" d="M5 24h38M24 5v38" />
          <path
            className="brand-pin"
            d="M24 11.4c-5.06 0-9.1 4.02-9.1 9 0 6.7 9.1 15.2 9.1 15.2s9.1-8.5 9.1-15.2c0-4.98-4.04-9-9.1-9Z"
          />
          <circle className="brand-pin-hole" cx="24" cy="20.2" r="3.35" />
        </svg>
      </span>
      <span className="brand-copy">
        <span className="brand-name">逛吃地图</span>
        {!compact && <span className="brand-sub">EAT &amp; WANDER</span>}
      </span>
    </div>
  );
}
