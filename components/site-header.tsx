import Link from 'next/link'
import { ArrowRight, Box } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent text-accent-foreground">
        <Box className="size-4" aria-hidden="true" />
      </span>
      <span className="font-semibold tracking-tight text-foreground">
        Transform<span className="text-primary">2</span>Shape
      </span>
    </Link>
  )
}

export function SiteHeader({ showNav = true }: { showNav?: boolean }) {
  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-background/75 backdrop-blur-lg">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-6 px-4 sm:px-6">
        <Logo />
        {showNav && (
          <nav aria-label="Primary" className="hidden items-center gap-8 text-sm text-muted-foreground md:flex">
            <Link href="/#how-it-works" className="transition-colors hover:text-foreground">
              How it works
            </Link>
            <Link href="/#features" className="transition-colors hover:text-foreground">
              Features
            </Link>
            <Link href="/#integration" className="transition-colors hover:text-foreground">
              API
            </Link>
          </nav>
        )}
        <Link href="/studio" className={cn(buttonVariants({ size: 'lg' }), 'h-9 px-4')}>
          Open Studio
          <ArrowRight data-icon="inline-end" aria-hidden="true" />
        </Link>
      </div>
    </header>
  )
}
