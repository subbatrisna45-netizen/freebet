import { useEffect, useRef, useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import type { AnalystMessage } from '../types';

interface AnalystViewProps {
  bankroll: number;
  seedPrompt?: string;
  onConsumeSeed?: () => void;
}

const STARTERS = [
  'Which matches look most balanced right now?',
  'Give me a low-risk pick strategy for my coins',
  'How does the AI adjust my winning amount when I raise my stake?',
  'What are the biggest upcoming games across football and NBA?',
];

export function AnalystView({ bankroll, seedPrompt, onConsumeSeed }: AnalystViewProps) {
  const [messages, setMessages] = useState<AnalystMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'I am plugged directly into the live scoreboard across football, cricket, NBA, NFL, hockey, baseball, tennis, UFC, Formula 1, and golf. Ask about any team, match odds, or how to manage your free virtual coins.',
      createdAt: Date.now(),
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  async function ask(text: string) {
    const clean = text.trim();
    if (!clean || loading) return;
    setError('');
    setInput('');
    const userMsg: AnalystMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: clean,
      createdAt: Date.now(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setLoading(true);
    try {
      const res = await fetch('/api/sports/ai-analyst', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: clean,
          bankroll,
          history: nextHistory.slice(-6).map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Analyst could not answer right now.');
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: String(data.answer || ''),
          createdAt: Date.now(),
        },
      ]);
    } catch {
      setError('Network error reaching AI Analyst. Please retry.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (seedPrompt && seedPrompt.trim()) {
      const q = seedPrompt;
      onConsumeSeed?.();
      void ask(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedPrompt]);

  return (
    <div className="flex min-h-[68dvh] flex-col rounded-xl border border-[var(--line)] bg-[var(--surface)]">
      <div className="border-b border-[var(--line)] px-5 py-4">
        <h1 className="font-display text-2xl font-bold text-[var(--ink)] sm:text-3xl">
          AI Sports Analyst
        </h1>
        <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
          Live scoreboard-grounded insights for free virtual coin picks
        </p>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            <div
              className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                msg.role === 'user'
                  ? 'bg-[var(--accent)] font-medium text-[var(--on-accent)]'
                  : 'bg-[var(--surface-alt)] text-[var(--ink)]'
              }`}
            >
              {msg.text}
            </div>
          </div>
        ))}

        {loading && (
          <div className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" aria-hidden="true" />
            Checking live scores…
          </div>
        )}

        {error && <p className="text-xs font-medium text-[var(--loss)]">{error}</p>}
        <div ref={endRef} />
      </div>

      <div className="space-y-3 border-t border-[var(--line)] p-4">
        <div className="flex flex-wrap gap-1.5">
          {STARTERS.map((s) => (
            <button
              key={s}
              type="button"
              disabled={loading}
              onClick={() => void ask(s)}
              className="rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] px-2.5 py-1.5 text-left text-xs font-medium text-[var(--ink-muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--ink)] disabled:opacity-45"
            >
              {s}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ask(input);
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about any live game, team form, or winning odds…"
            className="min-h-11 flex-1 rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] px-3.5 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            aria-label="Send question"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg bg-[var(--accent)] px-4 text-sm font-bold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-45"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
          </button>
        </form>
      </div>
    </div>
  );
}
