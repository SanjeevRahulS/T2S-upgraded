'use client'

import { useState } from 'react'
import { AlertTriangle, Check, Loader2, Printer, Ruler } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { rescaleModel, sendToPrinter, type PrintReport, type SizeAxis } from '@/lib/api'

interface PrintPanelProps {
  jobId: string | null
  report: PrintReport | null
  printerAvailable: boolean
  onReport: (report: PrintReport) => void
}

const AXIS_LABEL: Record<SizeAxis, string> = {
  height: 'Height',
  width: 'Width',
  depth: 'Depth',
  longest: 'Longest side',
}

const inputClass =
  'h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50'

export function PrintPanel({ jobId, report, printerAvailable, onReport }: PrintPanelProps) {
  const [axis, setAxis] = useState<SizeAxis>('height')
  const [mm, setMm] = useState('')
  const [busy, setBusy] = useState<'scale' | 'fit' | 'upload' | 'start' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const ready = Boolean(jobId) && Boolean(report) && !report?.error
  const dims = report?.dimensions_mm

  async function applySize(fit: boolean) {
    if (!jobId) return
    const value = Number(mm)
    if (!fit && !(value >= 1 && value <= 2000)) {
      setError('Enter a size between 1 and 2000 mm.')
      return
    }
    setBusy(fit ? 'fit' : 'scale')
    setError(null)
    setMessage(null)
    try {
      onReport(await rescaleModel(jobId, fit ? { fit_to_bed: true } : { axis, mm: value }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not change the size.')
    } finally {
      setBusy(null)
    }
  }

  async function print(start: boolean) {
    if (!jobId) return
    if (start && !window.confirm('Start printing now? Make sure the bed is clear and the printer is ready.')) return
    setBusy(start ? 'start' : 'upload')
    setError(null)
    setMessage(null)
    try {
      const result = await sendToPrinter(jobId, start)
      setMessage(
        result.started
          ? `Print started on ${result.printer}.`
          : `Sent ${result.uploaded} to ${result.printer}${result.sliced_to_gcode ? ' (sliced to G-code)' : ' — slice it there to print'}.`,
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not reach the printer.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section aria-labelledby="print-heading" className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-col gap-1">
        <h2 id="print-heading" className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Ruler className="size-4" aria-hidden="true" />
          3D-print preparation
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          The STL is repaired, stood upright on the bed and scaled in millimetres. A photo can&apos;t reveal real
          size, so enter one real measurement for an exact scale.
        </p>
      </div>

      {!ready ? (
        <p className="text-sm text-muted-foreground">
          {report?.error ?? 'Generate a model to see its repair report and real-world size.'}
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-x-6 text-sm">
            {[
              ['Size (W × D × H)', dims ? `${dims.x} × ${dims.y} × ${dims.z} mm` : '—'],
              ['Watertight', report?.watertight ? 'Yes' : 'No'],
              ['Volume', report?.volume_cm3 != null ? `${report.volume_cm3} cm³` : '—'],
              ['Fits printer bed', report?.fits_build_volume ? 'Yes' : 'No'],
            ].map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-3 border-b border-border/70 py-2">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-mono text-foreground tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>

          {report?.size_note && (
            <p className="text-xs leading-relaxed text-muted-foreground">
              {report.size_source === 'user' || report.size_source === 'fit_to_bed' ? '' : 'Size is a guess. '}
              {report.size_note}
            </p>
          )}

          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Measure
              <select
                value={axis}
                onChange={(event) => setAxis(event.target.value as SizeAxis)}
                disabled={busy !== null}
                className={inputClass}
              >
                {(Object.keys(AXIS_LABEL) as SizeAxis[]).map((key) => (
                  <option key={key} value={key}>
                    {AXIS_LABEL[key]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Real size (mm)
              <input
                type="number"
                inputMode="decimal"
                min={1}
                max={2000}
                value={mm}
                onChange={(event) => setMm(event.target.value)}
                placeholder="e.g. 260"
                disabled={busy !== null}
                className={`${inputClass} w-28`}
              />
            </label>
            <Button size="lg" className="h-10" onClick={() => applySize(false)} disabled={busy !== null || !mm}>
              {busy === 'scale' && <Loader2 className="animate-spin" aria-hidden="true" />}
              Apply size
            </Button>
            <Button size="lg" variant="outline" className="h-10" onClick={() => applySize(true)} disabled={busy !== null}>
              {busy === 'fit' && <Loader2 className="animate-spin" aria-hidden="true" />}
              Fit to bed
            </Button>
          </div>

          {(report?.repairs?.length ?? 0) > 0 && (
            <ul className="flex flex-col gap-1">
              {report?.repairs?.map((item) => (
                <li key={item} className="flex items-start gap-2 text-sm text-foreground">
                  <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
          )}
          {(report?.warnings?.length ?? 0) > 0 && (
            <ul className="flex flex-col gap-1">
              {report?.warnings?.map((item) => (
                <li key={item} className="flex items-start gap-2 text-sm text-muted-foreground">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-col gap-2 border-t border-border pt-4">
            {printerAvailable ? (
              <div className="flex flex-wrap gap-2">
                <Button size="lg" variant="outline" className="h-10" onClick={() => print(false)} disabled={busy !== null}>
                  {busy === 'upload' ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Printer aria-hidden="true" />}
                  Send to printer
                </Button>
                <Button size="lg" className="h-10" onClick={() => print(true)} disabled={busy !== null}>
                  {busy === 'start' ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Printer aria-hidden="true" />}
                  Send &amp; start print
                </Button>
              </div>
            ) : (
              <p className="text-sm leading-relaxed text-muted-foreground">
                No printer connected. Download the STL and open it in your slicer, or set{' '}
                <code className="font-mono text-foreground">PRINTER_TYPE</code> and{' '}
                <code className="font-mono text-foreground">PRINTER_URL</code> in backend/.env for OctoPrint or
                Moonraker.
              </p>
            )}
          </div>
        </>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {message && <p className="text-sm text-foreground">{message}</p>}
    </section>
  )
}
