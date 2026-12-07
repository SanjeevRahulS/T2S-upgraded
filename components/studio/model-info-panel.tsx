import type { ModelStats } from '@/lib/model-utils'
import { formatBytes, formatDuration, formatNumber } from '@/lib/model-utils'

export interface ModelSource {
  kind: 'empty' | 'generated'
  jobId?: string
  durationMs?: number
  provider?: string | null
  metadata?: Record<string, string | number | boolean | null> | null
}

interface ModelInfoPanelProps {
  stats: ModelStats | null
  fileSize: number | null
  source: ModelSource
}

const formatDimension = (value: number) => (value >= 10 ? value.toFixed(1) : value.toFixed(2))

export function ModelInfoPanel({ stats, fileSize, source }: ModelInfoPanelProps) {
  const rows: Array<[string, string]> = [
    ['Source', source.kind === 'generated' ? (source.provider ? `AI (${source.provider})` : 'AI generated') : 'No model yet'],
    ['Format', source.kind === 'generated' ? 'glTF Binary (.glb)' : '—'],
    ['File size', fileSize !== null ? formatBytes(fileSize) : '—'],
    ['Meshes', stats ? formatNumber(stats.meshes) : '—'],
    ['Vertices', stats ? formatNumber(stats.vertices) : '—'],
    ['Triangles', stats ? formatNumber(stats.triangles) : '—'],
    ['Materials', stats ? formatNumber(stats.materials) : '—'],
    ['Textures', stats ? formatNumber(stats.textures) : '—'],
    [
      'Bounds (X×Y×Z)',
      stats
        ? `${formatDimension(stats.dimensions.x)} × ${formatDimension(stats.dimensions.y)} × ${formatDimension(stats.dimensions.z)}`
        : '—',
    ],
  ]

  if (source.jobId) rows.push(['Job ID', source.jobId])
  if (source.durationMs !== undefined) rows.push(['Generation time', formatDuration(source.durationMs)])
  for (const [key, value] of Object.entries(source.metadata ?? {})) {
    if (value !== null) rows.push([key.replace(/_/g, ' '), String(value)])
  }

  return (
    <section aria-labelledby="model-info-heading" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5">
      <h2 id="model-info-heading" className="text-sm font-semibold text-foreground">
        Model information
      </h2>
      <dl className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-4 border-b border-border/70 py-2">
            <dt className="text-sm text-muted-foreground capitalize">{label}</dt>
            <dd className="min-w-0 text-right font-mono text-sm break-words text-foreground tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
