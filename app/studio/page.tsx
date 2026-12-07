import type { Metadata } from 'next'
import { SiteHeader } from '@/components/site-header'
import { Studio } from '@/components/studio/studio'

export const metadata: Metadata = {
  title: 'Studio',
  description: 'Upload an object photo, generate a 3D model and export it as GLB or STL.',
}

export default function StudioPage() {
  return (
    <div className="min-h-screen">
      <SiteHeader showNav={false} />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:py-10">
        <Studio />
      </main>
    </div>
  )
}
