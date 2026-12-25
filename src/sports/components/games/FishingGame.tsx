import { useEffect, useRef, useState } from 'react';
import { Fish } from 'lucide-react';
import type { GameRoundResult } from '../../types';
import { arcadeSfx } from '../../utils/arcadeSound';

interface GameProps {
  bankroll: number;
  soundOn: boolean;
  onAdjustCoins: (delta: number, result?: GameRoundResult) => void;
}

interface SwimEntity {
  id: number;
  label: string;
  mult: number;
  x: number;
  y: number;
  vx: number;
  size: number;
  color: string;
  isHazard?: boolean;
}

const SPECIES = [
  { label: 'Minnow', mult: 0.7, color: '#94a3b8', size: 12, speed: 55, weight: 28 },
  { label: 'Reef Perch', mult: 1.5, color: '#38bdf8', size: 16, speed: 68, weight: 26 },
  { label: 'Golden Koi', mult: 3.0, color: '#f59e0b', size: 19, speed: 80, weight: 16 },
  { label: 'Electric Tuna', mult: 5.0, color: '#10b981', size: 22, speed: 95, weight: 9 },
  { label: 'King Marlin', mult: 10.0, color: '#a855f7', size: 26, speed: 118, weight: 4 },
  { label: 'Old Boot', mult: 0, color: '#475569', size: 16, speed: 35, weight: 17, isHazard: true },
];

function pickSpecies() {
  const total = SPECIES.reduce((s, x) => s + x.weight, 0);
  let r = Math.random() * total;
  for (const sp of SPECIES) {
    r -= sp.weight;
    if (r <= 0) return sp;
  }
  return SPECIES[0];
}

function spawnEntity(id: number, width: number, height: number): SwimEntity {
  const sp = pickSpecies();
  const dir = Math.random() > 0.5 ? 1 : -1;
  return {
    id,
    label: sp.label,
    mult: sp.mult,
    color: sp.color,
    size: sp.size,
    isHazard: sp.isHazard,
    x: dir > 0 ? -30 : width + 30,
    y: 50 + Math.random() * (height - 95),
    vx: dir * (sp.speed + Math.random() * 25),
  };
}

