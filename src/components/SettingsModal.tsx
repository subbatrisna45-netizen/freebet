import { useEffect, useState } from 'react';
import { RotateCcw, Volume2, VolumeX, X } from 'lucide-react';
import { ThemeGrid } from './ThemePickerModal';
import type { ThemeId } from '../data/themes';
import type { AiQualityMode, AppSettings, TextSizeScale } from '../types';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  aiQuality: AiQualityMode;
  activeTheme: ThemeId;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onChangeAiQuality: (next: AiQualityMode) => void;
  onChangeTheme: (next: ThemeId) => void;
  onResetLocalData: () => void;
}

export const APP_LANGUAGES = [
  'English',
  'Hindi',
  'Hinglish',
  'Bengali',
  'Marathi',
  'Tamil',
  'Telugu',
  'Gujarati',
  'Spanish',
  'French',
  'German',
];

const TEXT_SIZES: Array<{ id: TextSizeScale; label: string; sample: string }> = [
  { id: 'standard', label: 'Standard', sample: 'A' },
  { id: 'comfortable', label: 'Medium', sample: 'A+' },
  { id: 'large', label: 'Large', sample: 'A++' },
];

export function SettingsModal({
  open,
  settings,
  aiQuality,
  activeTheme,
  onClose,
  onUpdateSettings,
  onChangeAiQuality,
  onChangeTheme,
  onResetLocalData,
}: SettingsModalProps) {
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!open) {
      setConfirmReset(false);
      return;
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="premium-card max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[var(--line)] bg-[var(--card)] p-6 sm:p-7">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--line)] pb-4">
          <div>
            <h2 id="settings-title" className="text-2xl font-semibold text-[var(--ink)]">
              Settings & Preferences
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              Customize language, exam mode, display size, and AI speed across the entire app.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] text-[var(--ink-muted)] transition-colors hover:border-[var(--gold)] hover:text-[var(--ink)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 space-y-5">
          {/* Language */}
          <div className="space-y-2">
            <label htmlFor="pref-language" className="block text-sm font-semibold text-[var(--ink)]">
              Default language
            </label>
            <p className="text-xs text-[var(--ink-muted)]">
              Automatically used for mock tests, study notes, previous year papers, and explanations.
            </p>
            <select
              id="pref-language"
              value={settings.language}
              onChange={(e) => onUpdateSettings({ language: e.target.value })}
              className="min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--card-subtle)] px-3.5 py-2.5 text-sm font-medium text-[var(--ink)]"
            >
              {APP_LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
          </div>

          {/* Theme Gallery */}
          <div className="space-y-2.5 border-t border-[var(--line)] pt-4">
            <p className="text-sm font-semibold text-[var(--ink)]">App theme</p>
            <p className="text-xs text-[var(--ink-muted)]">
              Try Iron Man, Marvel Hero, Web Slinger, Cozy Cat, Cute Pastel, Sakura, Pure Black, Ocean, Forest, or Royal Nebula.
            </p>
            <ThemeGrid activeTheme={activeTheme} onSelectTheme={onChangeTheme} compact />
          </div>

          {/* Reading Size */}
          <div className="space-y-2">
            <p className="text-sm font-semibold text-[var(--ink)]">Reading size</p>
            <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--card-subtle)] p-1">
              {TEXT_SIZES.map((sz) => (
                <button
                  key={sz.id}
                  type="button"
                  onClick={() => onUpdateSettings({ textSize: sz.id })}
                  className={`min-h-9 rounded-lg text-xs font-semibold transition-colors ${
                    settings.textSize === sz.id
                      ? 'bg-[var(--card)] text-[var(--ink)] shadow-sm'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {sz.sample}
                </button>
              ))}
            </div>
          </div>

          {/* AI Speed Mode */}
          <div className="space-y-2">
            <p className="text-sm font-semibold text-[var(--ink)]">AI speed & reasoning</p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onChangeAiQuality('fast')}
                className={`rounded-xl border px-3.5 py-3 text-left transition-colors ${
                  aiQuality === 'fast'
                    ? 'border-[var(--gold)] bg-[var(--gold-soft)]'
                    : 'border-[var(--line)] bg-[var(--card-subtle)] hover:border-[var(--gold)]'
                }`}
              >
                <p className="text-sm font-semibold text-[var(--ink)]">Ultra-Fast AI</p>
                <p className="mt-0.5 text-xs text-[var(--ink-muted)]">Fastest generation speed</p>
              </button>
              <button
                type="button"
                onClick={() => onChangeAiQuality('best')}
                className={`rounded-xl border px-3.5 py-3 text-left transition-colors ${
                  aiQuality === 'best'
                    ? 'border-[var(--gold)] bg-[var(--gold-soft)]'
                    : 'border-[var(--line)] bg-[var(--card-subtle)] hover:border-[var(--gold)]'
                }`}
              >
                <p className="text-sm font-semibold text-[var(--ink)]">Best Depth AI</p>
                <p className="mt-0.5 text-xs text-[var(--ink-muted)]">Deeper reasoning & detail</p>
              </button>
            </div>
          </div>

          {/* Mock Exam Defaults */}
          <div className="space-y-3 border-t border-[var(--line)] pt-4">
            <p className="text-sm font-semibold text-[var(--ink)]">Exam hall defaults</p>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onUpdateSettings({ defaultExamMode: 'exam' })}
                className={`min-h-10 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                  settings.defaultExamMode === 'exam'
                    ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--ink)]'
                    : 'border-[var(--line)] bg-[var(--card-subtle)] text-[var(--ink-muted)]'
                }`}
              >
                Real CBT Exam Mode
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ defaultExamMode: 'practice' })}
                className={`min-h-10 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                  settings.defaultExamMode === 'practice'
                    ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--ink)]'
                    : 'border-[var(--line)] bg-[var(--card-subtle)] text-[var(--ink-muted)]'
                }`}
              >
                Instant Reasons Mode
              </button>
            </div>

            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--card-subtle)] px-4 py-3 text-sm">
              <span className="font-medium text-[var(--ink)]">Auto-submit when timer ends</span>
              <input
                type="checkbox"
                checked={settings.autoSubmitOnTimeout}
                onChange={(e) => onUpdateSettings({ autoSubmitOnTimeout: e.target.checked })}
                className="h-4 w-4 accent-[var(--gold)]"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--card-subtle)] px-4 py-3 text-sm">
              <span className="inline-flex items-center gap-2 font-medium text-[var(--ink)]">
                {settings.soundAlerts ? (
                  <Volume2 className="h-4 w-4 text-[var(--gold)]" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-4 w-4 text-[var(--ink-muted)]" aria-hidden="true" />
                )}
                Subtle exam sound cues
              </span>
              <input
                type="checkbox"
                checked={settings.soundAlerts}
                onChange={(e) => onUpdateSettings({ soundAlerts: e.target.checked })}
                className="h-4 w-4 accent-[var(--gold)]"
              />
            </label>
          </div>

          {/* Local Data Reset */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-4">
            <div>
              <p className="text-sm font-semibold text-[var(--ink)]">Clear saved history</p>
              <p className="text-xs text-[var(--ink-muted)]">
                Removes saved mock reports, quizzes, notes, and visuals on this device.
              </p>
            </div>
            {confirmReset ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onResetLocalData();
                    setConfirmReset(false);
                    onClose();
                  }}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--no-border)] bg-[var(--no)] px-3 py-1.5 text-xs font-semibold text-[var(--no-ink)]"
                >
                  Confirm clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="min-h-9 rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-semibold text-[var(--ink-muted)]"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--card-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--no-border)] hover:text-[var(--no-ink)]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Clear data
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
