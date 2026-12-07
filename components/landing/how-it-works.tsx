import { Download, ImageUp, Sparkles } from 'lucide-react'

const STEPS = [
  {
    icon: ImageUp,
    title: 'Upload a photo',
    body: 'Drag and drop a PNG, JPG or WEBP of a single object. Preview it before anything leaves your browser.',
  },
  {
    icon: Sparkles,
    title: 'Generate the model',
    body: 'The image is sent to the reconstruction backend. Each pipeline stage is reported back live as it runs.',
  },
  {
    icon: Download,
    title: 'Inspect and export',
    body: 'Orbit, zoom and check wireframe and mesh stats, then download GLB for engines or STL for printing.',
  },
]

export function HowItWorks() {
  return (
    <section id="how-it-works" className="scroll-mt-20 border-t border-border/60">
      <div className="mx-auto flex max-w-7xl flex-col gap-12 px-4 py-20 sm:px-6">
        <div className="flex max-w-2xl flex-col gap-3">
          <h2 className="text-3xl font-semibold tracking-tight text-balance text-foreground sm:text-4xl">
            From picture to polygons in three steps
          </h2>
          <p className="text-lg leading-relaxed text-muted-foreground text-pretty">
            No modeling software, no photogrammetry rig. One image is enough to get a usable mesh.
          </p>
        </div>
        <ol className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {STEPS.map((step, index) => (
            <li key={step.title} className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6">
              <div className="flex items-center justify-between">
                <span className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <step.icon className="size-5" aria-hidden="true" />
                </span>
                <span className="font-mono text-xs text-muted-foreground">Step {index + 1}</span>
              </div>
              <h3 className="text-lg font-medium text-foreground">{step.title}</h3>
              <p className="leading-relaxed text-muted-foreground">{step.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
