'use client'

import { useEffect, useId, useMemo, useState } from 'react'
import { ImageUp, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ACCEPTED_IMAGE_EXTENSIONS, ACCEPTED_IMAGE_TYPES, VIEW_NAMES, type ViewName } from '@/lib/api'
import { validateImage } from './upload-dropzone'

export type ViewFiles = Partial<Record<ViewName, File>>

const VIEW_LABEL: Record<ViewName, string> = {
  front: 'Front',
  left: 'Left',
  back: 'Back',
  right: 'Right',
}

interface MultiImageUploadProps {
  files: ViewFiles
  multiViewEnabled: boolean
  disabled?: boolean
  onChange: (next: ViewFiles) => void
}

function useObjectUrls(files: ViewFiles) {
  const urls = useMemo(() => {
    const map: Partial<Record<ViewName, string>> = {}
    for (const view of VIEW_NAMES) {
      const file = files[view]
      if (file) map[view] = URL.createObjectURL(file)
    }
    return map
  }, [files])

  useEffect(
    () => () => {
      for (const url of Object.values(urls) as Array<string | undefined>) if (url) URL.revokeObjectURL(url)
    },
    [urls],
  )
  return urls
}

function Slot({
  view,
  file,
  url,
  required,
  locked,
  disabled,
  onPick,
  onRemove,
}: {
  view: ViewName
  file?: File
  url?: string
  required: boolean
  locked: boolean
  disabled?: boolean
  onPick: (file: File) => void
  onRemove: () => void
}) {
  const inputId = useId()
  const [error, setError] = useState<string | null>(null)
  const isDisabled = disabled || locked

  function handle(list: FileList | null) {
    const next = list?.[0]
    if (!next) return
    const message = validateImage(next)
    setError(message)
    if (!message) onPick(next)
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-foreground">
          {VIEW_LABEL[view]}
          {required && <span className="text-primary"> *</span>}
        </span>
        {locked && <span className="font-mono text-[10px] text-muted-foreground">needs GPU worker</span>}
      </div>
      <div
        className={cn(
          'relative flex aspect-square items-center justify-center overflow-hidden rounded-xl border bg-card/60',
          file ? 'border-border' : 'border-dashed border-border',
          isDisabled && 'opacity-50',
        )}
      >
        {file && url ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- local blob URL preview */}
            <img src={url} alt={`${VIEW_LABEL[view]} view: ${file.name}`} className="size-full object-cover" />
            <button
              type="button"
              onClick={onRemove}
              disabled={disabled}
              aria-label={`Remove ${VIEW_LABEL[view]} image`}
              className="absolute top-1.5 right-1.5 flex size-7 items-center justify-center rounded-lg bg-background/80 text-foreground backdrop-blur transition-colors hover:bg-background focus-visible:ring-2 focus-visible:ring-ring outline-none"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </>
        ) : (
          <label
            htmlFor={inputId}
            aria-disabled={isDisabled}
            className="flex size-full cursor-pointer flex-col items-center justify-center gap-1 text-muted-foreground transition-colors hover:bg-primary/5 hover:text-foreground focus-within:ring-2 focus-within:ring-ring aria-disabled:pointer-events-none"
          >
            <input
              id={inputId}
              type="file"
              accept={[...ACCEPTED_IMAGE_TYPES, ...ACCEPTED_IMAGE_EXTENSIONS].join(',')}
              className="sr-only"
              disabled={isDisabled}
              onChange={(event) => {
                handle(event.target.files)
                event.target.value = ''
              }}
            />
            <ImageUp className="size-5" aria-hidden="true" />
            <span className="text-xs">Add photo</span>
          </label>
        )}
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

export function MultiImageUpload({ files, multiViewEnabled, disabled, onChange }: MultiImageUploadProps) {
  const urls = useObjectUrls(files)

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2">
        {VIEW_NAMES.map((view) => (
          <Slot
            key={view}
            view={view}
            file={files[view]}
            url={urls[view]}
            required={view === 'front'}
            locked={view !== 'front' && !multiViewEnabled}
            disabled={disabled}
            onPick={(file) => onChange({ ...files, [view]: file })}
            onRemove={() => {
              const next = { ...files }
              delete next[view]
              onChange(next)
            }}
          />
        ))}
      </div>
      <p className="font-mono text-[11px] leading-relaxed text-muted-foreground">
        Front is required. Adding left / back / right photos of the same object gives much more accurate shape.
        Use a plain background, the whole object in frame, same distance and lighting.
      </p>
    </div>
  )
}
