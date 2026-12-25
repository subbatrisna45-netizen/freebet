import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';

export interface DownloadOption {
  id: string;
  label: string;
  ext: string;
  onSelect: () => void;
}

interface DownloadMenuProps {
  options: DownloadOption[];
  label?: string;
  disabled?: boolean;
  variant?: 'default' | 'primary' | 'subtle';
}

export function DownloadMenu({
  options,
  label = 'Download',
  disabled = false,
  variant = 'default',
}: DownloadMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function handleOutside(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  const buttonClasses =
    variant === 'primary'
      ? 'inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--acc)] px-3.5 py-1.5 text-xs font-semibold text-[var(--on)] transition-colors hover:bg-[var(--acc-hover)] disabled:opacity-50 whitespace-nowrap shrink-0'
      : variant === 'subtle'
        ? 'inline-flex items-center gap-1.5 font-semibold text-[var(--ink)] transition-colors hover:text-[var(--gold)] disabled:opacity-45 whitespace-nowrap shrink-0'
        : 'inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] disabled:opacity-50 whitespace-nowrap shrink-0';

  return (
    <div ref={rootRef} className="relative inline-block">
      <button
        type="button"
        disabled={disabled || options.length === 0}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((prev) => !prev)}
        className={buttonClasses}
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        {label}
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-50 mt-2 w-56 rounded-xl border border-[var(--line)] bg-[var(--card)] p-1.5 shadow-lg"
        >
          {options.map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                opt.onSelect();
              }}
              className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--card-subtle)]"
            >
              <span>{opt.label}</span>
              <span className="font-medium text-[var(--ink-muted)]">{opt.ext}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
