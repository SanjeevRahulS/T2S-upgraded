import { Logo } from './site-header'

export function SiteFooter() {
  return (
    <footer className="border-t border-border/60">
      <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-4 px-4 py-8 sm:flex-row sm:items-center sm:px-6">
        <Logo />
        <p className="text-sm text-muted-foreground">Image-to-3D conversion · GLB &amp; STL export</p>
      </div>
    </footer>
  )
}
