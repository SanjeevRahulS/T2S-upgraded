'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Box, Image as ImageIcon, Loader2, RotateCw, Sparkles, Type } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { ModelViewer } from '@/components/viewer/model-viewer'
import {
  API_BASE_URL,
  createGenerationJob,
  getModelGlbUrl,
  resolveModelUrl,
  VIEW_NAMES,
  type GenerationStatus,
  type PrintReport,
  type Quality,
  type SizeAxis,
} from '@/lib/api'
import type { LoadedModel } from '@/lib/model-utils'
import { useBackendHealth, useRemoteFileSize } from '@/hooks/use-backend'
import { MultiImageUpload, type ViewFiles } from './multi-image-upload'
import { BackendStatus } from './backend-status'
import { GenerationProgress } from './generation-progress'
import { ModelInfoPanel, type ModelSource } from './model-info-panel'
import { DownloadPanel } from './download-panel'
import { PrintPanel } from './print-panel'

type Mode = 'photos' | 'text'

interface ActiveJob {
  id: string
  startedAt: number
}

interface GeneratedModel {
  jobId: string
  url: string
  source: ModelSource
  report: PrintReport | null
}

const QUALITY_OPTIONS: Array<{ value: Quality; label: string; hint: string }> = [
  { value: 'fast', label: 'Fast', hint: '~1 min' },
  { value: 'balanced', label: 'Balanced', hint: '~2 min' },
  { value: 'high', label: 'High detail', hint: '~3+ min' },
]

const AXIS_OPTIONS: Array<{ value: SizeAxis; label: string }> = [
  { value: 'height', label: 'Height' },
  { value: 'width', label: 'Width' },
  { value: 'depth', label: 'Depth' },
  { value: 'longest', label: 'Longest side' },
]

const inputClass =
  'h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50'

function reportMetadata(report: PrintReport | null): ModelSource['metadata'] {
  if (!report || report.error || !report.dimensions_mm) return null
  const d = report.dimensions_mm
  return {
    'real size mm': `${d.x} × ${d.y} × ${d.z}`,
    watertight: report.watertight ? 'yes' : 'no',
    'size source': report.size_source ?? null,
  }
}

