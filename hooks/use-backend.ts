'use client'

import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { getHealth, getJobStatus, type GenerationStatus } from '@/lib/api'

export type BackendStatus = 'checking' | 'online' | 'offline'

export const POLL_INTERVAL_MS = 2000
export const POLL_TIMEOUT_MS = 12 * 60 * 1000 // 12 minutes (GPU queue + high quality)

export function useBackendHealth() {
  const { data, error, isLoading, isValidating, mutate } = useSWR('backend-health', getHealth, {
    refreshInterval: 15000,
    shouldRetryOnError: false,
  })

  const status: BackendStatus = isLoading ? 'checking' : error ? 'offline' : 'online'

  return { status, health: data, isValidating, recheck: () => mutate() }
}

const isTerminal = (job?: GenerationStatus) => job?.status === 'done' || job?.status === 'failed'

export function useGenerationJob(jobId: string | null, startedAt: number | null) {
  const [timedOut, setTimedOut] = useState(false)

  useEffect(() => {
    setTimedOut(false)
    if (!jobId || !startedAt) return

    const remaining = Math.max(0, POLL_TIMEOUT_MS - (Date.now() - startedAt))
    const timer = setTimeout(() => setTimedOut(true), remaining)
    return () => clearTimeout(timer)
  }, [jobId, startedAt])

  const swr = useSWR(
    jobId ? ['generation-status', jobId] : null,
    ([, id]) => getJobStatus(id),
    {
      refreshInterval: (latest) => (timedOut || isTerminal(latest) ? 0 : POLL_INTERVAL_MS),
      revalidateOnFocus: false,
      errorRetryCount: 3,
      errorRetryInterval: POLL_INTERVAL_MS,
    },
  )

  // Clear timeout if a terminal state arrived right before the timer fired.
  const effectiveTimedOut = timedOut && !isTerminal(swr.data)

  return { ...swr, timedOut: effectiveTimedOut }
}

async function fetchContentLength(url: string) {
  const head = await fetch(url, { method: 'HEAD' }).catch(() => null)
  const length = head?.ok ? head.headers.get('content-length') : null
  if (length) return Number(length)
  const response = await fetch(url)
  if (!response.ok) return null
  return (await response.blob()).size
}

export function useRemoteFileSize(url: string | null) {
  const { data } = useSWR(url ? ['file-size', url] : null, ([, target]) => fetchContentLength(target), {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  })
  return data ?? null
}
