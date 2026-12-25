import type { ChangeEvent } from 'react';
import { Camera, ImagePlus, Smartphone, Trash2, X } from 'lucide-react';
import type { NotePhoto } from '../types';

interface PhotoControlsProps {
  photos: NotePhoto[];
  maxPhotos: number;
  disabled?: boolean;
  cameraOpen: boolean;
  onOpenCamera: () => void;
  onSelectFiles: (files: FileList | null) => void;
  onRemovePhoto: (id: string) => void;
  onClearPhotos: () => void;
}

export function PhotoControls({
  photos,
  maxPhotos,
  disabled,
  cameraOpen,
  onOpenCamera,
  onSelectFiles,
  onRemovePhoto,
  onClearPhotos,
}: PhotoControlsProps) {
  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    onSelectFiles(event.target.files);
    event.target.value = '';
  }

  const atLimit = photos.length >= maxPhotos;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <button
          type="button"
          onClick={onOpenCamera}
          disabled={disabled || atLimit || cameraOpen}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--card)] px-3 py-2.5 text-sm font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] hover:bg-[var(--card-subtle)] disabled:cursor-default disabled:opacity-55 whitespace-nowrap shrink-0"
        >
          <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
          Open camera
        </button>

        <label
          className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--card)] px-3 py-2.5 text-sm font-semibold text-[var(--ink)] transition-colors whitespace-nowrap shrink-0 ${
            disabled || atLimit
              ? 'cursor-default opacity-55'
              : 'cursor-pointer hover:border-[var(--gold)] hover:bg-[var(--card-subtle)]'
          }`}
        >
          <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
          Take photo
          <input
            type="file"
            accept="image/*"
            capture="environment"
            disabled={disabled || atLimit}
            onChange={handleFileChange}
            className="sr-only"
          />
        </label>

        <label
          className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--card)] px-3 py-2.5 text-sm font-semibold text-[var(--ink)] transition-colors whitespace-nowrap shrink-0 ${
            disabled || atLimit
              ? 'cursor-default opacity-55'
              : 'cursor-pointer hover:border-[var(--gold)] hover:bg-[var(--card-subtle)]'
          }`}
        >
          <ImagePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
          Choose photos
          <input
            type="file"
            accept="image/*"
            multiple
            disabled={disabled || atLimit}
            onChange={handleFileChange}
            className="sr-only"
          />
        </label>
      </div>

      {photos.length > 0 && (
        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between text-xs text-[var(--ink-muted)]">
            <span className="tabular-nums">
              {photos.length} of {maxPhotos} photos attached
            </span>
            <button
              type="button"
              onClick={onClearPhotos}
              disabled={disabled}
              className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Remove photos
            </button>
          </div>
          <div className="flex flex-wrap gap-2.5">
            {photos.map((photo, index) => (
              <div
                key={photo.id}
                className="group relative h-20 w-20 overflow-hidden rounded-xl border border-[var(--gold)] bg-[var(--card-subtle)]"
              >
                <img
                  src={photo.dataUrl}
                  alt={`Note photo ${index + 1}`}
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => onRemovePhoto(photo.id)}
                  disabled={disabled}
                  aria-label={`Remove photo ${index + 1}`}
                  className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--ink)]/85 text-[var(--card)] transition-opacity hover:bg-[var(--ink)] focus-visible:opacity-100 disabled:opacity-40"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
