import { Activity, Box, Grid3x3, Printer } from 'lucide-react'

const FEATURES = [
  {
    icon: Activity,
    title: 'Real job tracking',
    body: 'Progress, stage and messages come straight from the backend job — never a simulated timer.',
  },
  {
    icon: Box,
    title: 'Interactive viewer',
    body: 'Studio lighting, auto-rotate, zoom and reset controls powered by Three.js.',
  },
  {
    icon: Grid3x3,
    title: 'Mesh inspection',
    body: 'Toggle wireframe and read vertex, triangle, material and bounding-box data at a glance.',
  },
  {
    icon: Printer,
    title: 'Print and engine ready',
    body: 'Export the original GLB with materials, or a binary STL converted right in the browser.',
  },
]

export function Features() {
  return (
    <section id="features" className="scroll-mt-20 border-t border-border/60">
      <div className="mx-auto flex max-w-7xl flex-col gap-12 px-4 py-20 sm:px-6">
        <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance text-foreground sm:text-4xl">
          Everything you need between the photo and the file
        </h2>
        <div className="grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-2">
          {FEATURES.map((feature) => (
            <div key={feature.title} className="flex flex-col gap-3 bg-card p-6 sm:p-8">
              <feature.icon className="size-5 text-accent" aria-hidden="true" />
              <h3 className="text-lg font-medium text-foreground">{feature.title}</h3>
              <p className="leading-relaxed text-muted-foreground">{feature.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
