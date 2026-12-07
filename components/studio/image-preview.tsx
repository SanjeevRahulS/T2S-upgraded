'use client'

import { useId, useState } from 'react'
import { RefreshCw, X } from 'lucide-react'
import { ACCEPTED_IMAGE_TYPES } from '@/lib/api'
import { formatBytes } from '@/lib/model-utils'
import { validateImage } from './upload-dropzone'

interface ImagePreviewProps {
  file: File
  previewUrl: string
  disabled?: boolean
  onReplace: (file: File) => void
  onRemove: () => void
}

export function ImagePreview({ file, previewUrl, disabled, onReplace, onRemove }: ImagePreviewProps) {
  const replaceId = useId()
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null)
  const [error, setError] = useState<string | null>(null)

  return (
    <div className="flex flex-col gap-3">
      <figure className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="bg-grid relative flex aspect-[4/3] items-center justify-center bg-background/60 p-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- local blob URL preview */}
          <img
            src={previewUrl}
            alt={`Uploaded object: ${file.name}`}
            className="max-h-full max-w-full rounded-lg object-contain"
            onLoad={(event) =>
              setDimensions({
                width: event.currentTarget.naturalWidth,
                height: event.currentTarget.naturalHeight,
              })
            }
          />
        </div>
        <figcaption className="flex items-center justify-between gap-3 border-t border-border px-4 py-3">
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-medium text-foreground">{file.name}</span>
            <span className="font-mono text-xs text-muted-foreground">
              {formatBytes(file.size)}
              {dimensions && ` · ${dimensions.width}×${dimensions.height}px`}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <label
              htmlFor={replaceId}
              aria-disabled={disabled}
              className="flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-within:ring-2 focus-within:ring-ring aria-disabled:pointer-events-none aria-disabled:opacity-50"
            >
              <input
                id={replaceId}
                type="file"
                accept={ACCEPTED_IMAGE_TYPES.join(',')}
                className="sr-only"
                disabled={disabled}
                onChange={(event) => {
                  const next = event.target.files?.[0]
                  event.target.value = ''
                  if (!next) return
                  const validationError = validateImage(next)
                  setError(validationError)
                  if (!validationError) {
                    setDimensions(null)
                    onReplace(next)
                  }
                }}
              />
              <RefreshCw className="size-3.5" aria-hidden="true" />
              Replace
            </label>
            <button
              type="button"
              onClick={onRemove}
              disabled={disabled}
              aria-label="Remove image"
              className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring outline-none disabled:pointer-events-none disabled:opacity-50"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        </figcaption>
      </figure>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
