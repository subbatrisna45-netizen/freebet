import { useEffect, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';

interface CameraCaptureProps {
  onCapture: (blob: Blob) => void;
  onClose: () => void;
  onError: (message: string) => void;
}

export function CameraCapture({ onCapture, onClose, onError }: CameraCaptureProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;

    async function startCamera() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        onError(
          'The live camera isn’t available here. Try this app in your phone’s browser, or use Choose photos.',
        );
        onClose();
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      } catch {
        onError(
          'The live camera isn’t available here. Try this app in your phone’s browser, or use Choose photos.',
        );
        onClose();
      }
    }

    startCamera();

    return () => {
      active = false;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, [onClose, onError]);

  function handleSnap() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (blob) {
          onCapture(blob);
        }
      },
      'image/jpeg',
      0.9,
    );
  }

  return (
    <div className="rounded-xl border border-[var(--line)] bg-[var(--card-subtle)] p-3">
      <div className="relative overflow-hidden rounded-lg bg-[var(--ink)]">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          onLoadedMetadata={() => setReady(true)}
          className="aspect-[4/3] w-full object-cover"
        />
        {!ready && (
          <div className="absolute inset-0 flex items-center justify-center bg-[var(--ink)]/80 text-sm text-[var(--card)]">
            Starting camera…
          </div>
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleSnap}
          disabled={!ready}
          className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-[var(--acc)] px-4 py-2 text-sm font-semibold text-[var(--on)] transition-colors hover:bg-[var(--acc-hover)] disabled:cursor-default disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          <Camera className="h-4 w-4" aria-hidden="true" />
          Capture
        </button>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--card)] px-4 py-2 text-sm font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--card-subtle)] whitespace-nowrap shrink-0"
        >
          <X className="h-4 w-4" aria-hidden="true" />
          Close camera
        </button>
      </div>
    </div>
  );
}