export function Studio() {
  const backend = useBackendHealth()
  const capabilities = backend.health?.capabilities
  const textEnabled = Boolean(capabilities?.text_to_3d)
  const multiViewEnabled = Boolean(capabilities?.multi_image)
  const printerAvailable = Boolean(capabilities?.printer)

  const [mode, setMode] = useState<Mode>('photos')
  const [files, setFiles] = useState<ViewFiles>({})
  const [prompt, setPrompt] = useState('')
  const [quality, setQuality] = useState<Quality>('balanced')
  const [sizeAxis, setSizeAxis] = useState<SizeAxis>('height')
  const [sizeMm, setSizeMm] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [viewerError, setViewerError] = useState<string | null>(null)
  const [activeJob, setActiveJob] = useState<ActiveJob | null>(null)
  const [generated, setGenerated] = useState<GeneratedModel | null>(null)
  const [loadedModel, setLoadedModel] = useState<LoadedModel | null>(null)

  const modelUrl = generated?.url ?? null
  const source: ModelSource = generated?.source ?? { kind: 'empty' }
  const fileSize = useRemoteFileSize(modelUrl)

  // Small preview for the progress card (front photo, if any).
  const front = files.front ?? null
  const previewUrl = useMemo(() => (front ? URL.createObjectURL(front) : null), [front])
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  useEffect(() => {
    setLoadedModel(null)
    setViewerError(null)
  }, [modelUrl])

  const handleLoaded = useCallback((model: LoadedModel) => setLoadedModel(model), [])
  const handleViewerError = useCallback(
    (error: Error) => setViewerError(error.message || 'Could not load the generated 3D model.'),
    [],
  )

  const parsedSize = sizeMm.trim() === '' ? undefined : Number(sizeMm)
  const sizeInvalid = parsedSize !== undefined && !(parsedSize >= 1 && parsedSize <= 2000)
  const hasInput = mode === 'photos' ? Boolean(files.front) : prompt.trim().length >= 3

  const handleGenerate = useCallback(async () => {
    if (!hasInput || sizeInvalid) return
    setIsSubmitting(true)
    setSubmitError(null)
    setViewerError(null)
    try {
      const images =
        mode === 'photos'
          ? VIEW_NAMES.flatMap((view) => (files[view] ? [{ file: files[view] as File, view }] : []))
          : []
      const response = await createGenerationJob({
        images,
        prompt: prompt.trim() || undefined,
        quality,
        targetMm: parsedSize,
        targetAxis: sizeAxis,
      })
      setActiveJob({ id: response.id || response.job_id, startedAt: Date.now() })
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Could not start the generation job.')
    } finally {
      setIsSubmitting(false)
    }
  }, [hasInput, sizeInvalid, mode, files, prompt, quality, parsedSize, sizeAxis])

  const handleCompleted = useCallback(
    (job: GenerationStatus) => {
      const resolvedUrl = job.glb_url ? resolveModelUrl(job.glb_url) : getModelGlbUrl(job.id)
      const report = job.report ?? null
      setGenerated({
        jobId: job.id,
        url: resolvedUrl,
        report,
        source: {
          kind: 'generated',
          jobId: job.id,
          provider: job.provider,
          durationMs: activeJob ? Date.now() - activeJob.startedAt : undefined,
          metadata: reportMetadata(report),
        },
      })
      setActiveJob(null)
    },
    [activeJob],
  )

  const handleReport = useCallback((report: PrintReport) => {
    setGenerated((current) =>
      current
        ? { ...current, report, source: { ...current.source, metadata: reportMetadata(report) } }
        : current,
    )
  }, [])

  const handleRetry = useCallback(() => {
    setActiveJob(null)
    void handleGenerate()
  }, [handleGenerate])

  const canGenerate = hasInput && !sizeInvalid && !isSubmitting && backend.status === 'online'
  const textBlocked = mode === 'text' && !textEnabled

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      <div className="flex flex-col gap-4">
        {activeJob ? (
          <GenerationProgress
            jobId={activeJob.id}
            startedAt={activeJob.startedAt}
            previewUrl={mode === 'photos' ? previewUrl : null}
            onCompleted={handleCompleted}
            onRetry={handleRetry}
            onCancel={() => setActiveJob(null)}
          />
        ) : (
          <>
            <div className="flex flex-col gap-1">
              <h1 className="text-2xl font-semibold tracking-tight text-balance text-foreground">
                {mode === 'photos' ? 'Photos to 3D' : 'Text to 3D'}
              </h1>
              <p className="text-sm leading-relaxed text-muted-foreground text-pretty">
                {mode === 'photos'
                  ? 'Upload one photo, or several angles for a more accurate model.'
                  : 'Describe an object and the AI will design a printable 3D model.'}
              </p>
            </div>

            <div role="tablist" aria-label="Input type" className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-card p-1">
              {(
                [
                  ['photos', 'Photos', ImageIcon],
                  ['text', 'Text prompt', Type],
                ] as const
              ).map(([value, label, Icon]) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={mode === value}
                  onClick={() => setMode(value)}
                  className={cn(
                    'flex h-9 items-center justify-center gap-2 rounded-lg text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    mode === value ? 'bg-primary/15 text-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon className="size-4" aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>

            {mode === 'photos' ? (
              <MultiImageUpload
                files={files}
                multiViewEnabled={multiViewEnabled}
                disabled={isSubmitting}
                onChange={setFiles}
              />
            ) : (
              <div className="flex flex-col gap-2">
                <label htmlFor="t2s-prompt" className="text-sm font-medium text-foreground">
                  Describe the object
                </label>
                <textarea
                  id="t2s-prompt"
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  maxLength={400}
                  rows={4}
                  placeholder="e.g. a ceramic coffee mug with a smooth rounded handle"
                  disabled={isSubmitting}
                  className="resize-none rounded-xl border border-border bg-background p-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                />
                <p className="font-mono text-[11px] leading-relaxed text-muted-foreground">
                  Describe one object (shape, parts, style). Simple, printable shapes work best.
                </p>
                {!textEnabled && (
                  <p role="status" className="rounded-xl border border-border bg-card p-3 text-sm leading-relaxed text-muted-foreground">
                    Text-to-3D needs the GPU worker. Start <code className="font-mono text-foreground">worker/T2S_GPU_Worker.ipynb</code>{' '}
                    and set <code className="font-mono text-foreground">PROVIDER=remote</code> in the backend.
                  </p>
                )}
              </div>
            )}

            <fieldset className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4" disabled={isSubmitting}>
              <legend className="px-1 text-xs font-medium text-muted-foreground">Options</legend>
              <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                  Quality
                  <select
                    value={quality}
                    onChange={(event) => setQuality(event.target.value as Quality)}
                    className={inputClass}
                  >
                    {QUALITY_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label} ({option.hint})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                  Known real size
                  <select value={sizeAxis} onChange={(event) => setSizeAxis(event.target.value as SizeAxis)} className={inputClass}>
                    {AXIS_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                  Size (mm, optional)
                  <input
                    type="number"
                    inputMode="decimal"
                    min={1}
                    max={2000}
                    value={sizeMm}
                    onChange={(event) => setSizeMm(event.target.value)}
                    placeholder="e.g. 260"
                    aria-invalid={sizeInvalid}
                    className={`${inputClass} w-28`}
                  />
                </label>
              </div>
              {sizeInvalid && (
                <p role="alert" className="text-xs text-destructive">
                  Enter a size between 1 and 2000 mm.
                </p>
              )}
              <p className="text-xs leading-relaxed text-muted-foreground">
                A photo can&apos;t tell real size. Enter one measurement (e.g. the bottle is 260 mm tall) and the STL
                comes out exactly that big.
              </p>
            </fieldset>

            <Button
              size="lg"
              className="h-12 bg-gradient-to-r from-primary to-accent text-base text-accent-foreground hover:opacity-90"
              disabled={!canGenerate || textBlocked}
              onClick={handleGenerate}
            >
              {isSubmitting ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
              {isSubmitting ? 'Uploading…' : generated ? 'Generate again' : 'Generate 3D Model'}
            </Button>

            {submitError && (
              <div role="alert" className="flex flex-col gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3">
                <p className="text-sm text-destructive">{submitError}</p>
                <Button variant="outline" size="sm" className="self-start" onClick={handleGenerate} disabled={isSubmitting}>
                  <RotateCw data-icon="inline-start" aria-hidden="true" />
                  Retry
                </Button>
              </div>
            )}

            <BackendStatus
              status={backend.status}
              health={backend.health}
              isValidating={backend.isValidating}
              onRecheck={backend.recheck}
            />

            {backend.status === 'offline' && (
              <div role="alert" className="flex flex-col gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3">
                <p className="text-sm leading-relaxed text-destructive">
                  Backend is offline. Make sure FastAPI is running and{' '}
                  <code className="font-mono text-foreground">{`${API_BASE_URL}/health`}</code> is reachable.
                </p>
                <Button variant="outline" size="sm" className="self-start" onClick={() => backend.recheck()}>
                  <RotateCw data-icon="inline-start" aria-hidden="true" />
                  Retry connection
                </Button>
              </div>
            )}
          </>
        )}
      </div>

      <div className="flex flex-col gap-4">
        {generated ? (
          <ModelViewer
            url={generated.url}
            label={`Generated model · ${generated.jobId.slice(0, 8)}`}
            tone="generated"
            className="aspect-square sm:aspect-[4/3] lg:aspect-auto lg:min-h-[520px]"
            onLoaded={handleLoaded}
            onError={handleViewerError}
          />
        ) : (
          <div className="relative flex aspect-square flex-col items-center justify-center gap-3 overflow-hidden rounded-2xl border border-border bg-card p-8 text-center sm:aspect-[4/3] lg:aspect-auto lg:min-h-[520px]">
            <div className="bg-grid pointer-events-none absolute inset-0 opacity-30 [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" />
            <span className="relative flex size-14 items-center justify-center rounded-2xl border border-border bg-background text-muted-foreground">
              <Box className="size-6" aria-hidden="true" />
            </span>
            <div className="relative flex max-w-sm flex-col gap-1">
              <h2 className="text-base font-medium text-foreground">3D viewer ready</h2>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Add photos or a text prompt and click <span className="text-foreground">Generate 3D Model</span> to
                inspect your mesh here.
              </p>
            </div>
          </div>
        )}

        {viewerError && (
          <p role="alert" className="text-sm text-destructive">
            {viewerError}
          </p>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <ModelInfoPanel stats={loadedModel?.stats ?? null} fileSize={fileSize} source={source} />
          <DownloadPanel
            jobId={generated?.jobId ?? null}
            baseName={generated ? `transform2shape-${generated.jobId}` : 'transform2shape-model'}
          />
        </div>

        <PrintPanel
          jobId={generated?.jobId ?? null}
          report={generated?.report ?? null}
          printerAvailable={printerAvailable}
          onReport={handleReport}
        />
      </div>
    </div>
  )
}
