'use client'

import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Check, Loader2, RotateCw, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { GenerationStatus } from '@/lib/api'
import { formatDuration } from '@/lib/model-utils'
import { useGenerationJob } from '@/hooks/use-backend'

const PIPELINE_STAGES = [
  { id: 'pending', label: 'Queued on backend' },
  { id: 'processing', label: 'Generating 3D geometry' },
  { id: 'done', label: 'Mesh repaired · STL ready' },
] as const

interface GenerationProgressProps {
  jobId: string
  startedAt: number
  previewUrl: string | null
  onCompleted: (job: GenerationStatus) => void
  onRetry: () => void
  onCancel: () => void
}

export function GenerationProgress({
  jobId,
  startedAt,
  previewUrl,
  onCompleted,
  onRetry,
  onCancel,
}: GenerationProgressProps) {
  const { data: job, error, timedOut, mutate } = useGenerationJob(jobId, startedAt)
  const [now, setNow] = useState(() => Date.now())
  const completedRef = useRef(false)

  const isFailed = job?.status === 'failed'
  const isDone = job?.status === 'done'
  const isStopped = isFailed || isDone || timedOut

  useEffect(() => {
    completedRef.current = false
  }, [jobId])

  useEffect(() => {
    if (isStopped) return
    const interval = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(interval)
  }, [isStopped])

  useEffect(() => {
    if (job?.status === 'done' && !completedRef.current) {
      completedRef.current = true
      onCompleted(job)
    }
  }, [job, onCompleted])

  const status = job?.status ?? 'pending'
  const progress = isDone ? 100 : status === 'processing' ? 60 : isFailed ? 100 : 20
  const stageIndex = isDone ? 2 : status === 'processing' ? 1 : 0

  const statusMessage = timedOut
    ? 'Generation timed out after 12 minutes.'
    : isFailed
      ? 'Generation failed.'
      : isDone
        ? '3D model ready.'
        : status === 'processing'
          ? job?.stage === 'repairing' || job?.stage === 'converting'
            ? 'Repairing mesh & preparing STL…'
            : job?.stage === 'generating'
              ? `Generating on ${job?.provider === 'remote' ? 'GPU worker' : (job?.provider ?? 'provider')}…`
              : 'Waiting for GPU…'
          : job
            ? 'Job queued — waiting to start…'
            : 'Connecting to backend…'

  return (
    <section aria-labelledby="progress-heading" className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id="progress-heading" className="text-lg font-semibold text-foreground">
            {isFailed ? 'Generation failed' : timedOut ? 'Generation timed out' : 'Generating 3D model'}
          </h2>
          <p className="truncate font-mono text-xs text-muted-foreground">
            job {jobId} · {formatDuration(now - startedAt)} elapsed
          </p>
        </div>
        {!isFailed && !timedOut && (
          <Button variant="ghost" size="sm" onClick={onCancel}>
            <X data-icon="inline-start" aria-hidden="true" />
            Cancel
          </Button>
        )}
      </div>

      <div className="flex items-center gap-4">
        <div className="relative size-20 shrink-0 overflow-hidden rounded-xl border border-border bg-background">
          {previewUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- local blob URL preview
            <img src={previewUrl} alt="" className="size-full object-cover opacity-70" />
          ) : (
            <span className="flex size-full items-center justify-center text-primary">
              <Sparkles className="size-7" aria-hidden="true" />
            </span>
          )}
          {!isStopped && (
            <span
              aria-hidden="true"
              className="absolute inset-x-0 h-0.5 animate-scan bg-primary shadow-[0_0_12px_2px_var(--primary)]"
            />
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2">
            <span className="truncate text-sm text-foreground">{statusMessage}</span>
            <span className="font-mono text-sm text-foreground tabular-nums">{progress}%</span>
          </div>
          <div
            role="progressbar"
            aria-label="Generation progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
            className="h-2 overflow-hidden rounded-full bg-muted"
          >
            <div
              className={cn(
                'h-full rounded-full bg-gradient-to-r from-primary to-accent transition-[width] duration-700 ease-out',
                (isFailed || timedOut) && 'from-destructive to-destructive',
              )}
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      </div>

      <ol className="flex flex-col gap-1" aria-label="Pipeline stages">
        {PIPELINE_STAGES.map((stage, index) => {
          const state =
            isDone || index < stageIndex
              ? 'done'
              : index === stageIndex
                ? isFailed || timedOut
                  ? 'failed'
                  : 'active'
                : 'pending'
          return (
            <li
              key={stage.id}
              aria-current={state === 'active' ? 'step' : undefined}
              className={cn(
                'flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm',
                state === 'active' && 'bg-primary/10 text-foreground',
                state === 'pending' && 'text-muted-foreground',
                state === 'done' && 'text-foreground',
                state === 'failed' && 'bg-destructive/10 text-destructive',
              )}
            >
              <span className="flex size-5 items-center justify-center" aria-hidden="true">
                {state === 'done' && <Check className="size-4 text-success" />}
                {state === 'active' && <Loader2 className="size-4 animate-spin text-primary" />}
                {state === 'failed' && <AlertTriangle className="size-4" />}
                {state === 'pending' && <span className="size-1.5 rounded-full bg-border" />}
              </span>
              {stage.label}
            </li>
          )
        })}
      </ol>

      {(isFailed || timedOut || error) && (
        <div role="alert" className="flex flex-col gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-4">
          <p className="text-sm leading-relaxed break-words text-destructive">
            {isFailed
              ? (job?.error ?? 'The backend reported a failure without details.')
              : timedOut
                ? 'Polling stopped after 12 minutes because the backend did not finish in time.'
                : `Lost connection while checking job status: ${error?.message}`}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={error && !isFailed && !timedOut ? () => mutate() : onRetry}>
              <RotateCw data-icon="inline-start" aria-hidden="true" />
              {error && !isFailed && !timedOut ? 'Retry status check' : 'Retry generation'}
            </Button>
            <Button variant="ghost" size="sm" onClick={onCancel}>
              Back to upload
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
