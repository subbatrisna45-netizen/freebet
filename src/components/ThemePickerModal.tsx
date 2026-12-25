import { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { APP_THEMES, type ThemeGroup, type ThemeId } from '../data/themes';

const GROUPS: ThemeGroup[] = ['All', 'Hero', 'Cute', 'Dark', 'Light'];

interface ThemeGridProps {
  activeTheme: ThemeId;
  onSelectTheme: (id: ThemeId) => void;
  compact?: boolean;
}

export function ThemeGrid({ activeTheme, onSelectTheme, compact = false }: ThemeGridProps) {
  const [group, setGroup] = useState<ThemeGroup>('All');

  const visibleThemes = APP_THEMES.filter((t) =>
    group === 'All' ? true : t.groups.includes(group),
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {GROUPS.map((g) => (
          <button
            key={g}
            type="button"
            onClick={() => setGroup(g)}
            className={`min-h-8 rounded-lg border px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              group === g
                ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--ink)]'
                : 'border-[var(--line)] bg-[var(--card-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            {g}
          </button>
        ))}
      </div>

      <div
        className={`grid gap-2.5 ${
          compact ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
        }`}
      >
        {visibleThemes.map((theme) => {
          const isActive = theme.id === activeTheme;
          const [bg, card, acc, accent2] = theme.swatches;
          return (
            <button
              key={theme.id}
              type="button"
              onClick={() => onSelectTheme(theme.id)}
              aria-pressed={isActive}
              className={`group flex flex-col items-start rounded-xl border p-3 text-left transition-all ${
                isActive
                  ? 'border-[var(--gold)] bg-[var(--gold-soft)] ring-1 ring-[var(--gold)]'
                  : 'border-[var(--line)] bg-[var(--card-subtle)] hover:border-[var(--gold)]'
              }`}
            >
              {/* Live 4-color mini preview bar */}
              <div className="flex w-full items-center justify-between gap-2">
                <div
                  className="flex h-6 flex-1 overflow-hidden rounded-lg border border-black/15"
                  aria-hidden="true"
                >
                  <span className="h-full flex-1" style={{ backgroundColor: bg }} />
                  <span className="h-full flex-1" style={{ backgroundColor: card }} />
                  <span className="h-full flex-1" style={{ backgroundColor: acc }} />
                  <span className="h-full flex-1" style={{ backgroundColor: accent2 }} />
                </div>
                {isActive && (
                  <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--acc)] text-[var(--on)]">
                    <Check className="h-3 w-3" aria-hidden="true" />
                  </span>
                )}
              </div>

              <p className="mt-2.5 text-sm font-semibold leading-tight text-[var(--ink)]">
                {theme.name}
              </p>
              {!compact && (
                <p className="mt-0.5 text-[11px] leading-snug text-[var(--ink-muted)]">
                  {theme.tagline}
                </p>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface ThemePickerModalProps {
  open: boolean;
  activeTheme: ThemeId;
  onSelectTheme: (id: ThemeId) => void;
  onClose: () => void;
}

export function ThemePickerModal({
  open,
  activeTheme,
  onSelectTheme,
  onClose,
}: ThemePickerModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="theme-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="premium-card max-h-[88dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[var(--line)] bg-[var(--card)] p-6 sm:p-7">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--line)] pb-4">
          <div>
            <h2 id="theme-modal-title" className="text-2xl font-semibold text-[var(--ink)]">
              Choose your theme
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              Pick from 12 handcrafted looks — Iron Man, Marvel Hero, Web Slinger, Cozy Cat, Cute Pastel, Pure Black, and more.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close theme picker"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] text-[var(--ink-muted)] transition-colors hover:border-[var(--gold)] hover:text-[var(--ink)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5">
          <ThemeGrid activeTheme={activeTheme} onSelectTheme={onSelectTheme} />
        </div>

        <div className="mt-5 flex justify-end border-t border-[var(--line)] pt-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-10 rounded-xl bg-[var(--acc)] px-5 py-2 text-xs font-semibold text-[var(--on)] hover:bg-[var(--acc-hover)]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
