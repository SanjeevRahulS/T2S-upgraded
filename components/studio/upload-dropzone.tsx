'use client'

import { useId, useState, type DragEvent } from 'react'
import { ImageUp } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ACCEPTED_IMAGE_EXTENSIONS, ACCEPTED_IMAGE_TYPES, MAX_IMAGE_BYTES } from '@/lib/api'
import { formatBytes } from '@/lib/model-utils'

export function validateImage(file: File): string | null {
  const normalizedType = file.type.trim().toLowerCase()
  const lowerName = file.name.trim().toLowerCase()
  const hasValidType = (ACCEPTED_IMAGE_TYPES as readonly string[]).includes(normalizedType)
  const hasValidExtension = ACCEPTED_IMAGE_EXTENSIONS.some((ext) => lowerName.endsWith(ext))

  if (normalizedType ? !hasValidType : !hasValidExtension) {
    return 'Unsupported file type. Please upload a PNG or JPG image.'
  }
  if (file.size === 0) {
    return 'Selected image file is empty.'
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return `Image is too large. The limit is ${formatBytes(MAX_IMAGE_BYTES)}.`
  }
  return null
}

export function UploadDropzone({ onFileSelected }: { onFileSelected: (file: File) => void }) {
  const inputId = useId()
  const [isDragging, setIsDragging] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function handleFiles(files: FileList | null) {
    const file = files?.[0]
    if (!file) return
    const validationError = validateImage(file)
    setError(validationError)
    if (!validationError) onFileSelected(file)
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault()
    setIsDragging(false)
    handleFiles(event.dataTransfer.files)
  }

  return (
    <div className="flex flex-col gap-3">
      <label
        htmlFor={inputId}
        onDragOver={(event) => {
          event.preventDefault()
          setIsDragging(true)
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={cn(
          'group relative flex min-h-72 cursor-pointer flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-border bg-card/60 p-8 text-center transition-colors',
          'hover:border-primary/60 hover:bg-primary/5 focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/40',
          isDragging && 'border-primary bg-primary/10',
        )}
      >
        <input
          id={inputId}
          type="file"
          accept={[...ACCEPTED_IMAGE_TYPES, ...ACCEPTED_IMAGE_EXTENSIONS].join(',')}
          className="sr-only"
          onChange={(event) => {
            handleFiles(event.target.files)
            event.target.value = ''
          }}
        />
        <span className="flex size-14 items-center justify-center rounded-2xl border border-border bg-background text-primary transition-transform group-hover:-translate-y-0.5">
          <ImageUp className="size-6" aria-hidden="true" />
        </span>
        <span className="flex flex-col gap-1">
          <span className="text-base font-medium text-foreground">
            {isDragging ? 'Drop to upload' : 'Drag & drop an object photo'}
          </span>
          <span className="text-sm leading-relaxed text-muted-foreground">
            or <span className="text-primary underline-offset-4 group-hover:underline">browse files</span> — PNG or JPG
            up to {formatBytes(MAX_IMAGE_BYTES)}
          </span>
        </span>
        <span className="font-mono text-[11px] text-muted-foreground">
          Tip: a single object on a plain background works best
        </span>
      </label>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
