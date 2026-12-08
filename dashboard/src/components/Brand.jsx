export function Logo({ size = 36, withText = false, subtitle = false, light = false }) {
  return (
    <span className="inline-flex items-center gap-3">
      <span
        className="relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-brand-gradient text-white shadow-glow ring-1 ring-white/30"
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        <span className="absolute inset-0 bg-gradient-to-br from-white/25 via-transparent to-transparent" />
        <svg viewBox="0 0 64 64" width={size * 0.66} height={size * 0.66} fill="none">
          <ellipse cx="32" cy="32" rx="24" ry="10" stroke="#fff" strokeWidth="3.5" opacity="0.95" transform="rotate(-28 32 32)" />
          <ellipse cx="32" cy="32" rx="24" ry="10" stroke="#fff" strokeWidth="2" opacity="0.4" transform="rotate(38 32 32)" />
          <circle cx="32" cy="32" r="8.5" fill="#fff" />
          <circle cx="51" cy="17" r="4.5" fill="#fff" opacity="0.9" />
        </svg>
      </span>
      {withText ? (
        <span className="leading-tight">
          <span className={`block text-lg font-bold tracking-tight ${light ? 'text-white' : 'text-ink-900'}`}>Orbit</span>
          {subtitle ? (
            <span className={`block text-[11px] font-medium ${light ? 'text-brand-100/80' : 'text-ink-400'}`}>
              Discord control centre
            </span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}

export function OrbitMark({ className = '' }) {
  return (
    <div className={`pointer-events-none relative ${className}`} aria-hidden="true">
      <div className="absolute inset-0 rounded-full border border-brand-300/30" />
      <div className="absolute inset-[12%] rounded-full border border-brand-200/25" />
      <div className="absolute inset-[28%] rounded-full border border-brand-200/20" />
      <div className="absolute left-1/2 top-1/2 h-16 w-16 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand-400/20 blur-2xl" />
      <div className="absolute inset-0 animate-orbit">
        <span className="absolute left-1/2 top-0 h-3 w-3 -translate-x-1/2 rounded-full bg-brand-300 shadow-[0_0_18px_6px_rgba(34,211,238,0.45)]" />
      </div>
      <div className="absolute inset-0 animate-orbit" style={{ animationDuration: '17s', animationDirection: 'reverse' }}>
        <span className="absolute bottom-[12%] right-[10%] h-2 w-2 rounded-full bg-white/70" />
      </div>
    </div>
  );
}
