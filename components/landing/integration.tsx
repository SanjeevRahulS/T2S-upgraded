import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const ENDPOINTS = [
  { method: 'GET', path: '/health', returns: '{ status, version?, model? }' },
  { method: 'POST', path: '/api/v1/generate', returns: '{ job_id }  ← multipart field "image"' },
  { method: 'GET', path: '/api/v1/jobs/{job_id}', returns: '{ status, progress, stage, message, model_url, error }' },
]

export function Integration() {
  return (
    <section id="integration" className="scroll-mt-20 border-t border-border/60">
      <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.3fr]">
        <div className="flex flex-col items-start gap-5">
          <h2 className="text-3xl font-semibold tracking-tight text-balance text-foreground sm:text-4xl">
            Built to plug into your FastAPI pipeline
          </h2>
          <p className="text-lg leading-relaxed text-muted-foreground text-pretty">
            The frontend speaks a small, documented contract. Point{' '}
            <code className="font-mono text-base text-foreground">NEXT_PUBLIC_API_BASE_URL</code> at your server and
            enable CORS — the studio picks it up automatically.
          </p>
          <Link href="/studio" className={cn(buttonVariants({ size: 'lg', variant: 'outline' }), 'h-11 px-5')}>
            Open the studio
            <ArrowRight data-icon="inline-end" aria-hidden="true" />
          </Link>
        </div>
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="flex items-center gap-2 border-b border-border px-4 py-3 font-mono text-xs text-muted-foreground">
            <span className="size-2 rounded-full bg-primary" aria-hidden="true" />
            backend contract
          </div>
          <ul className="flex flex-col divide-y divide-border font-mono text-sm">
            {ENDPOINTS.map((endpoint) => (
              <li key={endpoint.path} className="flex flex-col gap-1.5 px-4 py-4">
                <div className="flex items-center gap-3">
                  <span
                    className={cn(
                      'rounded-md px-1.5 py-0.5 text-[11px] font-medium',
                      endpoint.method === 'POST' ? 'bg-accent/15 text-accent' : 'bg-primary/15 text-primary',
                    )}
                  >
                    {endpoint.method}
                  </span>
                  <span className="text-foreground">{endpoint.path}</span>
                </div>
                <span className="text-xs leading-relaxed text-muted-foreground">{endpoint.returns}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}
