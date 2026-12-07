'use client'

import dynamic from 'next/dynamic'
import { useRef, useState } from 'react'
import { Grid3x3, Pause, Play, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { LoadedModel } from '@/lib/model-utils'
import type { ViewerController } from './model-canvas'

const ModelCanvas = dynamic(() => import('./model-canvas'), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center font-mono text-xs text-muted-foreground">
      Initializing viewer…
    </div>
  ),
})

interface ModelViewerProps {
  url: string
  label: string
  tone?: 'placeholder' | 'generated'
  showToolbar?: boolean
  interactive?: boolean
  className?: string
  onLoaded?: (model: LoadedModel) => void
  onError?: (error: Error) => void
}

export function ModelViewer({
  url,
  label,
  tone = 'placeholder',
  showToolbar = true,
  interactive = true,
  className,
  onLoaded,
  onError,
}: ModelViewerProps) {
  const controller = useRef<ViewerController>(null)
  const [autoRotate, setAutoRotate] = useState(true)
  const [wireframe, setWireframe] = useState(false)

  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-2xl border border-border bg-card',
        'bg-[radial-gradient(ellipse_at_50%_35%,color-mix(in_oklab,var(--primary)_14%,transparent),transparent_65%)]',
        className,
      )}
    >
      <div className="bg-grid pointer-events-none absolute inset-0 opacity-40 [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" />

      <div className="absolute inset-0">
        <ModelCanvas
          url={url}
          autoRotate={autoRotate}
          wireframe={wireframe}
          interactive={interactive}
          controllerRef={controller}
          onLoaded={onLoaded}
          onError={onError}
        />
      </div>

      <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-2 rounded-full border border-border bg-background/70 px-3 py-1 font-mono text-[11px] tracking-wide text-muted-foreground uppercase backdrop-blur">
        <span
          className={cn('size-1.5 rounded-full', tone === 'generated' ? 'bg-success' : 'bg-accent')}
          aria-hidden="true"
        />
        {label}
      </div>

      {showToolbar && (
        <>
          <div
            role="toolbar"
            aria-label="Viewer controls"
            className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-border bg-background/80 p-1 backdrop-blur"
          >
            <ToolbarButton
              label={autoRotate ? 'Pause rotation' : 'Auto-rotate'}
              pressed={autoRotate}
              onClick={() => setAutoRotate((value) => !value)}
            >
              {autoRotate ? <Pause /> : <Play />}
            </ToolbarButton>
            <ToolbarButton label="Zoom in" onClick={() => controller.current?.zoomIn()}>
              <ZoomIn />
            </ToolbarButton>
            <ToolbarButton label="Zoom out" onClick={() => controller.current?.zoomOut()}>
              <ZoomOut />
            </ToolbarButton>
            <ToolbarButton label="Reset view" onClick={() => controller.current?.reset()}>
              <RotateCcw />
            </ToolbarButton>
            <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
            <ToolbarButton
              label="Wireframe"
              pressed={wireframe}
              onClick={() => setWireframe((value) => !value)}
            >
              <Grid3x3 />
            </ToolbarButton>
          </div>
          <p className="pointer-events-none absolute top-3 right-3 hidden font-mono text-[11px] text-muted-foreground sm:block">
            Drag to rotate · Scroll to zoom
          </p>
        </>
      )}
    </div>
  )
}

function ToolbarButton({
  label,
  pressed,
  onClick,
  children,
}: {
  label: string
  pressed?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        'flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors outline-none',
        'hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4',
        pressed && 'bg-primary/15 text-primary hover:bg-primary/20 hover:text-primary',
      )}
    >
      {children}
    </button>
  )
}
