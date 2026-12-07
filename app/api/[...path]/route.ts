import { connection, type NextRequest } from 'next/server'

function getBackendOrigin(): string {
  return (
    process.env.BACKEND_URL?.trim() ||
    process.env.NEXT_PUBLIC_API_BASE_URL?.trim() ||
    'http://127.0.0.1:8000'
  )
}

async function proxyToBackend(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  await connection()

  const { path } = await context.params
  const backendOrigin = getBackendOrigin()
  const baseUrl = backendOrigin.endsWith('/') ? backendOrigin : `${backendOrigin}/`
  const targetPath = `api/${path.map(encodeURIComponent).join('/')}`
  const targetUrl = new URL(targetPath, baseUrl)
  targetUrl.search = request.nextUrl.search

  const headers = new Headers()
  const contentType = request.headers.get('content-type')
  if (contentType) headers.set('content-type', contentType)
  const accept = request.headers.get('accept')
  if (accept) headers.set('accept', accept)

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD'

  try {
    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
      ...(hasBody ? ({ duplex: 'half' } as RequestInit) : {}),
      signal: request.signal,
      cache: 'no-store',
    })

    const responseHeaders = new Headers()
    for (const name of ['content-type', 'content-length', 'content-disposition', 'cache-control']) {
      const value = upstream.headers.get(name)
      if (value) responseHeaders.set(name, value)
    }

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    })
  } catch {
    return Response.json(
      { detail: 'Could not reach the backend service.' },
      { status: 502 },
    )
  }
}

export const GET = proxyToBackend
export const HEAD = proxyToBackend
export const POST = proxyToBackend
export const PUT = proxyToBackend
export const PATCH = proxyToBackend
export const DELETE = proxyToBackend
