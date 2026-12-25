import { useEffect, useRef, useState } from 'react';
import {
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Send,
  Square,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { DownloadMenu } from './DownloadMenu';
import {
  downloadDocumentAsImage,
  downloadPdf,
  downloadTextFile,
  formatTutorTranscript,
} from '../utils/download';
import {
  GaplessPcmPlayer,
  computeRmsLevel,
  downsampleTo16k,
  float32ToPcm16Base64,
} from '../utils/liveAudio';
import type { AiQualityMode, TutorMessage } from '../types';

interface StudyTutorProps {
  quality: AiQualityMode;
  notesContext: string;
  language?: string;
}

type TutorVoice = 'Zephyr' | 'Kore' | 'Puck' | 'Charon';
type LiveState = 'idle' | 'connecting' | 'listening' | 'speaking';

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

const VOICE_OPTIONS: Array<{ id: TutorVoice; label: string }> = [
  { id: 'Zephyr', label: 'Zephyr (Warm)' },
  { id: 'Kore', label: 'Kore (Clear)' },
  { id: 'Puck', label: 'Puck (Lively)' },
  { id: 'Charon', label: 'Charon (Calm)' },
];

const QUICK_PROMPTS = [
  'Explain this simply',
  'Give me a real-life example',
  'Share a memory trick',
  'Quiz me on 3 quick questions',
];

const VOICE_STORAGE_KEY = 'notes-to-quiz-tutor-voice';

function makeId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function loadSavedVoice(): TutorVoice {
  try {
    const saved = localStorage.getItem(VOICE_STORAGE_KEY);
    if (saved === 'Zephyr' || saved === 'Kore' || saved === 'Puck' || saved === 'Charon') {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return 'Zephyr';
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function mapLanguageToSpeechTag(language?: string): string {
  const lower = (language || '').toLowerCase();
  if (lower.includes('hindi') || lower.includes('hinglish')) return 'hi-IN';
  if (lower.includes('tamil')) return 'ta-IN';
  if (lower.includes('telugu')) return 'te-IN';
  if (lower.includes('bengali')) return 'bn-IN';
  if (lower.includes('marathi')) return 'mr-IN';
  if (lower.includes('gujarati')) return 'gu-IN';
  if (lower.includes('kannada')) return 'kn-IN';
  if (lower.includes('malayalam')) return 'ml-IN';
  if (lower.includes('punjabi')) return 'pa-IN';
  if (lower.includes('spanish')) return 'es-ES';
  if (lower.includes('french')) return 'fr-FR';
  return 'en-IN';
}

export function StudyTutor({
  quality,
  notesContext,
  language = '',
}: StudyTutorProps) {
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [input, setInput] = useState('');
  const [useNotes, setUseNotes] = useState(true);
  const [voice, setVoice] = useState<TutorVoice>(loadSavedVoice);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState('');

  // Live two-way voice state (gemini-4-live)
  const [liveState, setLiveState] = useState<LiveState>('idle');
  const [micMuted, setMicMuted] = useState(false);
  const [liveUserCaption, setLiveUserCaption] = useState('');
  const [liveAiCaption, setLiveAiCaption] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);

  // Quick dictation & message read-aloud state
  const [dictating, setDictating] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [loadingSpeechId, setLoadingSpeechId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const playerRef = useRef<GaplessPcmPlayer | null>(null);
  const rafRef = useRef<number | null>(null);
  const micLevelRef = useRef(0);
  const micMutedRef = useRef(false);
  const liveStateRef = useRef<LiveState>('idle');
  const liveUserBufRef = useRef('');
  const liveAiBufRef = useRef('');
  const liveUserMsgIdRef = useRef<string | null>(null);
  const liveAiMsgIdRef = useRef<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const speakAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    micMutedRef.current = micMuted;
  }, [micMuted]);

  useEffect(() => {
    liveStateRef.current = liveState;
  }, [liveState]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, liveUserCaption, liveAiCaption]);

  function stopPlayback() {
    speakAbortRef.current?.abort();
    speakAbortRef.current = null;
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.src = '';
      audioElRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMsgId(null);
    setLoadingSpeechId(null);
  }

  function stopDictation() {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
    }
    setDictating(false);
  }

  function teardownLiveCall(sendCloseFrame = true) {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (wsRef.current) {
      const sock = wsRef.current;
      wsRef.current = null;
      if (sendCloseFrame && sock.readyState === WebSocket.OPEN) {
        try {
          sock.send(JSON.stringify({ type: 'close' }));
        } catch {
          // Ignore send failure
        }
      }
      try {
        sock.close();
      } catch {
        // Ignore close errors
      }
    }
    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore disconnect error
      }
      processorRef.current = null;
    }
    if (inputCtxRef.current && inputCtxRef.current.state !== 'closed') {
      void inputCtxRef.current.close();
    }
    inputCtxRef.current = null;
    if (micStreamRef.current) {
      for (const track of micStreamRef.current.getTracks()) {
        track.stop();
      }
      micStreamRef.current = null;
    }
    if (playerRef.current) {
      playerRef.current.dispose();
      playerRef.current = null;
    }
    micLevelRef.current = 0;
    liveUserBufRef.current = '';
    liveAiBufRef.current = '';
    liveUserMsgIdRef.current = null;
    liveAiMsgIdRef.current = null;
    setAudioLevel(0);
    setLiveUserCaption('');
    setLiveAiCaption('');
    setMicMuted(false);
    setLiveState('idle');
  }

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      stopPlayback();
      stopDictation();
      teardownLiveCall(true);
    };
  }, []);

  function handleVoiceChange(next: TutorVoice) {
    setVoice(next);
    try {
      localStorage.setItem(VOICE_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  }

  function speakWithBrowserFallback(text: string, msgId: string) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setSpeakingMsgId(null);
      return;
    }
    const clean = text.replace(/[*#_`~]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = mapLanguageToSpeechTag(language);
    utter.rate = 1.04;
    utter.onend = () => setSpeakingMsgId((prev) => (prev === msgId ? null : prev));
    utter.onerror = () => setSpeakingMsgId((prev) => (prev === msgId ? null : prev));
    setSpeakingMsgId(msgId);
    window.speechSynthesis.speak(utter);
  }

  async function speakMessage(msgId: string, text: string) {
    if (speakingMsgId === msgId || loadingSpeechId === msgId) {
      stopPlayback();
      return;
    }
    stopPlayback();

    const clean = text.replace(/[*#_`~]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1200);
    if (!clean) return;

    setLoadingSpeechId(msgId);
    const controller = new AbortController();
    speakAbortRef.current = controller;

    try {
      const response = await fetch('/api/tutor/speak', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
        },
        signal: controller.signal,
        body: JSON.stringify({ text: clean, voice }),
      });

      if (!response.ok) {
        setLoadingSpeechId(null);
        speakWithBrowserFallback(clean, msgId);
        return;
      }

      const data = (await response.json().catch(() => ({}))) as {
        audioBase64?: string;
        mimeType?: string;
      };
      if (!data.audioBase64) {
        setLoadingSpeechId(null);
        speakWithBrowserFallback(clean, msgId);
        return;
      }

      const binary = atob(data.audioBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: data.mimeType || 'audio/wav' });
      const url = URL.createObjectURL(blob);
      audioUrlRef.current = url;

      const audio = new Audio(url);
      audioElRef.current = audio;
      audio.onended = () => stopPlayback();
      audio.onerror = () => {
        stopPlayback();
        speakWithBrowserFallback(clean, msgId);
      };

      setLoadingSpeechId(null);
      setSpeakingMsgId(msgId);
      await audio.play();
    } catch {
      if (!controller.signal.aborted) {
        setLoadingSpeechId(null);
        speakWithBrowserFallback(clean, msgId);
      }
    }
  }

  function startLevelMeter() {
    const tick = () => {
      if (liveStateRef.current === 'idle') return;
      const aiLvl = playerRef.current?.getOutputLevel() ?? 0;
      const micLvl = micMutedRef.current ? 0 : micLevelRef.current;
      const isPlaying = playerRef.current?.isPlaying() ?? false;
      setAudioLevel(isPlaying ? aiLvl : micLvl);
      if (liveStateRef.current !== 'connecting') {
        setLiveState(isPlaying ? 'speaking' : 'listening');
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }

  function appendOrUpdateLiveMessage(
    role: 'user' | 'assistant',
    chunkText: string,
    idRef: { current: string | null },
    bufRef: { current: string },
    setCaption: (text: string) => void,
  ) {
    const nextText = (bufRef.current + chunkText).replace(/\s+/g, ' ').trimStart();
    bufRef.current = nextText;
    setCaption(nextText);

    if (!idRef.current) {
      const id = makeId();
      idRef.current = id;
      setMessages((prev) => [...prev, { id, role, text: nextText }]);
    } else {
      const targetId = idRef.current;
      setMessages((prev) =>
        prev.map((m) => (m.id === targetId ? { ...m, text: nextText } : m)),
      );
    }
  }

  async function startLiveCall() {
    if (liveState !== 'idle') {
      teardownLiveCall(true);
      return;
    }

    stopPlayback();
    stopDictation();
    abortRef.current?.abort();
    setStreaming(false);
    setError('');
    setLiveState('connecting');
    setMicMuted(false);

    if (!navigator.mediaDevices?.getUserMedia) {
      setLiveState('idle');
      setError('Microphone access is not available in this browser. Try typing or using quick dictation.');
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch {
      setLiveState('idle');
      setError('Please allow microphone permission so you can talk directly with the AI tutor.');
      return;
    }

    micStreamRef.current = stream;
    playerRef.current = new GaplessPcmPlayer();

    const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${wsProto}//${window.location.host}/api/tutor/live`);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'setup',
          voice,
          language,
          notes: useNotes && notesContext.trim() ? notesContext.trim() : '',
          history: messages.slice(-6).map((m) => ({ role: m.role, text: m.text })),
        }),
      );
    };

    ws.onmessage = (event) => {
      let msg: {
        type?: string;
        data?: string;
        text?: string;
        message?: string;
      };
      try {
        msg = JSON.parse(event.data as string);
      } catch {
        return;
      }

      if (msg.type === 'ready') {
        setLiveState('listening');
        try {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext })
              .webkitAudioContext;
          const inputCtx = new AudioCtx({ sampleRate: 16000 });
          inputCtxRef.current = inputCtx;
          if (inputCtx.state === 'suspended') {
            void inputCtx.resume();
          }

          const source = inputCtx.createMediaStreamSource(stream);
          const processor = inputCtx.createScriptProcessor(2048, 1, 1);
          processorRef.current = processor;

          processor.onaudioprocess = (e) => {
            if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
            if (micMutedRef.current) {
              micLevelRef.current = 0;
              return;
            }
            const raw = e.inputBuffer.getChannelData(0);
            const pcm16k = downsampleTo16k(raw, inputCtx.sampleRate);
            micLevelRef.current = computeRmsLevel(pcm16k);
            wsRef.current.send(
              JSON.stringify({
                type: 'audio',
                data: float32ToPcm16Base64(pcm16k),
              }),
            );
          };

          source.connect(processor);
          processor.connect(inputCtx.destination);
          startLevelMeter();
        } catch {
          setError('Could not start microphone streaming. Try refreshing the page.');
          teardownLiveCall(true);
        }
        return;
      }

      if (msg.type === 'audio' && msg.data) {
        playerRef.current?.enqueue(msg.data);
        setLiveState('speaking');
        return;
      }

      if (msg.type === 'inputTranscript' && msg.text) {
        // New user speech starts a fresh turn if AI already answered
        if (liveAiMsgIdRef.current) {
          liveAiBufRef.current = '';
          liveAiMsgIdRef.current = null;
        }
        appendOrUpdateLiveMessage(
          'user',
          msg.text,
          liveUserMsgIdRef,
          liveUserBufRef,
          setLiveUserCaption,
        );
        return;
      }

      if (msg.type === 'outputTranscript' && msg.text) {
        if (liveUserMsgIdRef.current) {
          liveUserBufRef.current = '';
          liveUserMsgIdRef.current = null;
        }
        appendOrUpdateLiveMessage(
          'assistant',
          msg.text,
          liveAiMsgIdRef,
          liveAiBufRef,
          setLiveAiCaption,
        );
        return;
      }

      if (msg.type === 'interrupted') {
        playerRef.current?.stopAll();
        liveAiBufRef.current = '';
        liveAiMsgIdRef.current = null;
        setLiveAiCaption('');
        setLiveState('listening');
        return;
      }

      if (msg.type === 'turnComplete') {
        liveUserBufRef.current = '';
        liveUserMsgIdRef.current = null;
        liveAiBufRef.current = '';
        liveAiMsgIdRef.current = null;
        return;
      }

      if (msg.type === 'error') {
        setError(msg.message || 'Live voice session ended unexpectedly.');
        teardownLiveCall(false);
        return;
      }

      if (msg.type === 'closed') {
        teardownLiveCall(false);
      }
    };

    ws.onerror = () => {
      setError('Could not connect to live voice right now. You can still use voice dictation or fast chat.');
      teardownLiveCall(false);
    };

    ws.onclose = () => {
      if (wsRef.current === ws) {
        teardownLiveCall(false);
      }
    };
  }

  function handleInterruptLive() {
    playerRef.current?.stopAll();
    setLiveState('listening');
  }

  function toggleDictation() {
    if (dictating) {
      stopDictation();
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError('Quick voice dictation is not supported in this browser. Try Talk Live instead.');
      return;
    }

    stopPlayback();
    setError('');
    const recognition = new Ctor();
    recognition.lang = mapLanguageToSpeechTag(language);
    recognition.interimResults = true;
    recognition.continuous = false;

    let finalText = '';
    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const part = res[0]?.transcript || '';
        if (res.isFinal) {
          finalText += part + ' ';
        } else {
          interim += part;
        }
      }
      setInput((finalText + interim).trim());
    };

    recognition.onerror = () => {
      setDictating(false);
      recognitionRef.current = null;
    };

    recognition.onend = () => {
      setDictating(false);
      recognitionRef.current = null;
      const spoken = finalText.trim();
      if (spoken) {
        void sendMessage(spoken, true);
      }
    };

    recognitionRef.current = recognition;
    setDictating(true);
    try {
      recognition.start();
    } catch {
      setDictating(false);
      recognitionRef.current = null;
    }
  }

  async function sendMessage(rawText?: string, forceSpoken = false) {
    const text = (rawText ?? input).trim();
    if (!text) return;

    // If a live voice call is active, send typed text directly into the live conversation
    if (liveState !== 'idle' && wsRef.current?.readyState === WebSocket.OPEN) {
      const userMessage: TutorMessage = { id: makeId(), role: 'user', text };
      setMessages((prev) => [...prev, userMessage]);
      setLiveUserCaption(text);
      setInput('');
      wsRef.current.send(JSON.stringify({ type: 'text', text }));
      return;
    }

    if (streaming) return;
    stopPlayback();

    const userMessage: TutorMessage = {
      id: makeId(),
      role: 'user',
      text,
    };
    const assistantId = makeId();
    const nextHistory = [...messages, userMessage];

    setInput('');
    setError('');
    setStreaming(true);
    setMessages([
      ...nextHistory,
      { id: assistantId, role: 'assistant', text: '' },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;

    const shouldSpeak = forceSpoken || autoSpeak;

    try {
      const response = await fetch('/api/tutor/chat', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
        },
        signal: controller.signal,
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
          notes: useNotes && notesContext.trim() ? notesContext.trim() : '',
          quality,
          language,
          spoken: shouldSpeak,
        }),
      });

      if (!response.ok || !response.body) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        setMessages(nextHistory);
        setError(data.error || 'Could not reach the study tutor right now.');
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let reply = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const jsonStr = trimmed.slice(5).trim();
          if (!jsonStr) continue;
          try {
            const event = JSON.parse(jsonStr) as { text?: string; error?: string };
            if (event.error) {
              setError(event.error);
              break;
            }
            if (event.text) {
              reply += event.text;
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, text: reply } : m)),
              );
            }
          } catch {
            // Skip malformed SSE chunk
          }
        }
      }

      if (shouldSpeak && reply.trim() && !controller.signal.aborted) {
        void speakMessage(assistantId, reply);
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(
          err instanceof Error && err.message
            ? err.message
            : 'Could not reach the study tutor right now.',
        );
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setStreaming(false);
    }
  }

  function handleStop() {
    abortRef.current?.abort();
    setStreaming(false);
  }

  const hasNotes = notesContext.trim().length >= 20;
  const inLiveCall = liveState !== 'idle';
  const ringScale = 1 + audioLevel * 0.38;

  return (
    <section
      aria-label="AI Study Tutor"
      className="mx-auto flex min-h-[36rem] max-w-4xl flex-col rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5 sm:p-7"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)] sm:text-3xl">
            AI Study Tutor
          </h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Talk directly with your voice or type — instant, clear answers in any language.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={startLiveCall}
            className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
              inLiveCall
                ? 'border border-[var(--no-border)] bg-[var(--no)] text-[var(--no-ink)] hover:opacity-90'
                : 'bg-[var(--acc)] text-[var(--on)] hover:bg-[var(--acc-hover)]'
            }`}
          >
            {inLiveCall ? (
              <>
                <PhoneOff className="h-4 w-4" aria-hidden="true" />
                End Call
              </>
            ) : (
              <>
                <Phone className="h-4 w-4" aria-hidden="true" />
                Talk Live
              </>
            )}
          </button>

          <select
            aria-label="Tutor voice"
            value={voice}
            onChange={(e) => handleVoiceChange(e.target.value as TutorVoice)}
            className="min-h-10 rounded-xl border border-[var(--line)] bg-[var(--card-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] focus:border-[var(--gold)] focus:outline-none"
          >
            {VOICE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              const next = !autoSpeak;
              setAutoSpeak(next);
              if (!next) stopPlayback();
            }}
            aria-pressed={autoSpeak}
            title="Automatically speak answers aloud"
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              autoSpeak
                ? 'border-[var(--gold)] bg-[var(--card-subtle)] text-[var(--ink)]'
                : 'border-[var(--line)] bg-[var(--card)] text-[var(--ink-muted)] hover:border-[var(--gold)] hover:text-[var(--ink)]'
            }`}
          >
            {autoSpeak ? (
              <Volume2 className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Auto-speak
          </button>

          {hasNotes && (
            <label className="inline-flex cursor-pointer items-center gap-2 px-1 text-xs font-semibold text-[var(--ink-muted)]">
              <input
                type="checkbox"
                checked={useNotes}
                onChange={(e) => setUseNotes(e.target.checked)}
                className="h-4 w-4 accent-[var(--gold)]"
              />
              Use my notes
            </label>
          )}

          {messages.length > 0 && (
            <>
              <DownloadMenu
                label="Download"
                disabled={streaming}
                options={(() => {
                  const transcript = () => formatTutorTranscript(messages);
                  const subtitle = `${messages.length} messages · ${new Date().toLocaleDateString()}`;
                  return [
                    {
                      id: 'pdf',
                      label: 'Chat Notes (PDF)',
                      ext: '.pdf',
                      onSelect: () =>
                        downloadPdf('ai-tutor-notes.pdf', 'AI Study Tutor Notes', subtitle, transcript()),
                    },
                    {
                      id: 'png',
                      label: 'Photo (PNG)',
                      ext: '.png',
                      onSelect: () =>
                        downloadDocumentAsImage('ai-tutor-notes.png', 'AI Study Tutor Notes', subtitle, transcript(), 'png'),
                    },
                    {
                      id: 'jpg',
                      label: 'Photo (JPG)',
                      ext: '.jpg',
                      onSelect: () =>
                        downloadDocumentAsImage('ai-tutor-notes.jpg', 'AI Study Tutor Notes', subtitle, transcript(), 'jpg'),
                    },
                    {
                      id: 'webp',
                      label: 'Photo (WebP)',
                      ext: '.webp',
                      onSelect: () =>
                        downloadDocumentAsImage('ai-tutor-notes.webp', 'AI Study Tutor Notes', subtitle, transcript(), 'webp'),
                    },
                    {
                      id: 'txt',
                      label: 'Plain Text',
                      ext: '.txt',
                      onSelect: () => downloadTextFile('ai-tutor-notes.txt', transcript()),
                    },
                  ];
                })()}
              />
              <button
                type="button"
                onClick={() => {
                  abortRef.current?.abort();
                  stopPlayback();
                  setMessages([]);
                  setError('');
                  setStreaming(false);
                }}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-xs font-semibold text-[var(--ink-muted)] transition-colors hover:border-[var(--gold)] hover:text-[var(--ink)] whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Clear
              </button>
            </>
          )}
        </div>
      </div>

      {/* Live two-way voice conversation stage */}
      {inLiveCall && (
        <div
          role="region"
          aria-label="Live voice call"
          className="mt-4 rounded-2xl border border-[var(--gold)] bg-[var(--card-subtle)] p-5"
        >
          <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
            <div className="relative flex h-16 w-16 shrink-0 items-center justify-center">
              <span
                className="absolute inset-0 rounded-full border-2 border-[var(--gold)]/40 transition-transform duration-75"
                style={{ transform: `scale(${ringScale})` }}
                aria-hidden="true"
              />
              <span className="relative flex h-12 w-12 items-center justify-center rounded-full bg-[var(--acc)] text-[var(--on)]">
                {micMuted ? (
                  <MicOff className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <Mic className="h-5 w-5" aria-hidden="true" />
                )}
              </span>
            </div>

            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-[var(--gold)]">
                {liveState === 'connecting'
                  ? 'Connecting to live voice…'
                  : liveState === 'speaking'
                    ? `${voice} is speaking…`
                    : micMuted
                      ? 'Microphone muted'
                      : 'Listening — speak naturally anytime'}
              </p>
              <p className="mt-1 line-clamp-2 text-sm text-[var(--ink)]">
                {liveState === 'speaking' && liveAiCaption
                  ? liveAiCaption
                  : liveUserCaption || 'Ask any doubt out loud, interrupt anytime, or type below.'}
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-center gap-2">
              {liveState === 'speaking' && (
                <button
                  type="button"
                  onClick={handleInterruptLive}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--card)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] whitespace-nowrap shrink-0"
                >
                  <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  Interrupt
                </button>
              )}
              <button
                type="button"
                onClick={() => setMicMuted((prev) => !prev)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--card)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] whitespace-nowrap shrink-0"
              >
                {micMuted ? (
                  <>
                    <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                    Unmute
                  </>
                ) : (
                  <>
                    <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
                    Mute
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => teardownLiveCall(true)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--no-border)] bg-[var(--no)] px-3.5 py-2 text-xs font-semibold text-[var(--no-ink)] transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
              >
                <PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />
                End
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Chat transcript */}
      <div className="flex-1 space-y-4 overflow-y-auto py-5">
        {messages.length === 0 ? (
          <div className="space-y-5 py-6">
            <div className="flex items-start gap-3">
              <MessageSquare
                className="mt-1 h-5 w-5 shrink-0 text-[var(--gold)]"
                aria-hidden="true"
              />
              <div>
                <p className="text-base font-semibold text-[var(--ink)]">
                  Tap Talk Live for a real voice conversation, or ask below.
                </p>
                <p className="mt-1 text-sm text-[var(--ink-muted)]">
                  {hasNotes
                    ? 'Your Workspace notes are linked — talk through tough concepts, get instant examples, or ask me to quiz you.'
                    : 'Ask about any exam topic, concept, formula, or language. You can also tap the mic button to speak your question.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => sendMessage(prompt)}
                  className="min-h-10 rounded-xl border border-[var(--line)] bg-[var(--card-subtle)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] whitespace-nowrap shrink-0"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isSpeaking = speakingMsgId === msg.id;
            const isLoadingAudio = loadingSpeechId === msg.id;
            return (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed sm:text-[15px] ${
                    msg.role === 'user'
                      ? 'bg-[var(--acc)] text-[var(--on)] whitespace-pre-wrap'
                      : 'border border-[var(--line)] bg-[var(--card-subtle)] text-[var(--ink)]'
                  }`}
                >
                  <div className="whitespace-pre-wrap">
                    {msg.text || (streaming && msg.role === 'assistant' ? 'Thinking…' : '')}
                  </div>
                  {msg.role === 'assistant' && msg.text.trim().length > 0 && (
                    <div className="mt-2 flex items-center gap-2 border-t border-[var(--line)]/60 pt-2">
                      <button
                        type="button"
                        onClick={() => speakMessage(msg.id, msg.text)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
                      >
                        {isSpeaking ? (
                          <>
                            <Square className="h-3 w-3 fill-current text-[var(--gold)]" aria-hidden="true" />
                            Stop
                          </>
                        ) : (
                          <>
                            <Volume2 className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
                            {isLoadingAudio ? 'Loading voice…' : 'Listen'}
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {error && (
        <p role="status" className="mb-3 text-sm font-medium text-[var(--no-ink)]">
          {error}
        </p>
      )}

      {/* Message + Voice dictation composer */}
      <form
        className="flex items-end gap-2.5 border-t border-[var(--line)] pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage();
        }}
      >
        {!inLiveCall && (
          <button
            type="button"
            onClick={toggleDictation}
            aria-label={dictating ? 'Stop voice dictation' : 'Speak your question'}
            title={dictating ? 'Stop listening' : 'Speak your question'}
            className={`inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border transition-colors ${
              dictating
                ? 'border-[var(--no-border)] bg-[var(--no)] text-[var(--no-ink)]'
                : 'border-[var(--line)] bg-[var(--card-subtle)] text-[var(--ink)] hover:border-[var(--gold)]'
            }`}
          >
            {dictating ? (
              <MicOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Mic className="h-4 w-4 text-[var(--gold)]" aria-hidden="true" />
            )}
          </button>
        )}

        <textarea
          rows={2}
          value={input}
          disabled={streaming}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void sendMessage();
            }
          }}
          placeholder={
            inLiveCall
              ? 'Type a term, formula, or follow-up during the live call…'
              : dictating
                ? 'Listening… speak your question clearly'
                : 'Ask any question or tap the mic to talk…'
          }
          className="min-h-12 flex-1 resize-none rounded-xl border border-[var(--line)] bg-[var(--card)] px-4 py-2.5 text-[15px] text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 focus:border-[var(--gold)] focus:outline-none disabled:opacity-70"
        />

        {streaming && !inLiveCall ? (
          <button
            type="button"
            onClick={handleStop}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--card)] px-4 py-2.5 text-sm font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] whitespace-nowrap shrink-0"
          >
            <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            Stop
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim()}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[var(--acc)] px-5 py-2.5 text-sm font-semibold text-[var(--on)] transition-colors hover:bg-[var(--acc-hover)] disabled:cursor-default disabled:opacity-55 whitespace-nowrap shrink-0"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            {inLiveCall ? 'Send' : 'Ask'}
          </button>
        )}
      </form>
    </section>
  );
}
