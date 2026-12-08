'use client';

export function Toggle({ checked, onChange, disabled = false, label = 'Toggle feature' }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="switch"
      data-on={checked ? 'true' : 'false'}
    >
      <span className="switch-thumb" />
    </button>
  );
}