export function FishingGame({ bankroll, soundOn, onAdjustCoins }: GameProps) {
  const [stake, setStake] = useState(200);
  const [lastCatch, setLastCatch] = useState<{ label: string; mult: number; payout: number } | null>(null);
  const [catchLog, setCatchLog] = useState<Array<{ label: string; mult: number }>>([]);
  const [casting, setCasting] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const entitiesRef = useRef<SwimEntity[]>([]);
  const nextIdRef = useRef(1);
  const hookRef = useRef<{ x: number; y: number; active: boolean; t: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const W = 640;
    const H = 320;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    entitiesRef.current = Array.from({ length: 10 }, () => {
      const e = spawnEntity(nextIdRef.current++, W, H);
      e.x = Math.random() * W;
      return e;
    });

    let raf = 0;
    let last = performance.now();

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      // Water background gradient
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, '#0b354d');
      grad.addColorStop(0.5, '#072235');
      grad.addColorStop(1, '#041421');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      // Subtle light ripples
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 4; i++) {
        const y = 32 + i * 74 + Math.sin(now * 0.001 + i) * 4;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.quadraticCurveTo(W * 0.5, y + Math.cos(now * 0.0012 + i) * 8, W, y);
        ctx.stroke();
      }

      // Update & draw fish
      entitiesRef.current.forEach((e, idx) => {
        e.x += e.vx * dt;
        if (e.x < -60 || e.x > W + 60) {
          entitiesRef.current[idx] = spawnEntity(nextIdRef.current++, W, H);
        }

        ctx.save();
        ctx.translate(e.x, e.y);
        if (e.vx < 0) ctx.scale(-1, 1);

        if (e.isHazard) {
          // Old boot silhouette
          ctx.fillStyle = e.color;
          ctx.fillRect(-e.size * 0.5, -e.size * 0.5, e.size * 0.65, e.size);
          ctx.fillRect(-e.size * 0.5, e.size * 0.1, e.size * 1.1, e.size * 0.45);
        } else {
          // Fish tail
          ctx.fillStyle = e.color;
          ctx.beginPath();
          ctx.moveTo(-e.size * 0.8, 0);
          ctx.lineTo(-e.size * 1.45, -e.size * 0.55);
          ctx.lineTo(-e.size * 1.45, e.size * 0.55);
          ctx.closePath();
          ctx.fill();
          // Fish body
          ctx.beginPath();
          ctx.ellipse(0, 0, e.size, e.size * 0.55, 0, 0, Math.PI * 2);
          ctx.fill();
          // Eye
          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.arc(e.size * 0.45, -e.size * 0.1, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Multiplier label below entity
        ctx.fillStyle = e.isHazard ? '#fca5a5' : 'rgba(255,255,255,0.85)';
        ctx.font = 'bold 10px JetBrains Mono, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(e.isHazard ? 'SNAG' : `${e.mult}x`, e.x, e.y + e.size + 10);
      });

      // Fishing line & bobber
      const hook = hookRef.current;
      if (hook && hook.active) {
        hook.t += dt;
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(W / 2, 0);
        ctx.lineTo(hook.x, hook.y);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(hook.x, hook.y, 16 + Math.sin(hook.t * 18) * 6, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.55)';
        ctx.stroke();

        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.arc(hook.x, hook.y, 5, 0, Math.PI * 2);
        ctx.fill();
        if (hook.t > 0.45) {
          hook.active = false;
        }
      }

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  function castAt(targetX: number, targetY: number) {
    if (casting || stake < 10 || stake > bankroll) return;
    setCasting(true);
    onAdjustCoins(-stake);
    arcadeSfx.splash(soundOn);

    hookRef.current = { x: targetX, y: targetY, active: true, t: 0 };

    window.setTimeout(() => {
      const hitIdx = entitiesRef.current.findIndex(
        (e) => Math.hypot(e.x - targetX, e.y - targetY) <= e.size + 28,
      );

      let label = 'Empty Splash';
      let mult = 0;

      if (hitIdx >= 0) {
        const hit = entitiesRef.current[hitIdx];
        label = hit.label;
        mult = hit.mult;
        entitiesRef.current[hitIdx] = spawnEntity(nextIdRef.current++, 640, 320);
      } else {
        // Fallback random ripple catch so casting is always engaging
        const sp = pickSpecies();
        label = sp.label;
        mult = sp.mult;
      }

      const payout = Math.round(stake * mult);
      setLastCatch({ label, mult, payout });
      setCatchLog((prev) => [{ label, mult }, ...prev].slice(0, 8));

      if (payout > 0) {
        onAdjustCoins(payout, {
          game: 'Fishing',
          stake,
          payout,
          multiplier: mult,
          won: payout >= stake,
        });
        arcadeSfx.win(soundOn);
      } else {
        onAdjustCoins(0, {
          game: 'Fishing',
          stake,
          payout: 0,
          multiplier: 0,
          won: false,
        });
        arcadeSfx.lose(soundOn);
      }
      setCasting(false);
    }, 450);
  }

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      <div className="space-y-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:col-span-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[var(--ink)]">Deep Sea Fishing</h2>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            Click anywhere in the ocean to cast your line! Catch King Marlins for 10x virtual coins.
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex justify-between text-xs">
            <label htmlFor="fish-stake" className="font-semibold text-[var(--ink)]">Cast stake (coins)</label>
            <span className="font-mono-num text-[var(--ink-muted)]">Bal: {bankroll.toLocaleString()}</span>
          </div>
          <input
            id="fish-stake"
            type="number"
            min={10}
            max={Math.max(10, bankroll)}
            value={stake}
            onChange={(e) => setStake(Math.max(0, Math.round(Number(e.target.value) || 0)))}
            className="font-mono-num min-h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--surface-alt)] px-3.5 text-base font-bold text-[var(--ink)]"
          />
          <div className="flex gap-1.5">
            {[50, 100, 200, 500, 1000].map((amt) => (
              <button
                key={amt}
                type="button"
                disabled={amt > bankroll}
                onClick={() => setStake(amt)}
                className="font-mono-num min-h-8 flex-1 rounded-md border border-[var(--line)] bg-[var(--surface-alt)] text-xs font-semibold text-[var(--ink-muted)] disabled:opacity-35"
              >
                {amt >= 1000 ? `${amt / 1000}K` : amt}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          disabled={casting || stake < 10 || stake > bankroll}
          onClick={() => castAt(120 + Math.random() * 400, 80 + Math.random() * 170)}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-sm font-bold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45"
        >
          <Fish className="h-4 w-4" aria-hidden="true" />
          {casting ? 'Reeling in…' : `Quick Cast · ${stake.toLocaleString()} coins`}
        </button>

        <div className="space-y-1 border-t border-[var(--line)] pt-3 text-xs text-[var(--ink-muted)]">
          <p className="font-semibold text-[var(--ink)]">Catch table</p>
          <div className="grid grid-cols-2 gap-1 font-mono-num text-[11px]">
            <span>Minnow · 0.7x</span>
            <span>Reef Perch · 1.5x</span>
            <span>Golden Koi · 3x</span>
            <span>Electric Tuna · 5x</span>
            <span className="text-[var(--amber)]">King Marlin · 10x</span>
            <span className="text-[var(--loss)]">Old Boot · 0x</span>
          </div>
        </div>
      </div>

      <div className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 lg:col-span-8">
        <canvas
          ref={canvasRef}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const sx = 640 / rect.width;
            const sy = 320 / rect.height;
            castAt((e.clientX - rect.left) * sx, (e.clientY - rect.top) * sy);
          }}
          className="w-full cursor-crosshair rounded-lg border border-[var(--line)]"
        />

        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          {lastCatch ? (
            <p
              className={`font-semibold ${
                lastCatch.payout >= stake
                  ? 'text-[var(--accent)]'
                  : lastCatch.payout > 0
                    ? 'text-[var(--amber)]'
                    : 'text-[var(--loss)]'
              }`}
            >
              Caught {lastCatch.label} ({lastCatch.mult}x) →{' '}
              {lastCatch.payout > 0 ? `+${lastCatch.payout.toLocaleString()} coins` : 'Lost stake'}
            </p>
          ) : (
            <p className="text-xs text-[var(--ink-muted)]">Tap directly on any swimming fish to cast!</p>
          )}

          {catchLog.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {catchLog.slice(0, 6).map((c, i) => (
                <span
                  key={i}
                  className="font-mono-num rounded bg-[var(--surface-alt)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ink-muted)]"
                >
                  {c.mult}x
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
