'use client'

import { RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { API_BASE_URL, type HealthResponse } from '@/lib/api'
import type { BackendStatus as Status } from '@/hooks/use-backend'

const LABELS: Record<Status, string> = {
  checking: 'Checking backend…',
  online: 'Backend online',
  offline: 'Backend offline',
}

interface BackendStatusProps {
  status: Status
  health?: HealthResponse
  isValidating: boolean
  onRecheck: () => void
}

export function BackendStatus({ status, health, isValidating, onRecheck }: BackendStatusProps) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card/60 px-3 py-2.5">
      <div className="flex min-w-0 items-center gap-2.5" role="status" aria-live="polite">
        <span
          aria-hidden="true"
          className={cn(
            'size-2 shrink-0 rounded-full',
            status === 'online' && 'bg-success shadow-[0_0_10px_var(--success)]',
            status === 'offline' && 'bg-destructive',
            status === 'checking' && 'animate-pulse bg-muted-foreground',
          )}
        />
        <div className="flex min-w-0 flex-col">
          <span className="text-sm font-medium text-foreground">
            {LABELS[status]}
            {status === 'online' && health?.version && (
              <span className="font-normal text-muted-foreground"> · v{health.version}</span>
            )}
          </span>
          <span className="truncate font-mono text-[11px] text-muted-foreground">
            {health?.model ? `${health.model} @ ` : ''}
            {API_BASE_URL}
          </span>
        </div>
      </div>
      <button
        type="button"
        onClick={onRecheck}
        aria-label="Check backend connection again"
        title="Check again"
        className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring outline-none"
      >
        <RefreshCw className={cn('size-4', isValidating && 'animate-spin')} aria-hidden="true" />
      </button>
    </div>
  )
}
