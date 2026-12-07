import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { PLACEHOLDER_MODEL_URL } from '@/lib/api'
import { ModelViewer } from '@/components/viewer/model-viewer'

export function Hero() {
  return (
    <section className="relative overflow-hidden">
      <div className="bg-grid pointer-events-none absolute inset-0 opacity-30 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
      <div className="relative mx-auto grid max-w-7xl grid-cols-1 items-center gap-12 px-4 pt-16 pb-20 sm:px-6 lg:grid-cols-2 lg:pt-24 lg:pb-28">
        <div className="flex flex-col items-start gap-7">
          <span className="flex items-center gap-2 rounded-full border border-border bg-card/70 px-3 py-1 font-mono text-xs text-muted-foreground">
            <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
            Image in · 3D model out
          </span>
          <h1 className="text-4xl leading-[1.05] font-semibold tracking-tight text-balance text-foreground sm:text-5xl lg:text-6xl">
            Turn one photo into a{' '}
            <span className="bg-gradient-to-r from-primary to-accent bg-clip-text text-transparent">
              production-ready 3D model
            </span>
          </h1>
          <p className="max-w-lg text-lg leading-relaxed text-muted-foreground text-pretty">
            Drop in a picture of any object. Transform2Shape reconstructs its geometry and textures, lets you inspect
            the result in a live viewer, and exports clean GLB and STL files.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/studio"
              className={cn(
                buttonVariants({ size: 'lg' }),
                'h-12 bg-gradient-to-r from-primary to-accent px-6 text-base text-accent-foreground hover:opacity-90',
              )}
            >
              Start converting
              <ArrowRight data-icon="inline-end" aria-hidden="true" />
            </Link>
            <Link href="#how-it-works" className={cn(buttonVariants({ size: 'lg', variant: 'outline' }), 'h-12 px-6 text-base')}>
              How it works
            </Link>
          </div>
          <dl className="grid grid-cols-2 gap-x-10 gap-y-1 font-mono text-xs">
            <dt className="text-muted-foreground">Inputs</dt>
            <dt className="text-muted-foreground">Outputs</dt>
            <dd className="text-foreground">PNG · JPG · WEBP</dd>
            <dd className="text-foreground">GLB · STL</dd>
          </dl>
        </div>

        <ModelViewer
          url={PLACEHOLDER_MODEL_URL}
          label="Live viewer · sample model"
          className="aspect-square w-full shadow-[0_0_80px_-20px_var(--primary)] lg:aspect-[5/5]"
        />
      </div>
    </section>
  )
}
