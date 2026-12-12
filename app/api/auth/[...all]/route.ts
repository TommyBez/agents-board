import { auth } from '@/lib/auth'
import { toNextJsHandler } from 'better-auth/next-js'

export const { GET, POST } = toNextJsHandler(async (request) => {
  const response = await auth.handler(request)
  // OAuth clients understand Retry-After. Preserve Better Auth's window and limit.
  const delay = response.headers.get('x-retry-after')
  if (response.status === 429 && delay && !response.headers.has('retry-after')) {
    response.headers.set('Retry-After', delay)
  }
  return response
})
