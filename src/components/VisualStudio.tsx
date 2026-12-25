import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Download,
  Film,
  Image as ImageIcon,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { DownloadMenu } from './DownloadMenu';
import {
  downloadDiagramInFormat,
  downloadDocumentAsImage,
  downloadPdf,
  downloadTextFile,
  formatVideoScript,
  slugifyFilename,
} from '../utils/download';
import type {
  AiQualityMode,
  BillingStatus,
  ExplainerVideoDoc,
  VideoScene,
  VisualDiagramDoc,
} from '../types';

interface VisualStudioProps {
  quality: AiQualityMode;
  savedDiagrams: VisualDiagramDoc[];
  savedVideos: ExplainerVideoDoc[];
  onSaveDiagram: (doc: VisualDiagramDoc) => void;
  onDeleteDiagram: (id: string) => void;
  onSaveVideo: (doc: ExplainerVideoDoc) => void;
  onDeleteVideo: (id: string) => void;
  onUpgradeRequired?: (billing?: BillingStatus) => void;
}

const DIAGRAM_STYLES = [
  'Concept Flowchart',
  'Mind Map',
  'Cycle Diagram',
  'Timeline',
  'Comparison Chart',
  'Labeled Science Diagram',
];

const QUICK_VISUAL_TOPICS = [
  'Photosynthesis Process',
  'Human Heart Circulation',
  'Water Cycle',
  'HTTP Request Lifecycle',
  'Newton’s Three Laws',
  'Indian Parliament Structure',
];

