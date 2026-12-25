import { useState } from 'react';

interface TeamCrestProps {
  name: string;
  abbreviation: string;
  logo?: string;
  color: string;
  size?: 'sm' | 'md' | 'lg';
}

export function TeamCrest({ name, abbreviation, logo, color, size = 'md' }: TeamCrestProps) {
  const [failed, setFailed] = useState(false);

  const dims =
    size === 'lg'
      ? 'h-11 w-11 text-xs'
      : size === 'sm'
        ? 'h-7 w-7 text-[10px]'
        : 'h-9 w-9 text-[11px]';

  if (logo && !failed) {
    return (
      <div
        className={`flex shrink-0 items-center justify-center rounded-lg bg-[var(--surface-alt)] p-1 ${dims}`}
      >
        <img
          src={logo}
          alt={name}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full object-contain"
        />
      </div>
    );
  }

  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-lg font-display font-bold tracking-wide text-white ${dims}`}
      style={{ backgroundColor: color || '#1e293b' }}
      aria-label={name}
    >
      {abbreviation.slice(0, 3)}
    </div>
  );
}
