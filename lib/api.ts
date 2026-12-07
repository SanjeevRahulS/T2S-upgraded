/**
 * Client for the Transform2Shape FastAPI backend.
 *
 * Contract (mounted at both `/` and `/api` on the FastAPI backend):
 *   GET  /health          -> { status: "ok", version?: string, provider?: string, model?: string }
 *   POST /generate        -> multipart/form-data with field "image" -> { id, job_id, status }
 *   GET  /status/{id}     -> { id, status: "pending" | "processing" | "done" | "failed", error?, glb_url?, stl_url? }
 *   GET  /model/{id}      -> binary GLB
 *   GET  /model/{id}/stl  -> binary STL (converted by backend via trimesh)
 */

function normalizeBaseUrl(raw?: string | null): string {
  return (raw ?? '').trim().replace(/\/+$/, '')
}

// Default to same-origin `/api` in the browser so Vercel Services rewrites
// (`/api/(.*)` -> `backend`) and the Next.js `/api/[...path]` proxy (`BACKEND_URL`)
// work automatically without CORS or hardcoded localhost ports.
export const API_BASE_URL = normalizeBaseUrl(process.env.NEXT_PUBLIC_API_BASE_URL) || '/api'

export function getApiBaseUrl(): string {
  if (typeof window === 'undefined') {
    const internalUrl = normalizeBaseUrl(process.env.BACKEND_URL)
    if (internalUrl) return internalUrl
    const externalUrl = normalizeBaseUrl(process.env.NEXT_PUBLIC_API_BASE_URL)
    return externalUrl || 'http://127.0.0.1:8000'
  }
  return API_BASE_URL
}

// Kept only for the static marketing hero preview on `/`, never used in the Studio generation flow.
export const PLACEHOLDER_MODEL_URL = '/models/placeholder.glb'

export const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/jpg'] as const
export const ACCEPTED_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg'] as const
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024

export type JobStatus = 'pending' | 'processing' | 'done' | 'failed'

export interface GenerateResponse {
  id: string
  job_id: string
  status: JobStatus
}

export type ViewName = 'front' | 'left' | 'back' | 'right'
export const VIEW_NAMES: readonly ViewName[] = ['front', 'left', 'back', 'right']
export type Quality = 'fast' | 'balanced' | 'high'
export type SizeAxis = 'height' | 'width' | 'depth' | 'longest'

export interface PrintReport {
  dimensions_mm?: { x: number; y: number; z: number }
  volume_cm3?: number | null
  watertight?: boolean
  triangles?: number
  size_source?: 'user' | 'estimated' | 'default' | 'fit_to_bed'
  size_note?: string
  fits_build_volume?: boolean
  build_volume_mm?: number[]
  repairs?: string[]
  warnings?: string[]
  error?: string
}

export interface Capabilities {
  text_to_3d: boolean
  multi_image: boolean
  printer: boolean
}

export interface PrinterInfo {
  configured: boolean
  type: string | null
  host: string | null
  slicer_configured: boolean
}

export interface GenerationInput {
  images?: Array<{ file: File; view: ViewName }>
  prompt?: string
  quality?: Quality
  targetMm?: number
  targetAxis?: SizeAxis
}

export interface GenerationStatus {
  id: string
  status: JobStatus
  error?: string | null
  provider?: string | null
  created_at?: string | null
  completed_at?: string | null
  glb_url?: string | null
  stl_url?: string | null
  stage?: string | null
  mode?: 'image' | 'text' | string
  prompt?: string | null
  report?: PrintReport | null
}

export interface HealthResponse {
  status: string
  version?: string
  provider?: string
  model?: string
  capabilities?: Partial<Capabilities>
}

export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export async function readApiErrorDetail(response: Response): Promise<string> {
  let detail = response.statusText
  try {
    const body = await response.json()
    const raw = body?.detail ?? body?.error ?? body
    detail = typeof raw === 'string' ? raw : JSON.stringify(raw)
  } catch {
    // Non-JSON error body; keep the status text.
  }
  return detail || `Request failed with status ${response.status}`
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const base = getApiBaseUrl()
  let response: Response
  try {
    response = await fetch(`${base}${path}`, init)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ApiError(`Could not reach the backend at ${base}.`, 0)
  }

  if (!response.ok) {
    const detail = await readApiErrorDetail(response)
    throw new ApiError(detail, response.status)
  }

  return response.json() as Promise<T>
}

export function getHealth() {
  return request<HealthResponse>('/health', { cache: 'no-store' })
}

const MAX_SIDE = 1280
const SKIP_BELOW_BYTES = 900 * 1024

// Downscale big phone photos so the request stays under Vercel's ~4.5 MB body limit.
async function shrinkImage(file: File): Promise<File> {
  if (file.size <= SKIP_BELOW_BYTES) return file
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    const w = Math.round(bitmap.width * scale)
    const h = Math.round(bitmap.height * scale)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(bitmap, 0, 0, w, h)
    bitmap.close()
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.88),
    )
    if (!blob || blob.size >= file.size) return file
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })
  } catch {
    return file
  }
}

export async function createGenerationJob(input: GenerationInput, signal?: AbortSignal) {
  const form = new FormData()
  const images = input.images ?? []
  for (const item of images) form.append('images', await shrinkImage(item.file))
  if (images.length) form.append('views', images.map((item) => item.view).join(','))
  if (input.prompt?.trim()) form.append('prompt', input.prompt.trim())
  form.append('quality', input.quality ?? 'balanced')
  if (input.targetMm !== undefined) {
    form.append('target_mm', String(input.targetMm))
    form.append('target_axis', input.targetAxis ?? 'height')
  }
  return request<GenerateResponse>('/generate', { method: 'POST', body: form, signal })
}

function postJson<T>(path: string, body: unknown) {
  return request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export function rescaleModel(jobId: string, body: { axis?: SizeAxis; mm?: number; fit_to_bed?: boolean }) {
  return postJson<PrintReport>(`/model/${encodeURIComponent(jobId)}/scale`, body)
}

export function getPrinter() {
  return request<PrinterInfo>('/printer', { cache: 'no-store' })
}

export function sendToPrinter(jobId: string, start: boolean) {
  return postJson<{ uploaded: string; printer: string; sliced_to_gcode: boolean; started: boolean }>(
    `/model/${encodeURIComponent(jobId)}/print`,
    { start },
  )
}

export function getJobStatus(jobId: string) {
  return request<GenerationStatus>(`/status/${encodeURIComponent(jobId)}`, { cache: 'no-store' })
}

export function getModelGlbUrl(jobId: string) {
  return `${getApiBaseUrl()}/model/${encodeURIComponent(jobId)}`
}

export function getModelStlUrl(jobId: string) {
  return `${getApiBaseUrl()}/model/${encodeURIComponent(jobId)}/stl`
}

export function resolveModelUrl(modelUrl: string) {
  if (/^https?:\/\//i.test(modelUrl)) return modelUrl
  const base = getApiBaseUrl()
  const path = modelUrl.startsWith('/') ? modelUrl : `/${modelUrl}`
  if (!base) return path
  if (path === base || path.startsWith(`${base}/`)) {
    return path
  }
  return `${base}${path}`
}
