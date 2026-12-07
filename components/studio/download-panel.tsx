'use client'

import { useState } from 'react'
import { Download, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { getModelGlbUrl, getModelStlUrl, readApiErrorDetail } from '@/lib/api'
import { downloadBlob } from '@/lib/model-utils'

interface DownloadPanelProps {
  jobId: string | null
  baseName: string
}

export function DownloadPanel({ jobId, baseName }: DownloadPanelProps) {
  const [busy, setBusy] = useState<'glb' | 'stl' | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function downloadFromEndpoint(kind: 'glb' | 'stl', url: string, filename: string) {
    setBusy(kind)
    setError(null)
    try {
      const response = await fetch(url, { cache: 'no-store' })
      if (!response.ok) {
        const detail = await readApiErrorDetail(response)
        throw new Error(detail)
      }
      const blob = await response.blob()
      if (blob.size === 0) {
        throw new Error(`Received an empty ${kind.toUpperCase()} file from the backend.`)
      }
      downloadBlob(blob, filename)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : `Could not download ${kind.toUpperCase()}.`)
    } finally {
      setBusy(null)
    }
  }

  const canDownload = Boolean(jobId) && busy === null

  return (
    <section aria-labelledby="export-heading" className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-col gap-1">
        <h2 id="export-heading" className="text-sm font-semibold text-foreground">
          Export
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          GLB keeps materials and textures for engines and the web. STL is converted by the backend for 3D printing.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        <Button
          size="lg"
          className="h-11"
          onClick={() => jobId && downloadFromEndpoint('glb', getModelGlbUrl(jobId), `${baseName}.glb`)}
          disabled={!canDownload}
        >
          {busy === 'glb' ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
          Download GLB
        </Button>
        <Button
          size="lg"
          variant="outline"
          className="h-11"
          onClick={() => jobId && downloadFromEndpoint('stl', getModelStlUrl(jobId), `${baseName}.stl`)}
          disabled={!canDownload}
        >
          {busy === 'stl' ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
          Download STL
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  )
}