const VIDEO_LANGUAGES = ['English', 'Hindi', 'Hinglish'];

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawSceneFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  doc: ExplainerVideoDoc,
  sceneIndex: number,
  sceneProgress: number,
  totalProgress: number,
) {
  const scene: VideoScene | undefined = doc.scenes[sceneIndex];
  if (!scene) return;

  const accent = scene.accentHex || '#c5962c';
  const fadeIn = Math.min(1, sceneProgress / 0.14);
  const fadeOut = sceneProgress > 0.9 ? Math.max(0, (1 - sceneProgress) / 0.1) : 1;
  const alpha = Math.max(0, Math.min(1, Math.min(fadeIn, fadeOut)));
  const slideLift = (1 - fadeIn) * 26;

  // Background gradient
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, '#141933');
  grad.addColorStop(0.55, '#1d2547');
  grad.addColorStop(1, '#10152a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle decorative rings
  ctx.save();
  ctx.strokeStyle = `${accent}26`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(width - 140, 140, 210 + sceneProgress * 18, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(width - 140, 140, 130 + sceneProgress * 12, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Top progress rail
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(0, 0, width, 6);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, width * Math.max(0, Math.min(1, totalProgress)), 6);

  // Header brand + scene counter
  ctx.fillStyle = 'rgba(248, 245, 239, 0.72)';
  ctx.font = '600 18px system-ui, -apple-system, sans-serif';
  ctx.fillText(doc.title.slice(0, 56), 68, 58);

  const counterText = `Scene ${sceneIndex + 1} / ${doc.scenes.length}`;
  const counterWidth = ctx.measureText(counterText).width;
  ctx.fillStyle = accent;
  ctx.fillText(counterText, width - 68 - counterWidth, 58);

  // Animated main content group
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(0, slideLift);

  // Gold accent bar
  ctx.fillStyle = accent;
  ctx.fillRect(68, 108, 72, 5);

  // Scene heading
  ctx.fillStyle = '#f8f5ef';
  ctx.font = '700 48px Georgia, serif';
  const headingLines = wrapCanvasText(ctx, scene.heading, width - 160).slice(0, 2);
  let y = 172;
  for (const line of headingLines) {
    ctx.fillText(line, 68, y);
    y += 58;
  }

  // Bullets (staggered entrance)
  y += 22;
  scene.bullets.slice(0, 4).forEach((bullet, idx) => {
    const bulletStart = 0.08 + idx * 0.1;
    const bAlpha = Math.max(0, Math.min(1, (sceneProgress - bulletStart) / 0.14));
    ctx.save();
    ctx.globalAlpha = alpha * bAlpha;
    const bY = y + idx * 54;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(82, bY - 9, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(248, 245, 239, 0.92)';
    ctx.font = '500 28px system-ui, -apple-system, sans-serif';
    ctx.fillText(bullet.slice(0, 62), 108, bY);
    ctx.restore();
  });

  // Optional callout card on the right
  if (scene.callout) {
    const boxW = 330;
    const boxH = 128;
    const boxX = width - 68 - boxW;
    const boxY = height - 270;
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.strokeStyle = `${accent}aa`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.font = '700 14px system-ui, -apple-system, sans-serif';
    ctx.fillText('KEY TAKEAWAY', boxX + 22, boxY + 34);

    ctx.fillStyle = '#ffffff';
    ctx.font = '600 22px system-ui, -apple-system, sans-serif';
    const callLines = wrapCanvasText(ctx, scene.callout, boxW - 44).slice(0, 2);
    let cy = boxY + 70;
    for (const cl of callLines) {
      ctx.fillText(cl, boxX + 22, cy);
      cy += 30;
    }
  }

  ctx.restore();

  // Bottom subtitle / narration bar
  ctx.fillStyle = 'rgba(10, 14, 28, 0.82)';
  ctx.fillRect(0, height - 122, width, 122);
  ctx.fillStyle = '#f8f5ef';
  ctx.font = '500 22px system-ui, -apple-system, sans-serif';
  const captionLines = wrapCanvasText(ctx, scene.caption, width - 140).slice(0, 2);
  let capY = height - 74;
  for (const cl of captionLines) {
    const w = ctx.measureText(cl).width;
    ctx.fillText(cl, (width - w) / 2, capY);
    capY += 34;
  }
}

export function VisualStudio({
  quality,
  savedDiagrams,
  savedVideos,
  onSaveDiagram,
  onDeleteDiagram,
  onSaveVideo,
  onDeleteVideo,
  onUpgradeRequired,
}: VisualStudioProps) {
  const [studioMode, setStudioMode] = useState<'diagram' | 'video'>('diagram');
  const [topic, setTopic] = useState('');
  const [style, setStyle] = useState('Concept Flowchart');
  const [videoLanguage, setVideoLanguage] = useState('English');
  const [sceneCount, setSceneCount] = useState(5);

  const [activeDiagram, setActiveDiagram] = useState<VisualDiagramDoc | null>(null);
  const [activeVideo, setActiveVideo] = useState<ExplainerVideoDoc | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  // Canvas video player state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [recording, setRecording] = useState(false);
  const [voiceOn, setVoiceOn] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);
  const spokenSceneRef = useRef<number>(-1);

  const totalDurationSec = useMemo(() => {
    if (!activeVideo) return 0;
    return activeVideo.scenes.reduce((sum, s) => sum + (s.durationSec || 6), 0);
  }, [activeVideo]);

  const getSceneAtTime = useCallback(
    (t: number): { index: number; progress: number } => {
      if (!activeVideo || activeVideo.scenes.length === 0) {
        return { index: 0, progress: 0 };
      }
      let cursor = 0;
      for (let i = 0; i < activeVideo.scenes.length; i++) {
        const dur = activeVideo.scenes[i].durationSec || 6;
        if (t <= cursor + dur || i === activeVideo.scenes.length - 1) {
          return { index: i, progress: Math.max(0, Math.min(1, (t - cursor) / dur)) };
        }
        cursor += dur;
      }
      return { index: activeVideo.scenes.length - 1, progress: 1 };
    },
    [activeVideo],
  );

  // Draw current frame whenever video doc or elapsed time changes
  useEffect(() => {
    if (!activeVideo || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    const { index, progress } = getSceneAtTime(elapsedSec);
    const totalProgress = totalDurationSec > 0 ? elapsedSec / totalDurationSec : 0;
    drawSceneFrame(
      ctx,
      canvasRef.current.width,
      canvasRef.current.height,
      activeVideo,
      index,
      progress,
      totalProgress,
    );
  }, [activeVideo, elapsedSec, getSceneAtTime, totalDurationSec]);

  // Speak narration on scene change if voiceOn
  useEffect(() => {
    if (!playing || !voiceOn || !activeVideo || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    const { index } = getSceneAtTime(elapsedSec);
    if (index !== spokenSceneRef.current) {
      spokenSceneRef.current = index;
      window.speechSynthesis.cancel();
      const scene = activeVideo.scenes[index];
      if (scene?.caption) {
        const utter = new SpeechSynthesisUtterance(scene.caption);
        utter.rate = 1.03;
        if (activeVideo.language === 'Hindi') utter.lang = 'hi-IN';
        window.speechSynthesis.speak(utter);
      }
    }
  }, [activeVideo, elapsedSec, getSceneAtTime, playing, voiceOn]);

  // Playback loop
  useEffect(() => {
    if (!playing || !activeVideo) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }
    lastFrameRef.current = performance.now();
    const tick = (now: number) => {
      const dt = (now - lastFrameRef.current) / 1000;
      lastFrameRef.current = now;
      setElapsedSec((prev) => {
        const next = prev + dt;
        if (next >= totalDurationSec) {
          setPlaying(false);
          if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
            window.speechSynthesis.cancel();
          }
          return totalDurationSec;
        }
        return next;
      });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [playing, activeVideo, totalDurationSec]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const svgDataUrl = useMemo(() => {
    if (!activeDiagram?.svg) return '';
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(activeDiagram.svg)}`;
  }, [activeDiagram]);

  async function handleGenerate(overrideTopic?: string) {
    const cleanTopic = (overrideTopic ?? topic).trim();
    if (cleanTopic.length < 2) {
      setError('Enter a topic to create your visual.');
      return;
    }

    setTopic(cleanTopic);
    setError('');
    setSavedNotice(false);
    setLoading(true);
    setPlaying(false);

    try {
      if (studioMode === 'diagram') {
        const res = await fetch('/api/studio/diagram', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'fetch',
          },
          body: JSON.stringify({ topic: cleanTopic, style, quality }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          title?: string;
          summary?: string;
          svg?: string;
          error?: string;
          code?: string;
          billing?: BillingStatus;
        };
        if (!res.ok || !data.svg) {
          if (res.status === 402 && data.code === 'TRIAL_ENDED') {
            onUpgradeRequired?.(data.billing);
          }
          setError(data.error || 'Could not draw that diagram right now.');
          return;
        }
        setActiveDiagram({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          title: data.title || cleanTopic,
          style,
          summary: data.summary || '',
          svg: data.svg,
          createdAt: Date.now(),
        });
      } else {
        const res = await fetch('/api/studio/video', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'fetch',
          },
          body: JSON.stringify({
            topic: cleanTopic,
            language: videoLanguage,
            sceneCount,
            quality,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          title?: string;
          subtitle?: string;
          scenes?: VideoScene[];
          error?: string;
          code?: string;
          billing?: BillingStatus;
        };
        if (!res.ok || !Array.isArray(data.scenes) || data.scenes.length === 0) {
          if (res.status === 402 && data.code === 'TRIAL_ENDED') {
            onUpgradeRequired?.(data.billing);
          }
          setError(data.error || 'Could not build that explainer video right now.');
          return;
        }
        setActiveVideo({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          title: data.title || cleanTopic,
          subtitle: data.subtitle || 'Animated visual summary',
          language: videoLanguage,
          scenes: data.scenes,
          createdAt: Date.now(),
        });
        setElapsedSec(0);
        spokenSceneRef.current = -1;
        setPlaying(true);
      }
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setLoading(false);
    }
  }


  async function handleExportWebm() {
    if (!activeVideo || !canvasRef.current || recording) return;
    if (typeof MediaRecorder === 'undefined') {
      setError('Video export is not supported in this browser.');
      return;
    }

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    setPlaying(false);
    setRecording(true);
    setError('');

    const mimeCandidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';

    const stream = canvas.captureStream(30);
    const chunks: BlobPart[] = [];
    const recorder = new MediaRecorder(stream, { mimeType });
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activeVideo.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'explainer'}.webm`;
      a.click();
      URL.revokeObjectURL(url);
      setRecording(false);
    };

    recorder.start();
    const startTime = performance.now();
    const totalMs = Math.max(1000, totalDurationSec * 1000);

    await new Promise<void>((resolve) => {
      const step = (now: number) => {
        const elapsed = now - startTime;
        const tSec = Math.min(totalDurationSec, elapsed / 1000);
        const { index, progress } = getSceneAtTime(tSec);
        drawSceneFrame(
          ctx,
          canvas.width,
          canvas.height,
          activeVideo,
          index,
          progress,
          totalDurationSec > 0 ? tSec / totalDurationSec : 0,
        );
        setElapsedSec(tSec);
        if (elapsed >= totalMs) {
          resolve();
        } else {
          requestAnimationFrame(step);
        }
      };
      requestAnimationFrame(step);
    });

    recorder.stop();
  }

  return (
    <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
      {/* Left column: Controls */}
      <section className="space-y-5 lg:col-span-5" aria-label="Visual Studio controls">
        <div className="border-b-2 border-[var(--gold)] pb-3">
          <h1 className="text-3xl font-semibold tracking-tight text-[var(--ink)] sm:text-4xl">
            Visual studio
          </h1>
          <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
            Create instant study diagrams (SVG, PNG, JPG, WebP, PDF) and animated explainer videos (.webm) directly from any topic.
          </p>
        </div>

        {/* Mode switch */}
        <div className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--line)] bg-[var(--card-subtle)] p-1">
          <button
            type="button"
            onClick={() => {
              setStudioMode('diagram');
              setError('');
              setPlaying(false);
            }}
            className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
              studioMode === 'diagram'
                ? 'bg-[var(--card)] text-[var(--ink)] shadow-sm'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <ImageIcon className="h-4 w-4" aria-hidden="true" />
            Study Diagram
          </button>
          <button
            type="button"
            onClick={() => {
              setStudioMode('video');
              setError('');
            }}
            className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
              studioMode === 'video'
                ? 'bg-[var(--card)] text-[var(--ink)] shadow-sm'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <Film className="h-4 w-4" aria-hidden="true" />
            Explainer Video
          </button>
        </div>

        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            handleGenerate();
          }}
        >
          <div className="space-y-1.5">
            <label htmlFor="studio-topic" className="text-xs font-semibold text-[var(--ink)]">
              Topic or visual idea
            </label>
            <input
              id="studio-topic"
              type="text"
              value={topic}
              disabled={loading}
              onChange={(e) => setTopic(e.target.value)}
              placeholder={
                studioMode === 'diagram'
                  ? 'e.g., Human heart blood flow, Photosynthesis'
                  : 'e.g., Explain Newton’s 3 laws in 30 seconds'
              }
              className="min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--card)] px-4 py-2.5 text-[15px] text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 transition-colors focus:border-[var(--gold)] focus:outline-none disabled:opacity-70"
            />
          </div>

          {studioMode === 'diagram' ? (
            <select
              aria-label="Diagram style"
              value={style}
              disabled={loading}
              onChange={(e) => setStyle(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--card)] px-3.5 py-2.5 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--gold)] disabled:opacity-65"
            >
              {DIAGRAM_STYLES.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <select
                aria-label="Video language"
                value={videoLanguage}
                disabled={loading}
                onChange={(e) => setVideoLanguage(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--card)] px-3.5 py-2.5 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--gold)] disabled:opacity-65"
              >
                {VIDEO_LANGUAGES.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>

              <select
                aria-label="Number of scenes"
                value={sceneCount}
                disabled={loading}
                onChange={(e) => setSceneCount(Number(e.target.value))}
                className="min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--card)] px-3.5 py-2.5 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--gold)] disabled:opacity-65"
              >
                {[4, 5, 6, 7].map((n) => (
                  <option key={n} value={n}>
                    {n} animated scenes
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-[var(--acc)] px-5 py-3 text-base font-semibold text-[var(--on)] transition-colors hover:bg-[var(--acc-hover)] disabled:cursor-default disabled:opacity-80 whitespace-nowrap"
          >
            {loading
              ? studioMode === 'diagram'
                ? 'Drawing diagram…'
                : 'Building video…'
              : studioMode === 'diagram'
                ? 'Generate diagram'
                : 'Generate video'}
          </button>
        </form>

        {error && (
          <p role="status" className="text-sm font-medium text-[var(--no-ink)]">
            {error}
          </p>
        )}

        <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
          Runs instantly on your current API key using vector SVG graphics and animated canvas video export (.webm). Photorealistic image/Veo video models require a paid API key setup.
        </p>

        {/* Quick starter prompts */}
        <div className="space-y-2 border-t border-[var(--line)] pt-4">
          <p className="text-xs font-semibold text-[var(--ink-muted)]">
            Try a topic
          </p>
          <div className="flex flex-wrap gap-2">
            {QUICK_VISUAL_TOPICS.map((item) => (
              <button
                key={item}
                type="button"
                disabled={loading}
                onClick={() => handleGenerate(item)}
                className="min-h-9 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] hover:bg-[var(--card-subtle)] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        {/* Saved items list */}
        {(studioMode === 'diagram' ? savedDiagrams.length > 0 : savedVideos.length > 0) && (
          <div className="space-y-2.5 border-t border-[var(--line)] pt-4">
            <p className="text-xs font-semibold text-[var(--ink-muted)] tabular-nums">
              {studioMode === 'diagram'
                ? `Saved diagrams (${savedDiagrams.length})`
                : `Saved videos (${savedVideos.length})`}
            </p>
            <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--card)]">
              {studioMode === 'diagram'
                ? savedDiagrams.map((doc) => (
                    <li
                      key={doc.id}
                      className="flex items-center justify-between gap-3 px-4 py-3"
                    >
                      <button
                        type="button"
                        onClick={() => setActiveDiagram(doc)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-sm font-semibold text-[var(--ink)] hover:text-[var(--gold)]">
                          {doc.title}
                        </p>
                        <p className="text-xs text-[var(--ink-muted)]">{doc.style}</p>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteDiagram(doc.id)}
                        aria-label={`Delete ${doc.title}`}
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--ink-muted)] transition-colors hover:bg-[var(--no)] hover:text-[var(--no-ink)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))
                : savedVideos.map((doc) => (
                    <li
                      key={doc.id}
                      className="flex items-center justify-between gap-3 px-4 py-3"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveVideo(doc);
                          setElapsedSec(0);
                          spokenSceneRef.current = -1;
                          setPlaying(false);
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-sm font-semibold text-[var(--ink)] hover:text-[var(--gold)]">
                          {doc.title}
                        </p>
                        <p className="text-xs text-[var(--ink-muted)]">
                          {doc.scenes.length} scenes · {doc.language}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteVideo(doc.id)}
                        aria-label={`Delete ${doc.title}`}
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--ink-muted)] transition-colors hover:bg-[var(--no)] hover:text-[var(--no-ink)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
            </ul>
          </div>
        )}
      </section>

      {/* Right column: Live canvas / diagram preview */}
      <section className="lg:col-span-7" aria-label="Visual studio preview">
        <div className="flex min-h-[28rem] flex-col rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5 sm:p-7">
          {studioMode === 'diagram' ? (
            activeDiagram ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--line)] pb-4">
                  <div>
                    <h2 className="text-2xl font-semibold text-[var(--ink)]">
                      {activeDiagram.title}
                    </h2>
                    {activeDiagram.summary && (
                      <p className="mt-1 text-sm text-[var(--ink-muted)]">
                        {activeDiagram.summary}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onSaveDiagram(activeDiagram);
                        setSavedNotice(true);
                        setTimeout(() => setSavedNotice(false), 1800);
                      }}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] whitespace-nowrap shrink-0"
                    >
                      <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                      {savedNotice ? 'Saved' : 'Save'}
                    </button>
                    <DownloadMenu
                      label="Download"
                      variant="primary"
                      options={[
                        {
                          id: 'pdf',
                          label: 'Diagram (PDF)',
                          ext: '.pdf',
                          onSelect: () =>
                            downloadDiagramInFormat(
                              activeDiagram.title,
                              activeDiagram.title,
                              activeDiagram.summary,
                              activeDiagram.svg,
                              'pdf',
                            ),
                        },
                        {
                          id: 'png',
                          label: 'Photo (PNG)',
                          ext: '.png',
                          onSelect: () =>
                            downloadDiagramInFormat(
                              activeDiagram.title,
                              activeDiagram.title,
                              activeDiagram.summary,
                              activeDiagram.svg,
                              'png',
                            ),
                        },
                        {
                          id: 'jpg',
                          label: 'Photo (JPG)',
                          ext: '.jpg',
                          onSelect: () =>
                            downloadDiagramInFormat(
                              activeDiagram.title,
                              activeDiagram.title,
                              activeDiagram.summary,
                              activeDiagram.svg,
                              'jpg',
                            ),
                        },
                        {
                          id: 'webp',
                          label: 'Photo (WebP)',
                          ext: '.webp',
                          onSelect: () =>
                            downloadDiagramInFormat(
                              activeDiagram.title,
                              activeDiagram.title,
                              activeDiagram.summary,
                              activeDiagram.svg,
                              'webp',
                            ),
                        },
                        {
                          id: 'svg',
                          label: 'Vector (SVG)',
                          ext: '.svg',
                          onSelect: () =>
                            downloadDiagramInFormat(
                              activeDiagram.title,
                              activeDiagram.title,
                              activeDiagram.summary,
                              activeDiagram.svg,
                              'svg',
                            ),
                        },
                      ]}
                    />
                  </div>
                </div>

                <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[#f8f5ef]">
                  <img
                    src={svgDataUrl}
                    alt={activeDiagram.title}
                    className="h-auto w-full block"
                  />
                </div>
              </div>
            ) : (
              <div className="my-auto flex flex-col items-start py-8">
                <ImageIcon className="h-7 w-7 text-[var(--gold)]" aria-hidden="true" />
                <h2 className="mt-4 text-2xl font-semibold text-[var(--ink)] sm:text-3xl">
                  {loading ? 'Drawing your diagram…' : 'Your diagram will appear here'}
                </h2>
                <p className="mt-2 max-w-md text-sm leading-relaxed text-[var(--ink-muted)]">
                  Create crisp labeled flowcharts, mind maps, cycles, timelines, and science diagrams ready to download as PDF, SVG, PNG, JPG, or WebP.
                </p>
              </div>
            )
          ) : activeVideo ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--line)] pb-4">
                <div>
                  <h2 className="text-2xl font-semibold text-[var(--ink)]">
                    {activeVideo.title}
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                    {activeVideo.subtitle} · {totalDurationSec}s · {activeVideo.language}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onSaveVideo(activeVideo);
                      setSavedNotice(true);
                      setTimeout(() => setSavedNotice(false), 1800);
                    }}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] whitespace-nowrap shrink-0"
                  >
                    <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                    {savedNotice ? 'Saved' : 'Save'}
                  </button>
                  <DownloadMenu
                    label="Script"
                    options={(() => {
                      const base = slugifyFilename(activeVideo.title, 'explainer');
                      const scriptText = () => formatVideoScript(activeVideo);
                      const subtitle = `${activeVideo.subtitle} · ${totalDurationSec}s · ${activeVideo.language}`;
                      return [
                        {
                          id: 'pdf',
                          label: 'Script (PDF)',
                          ext: '.pdf',
                          onSelect: () => downloadPdf(`${base}-script.pdf`, activeVideo.title, subtitle, scriptText()),
                        },
                        {
                          id: 'png',
                          label: 'Script Photo (PNG)',
                          ext: '.png',
                          onSelect: () => downloadDocumentAsImage(`${base}-script.png`, activeVideo.title, subtitle, scriptText(), 'png'),
                        },
                        {
                          id: 'jpg',
                          label: 'Script Photo (JPG)',
                          ext: '.jpg',
                          onSelect: () => downloadDocumentAsImage(`${base}-script.jpg`, activeVideo.title, subtitle, scriptText(), 'jpg'),
                        },
                        {
                          id: 'webp',
                          label: 'Script Photo (WebP)',
                          ext: '.webp',
                          onSelect: () => downloadDocumentAsImage(`${base}-script.webp`, activeVideo.title, subtitle, scriptText(), 'webp'),
                        },
                        {
                          id: 'txt',
                          label: 'Script Text',
                          ext: '.txt',
                          onSelect: () => downloadTextFile(`${base}-script.txt`, scriptText()),
                        },
                      ];
                    })()}
                  />
                  <button
                    type="button"
                    disabled={recording}
                    onClick={handleExportWebm}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--acc)] px-3.5 py-1.5 text-xs font-semibold text-[var(--on)] transition-colors hover:bg-[var(--acc-hover)] disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    {recording ? 'Rendering .webm…' : 'Export .webm'}
                  </button>
                </div>
              </div>

              <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[#141933]">
                <canvas
                  ref={canvasRef}
                  width={1280}
                  height={720}
                  className="aspect-video w-full block"
                />
              </div>

              {/* Player controls */}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={recording}
                  onClick={() => {
                    if (elapsedSec >= totalDurationSec) {
                      setElapsedSec(0);
                      spokenSceneRef.current = -1;
                    }
                    setPlaying((prev) => {
                      if (prev && typeof window !== 'undefined' && 'speechSynthesis' in window) {
                        window.speechSynthesis.cancel();
                      }
                      return !prev;
                    });
                  }}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--card-subtle)] px-4 py-2 text-sm font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {playing ? (
                    <Pause className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Play className="h-4 w-4" aria-hidden="true" />
                  )}
                  {playing ? 'Pause' : 'Play'}
                </button>

                <button
                  type="button"
                  disabled={recording}
                  onClick={() => {
                    setElapsedSec(0);
                    spokenSceneRef.current = -1;
                    setPlaying(true);
                  }}
                  aria-label="Restart video"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--card)] text-[var(--ink)] transition-colors hover:border-[var(--gold)] disabled:opacity-50"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setVoiceOn((prev) => {
                      if (prev && typeof window !== 'undefined' && 'speechSynthesis' in window) {
                        window.speechSynthesis.cancel();
                      }
                      return !prev;
                    });
                  }}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--card)] px-3 py-2 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] whitespace-nowrap shrink-0"
                >
                  {voiceOn ? (
                    <Volume2 className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <VolumeX className="h-4 w-4" aria-hidden="true" />
                  )}
                  {voiceOn ? 'Voice on' : 'Voice off'}
                </button>

                <input
                  type="range"
                  aria-label="Video timeline"
                  min={0}
                  max={Math.max(1, totalDurationSec)}
                  step={0.1}
                  value={Math.min(elapsedSec, totalDurationSec)}
                  disabled={recording}
                  onChange={(e) => {
                    setElapsedSec(Number(e.target.value));
                    spokenSceneRef.current = -1;
                  }}
                  className="min-w-[8rem] flex-1 accent-[var(--gold)]"
                />

                <span className="text-xs font-semibold text-[var(--ink-muted)] tabular-nums">
                  {Math.floor(elapsedSec)}s / {totalDurationSec}s
                </span>
              </div>
            </div>
          ) : (
            <div className="my-auto flex flex-col items-start py-8">
              <Film className="h-7 w-7 text-[var(--gold)]" aria-hidden="true" />
              <h2 className="mt-4 text-2xl font-semibold text-[var(--ink)] sm:text-3xl">
                {loading
                  ? 'Building your explainer video…'
                  : 'Your video will play here'}
              </h2>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-[var(--ink-muted)]">
                Enter any topic to generate an animated, narrated explainer video you can watch instantly, toggle voiceover on, and download as a real .webm video file.
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
