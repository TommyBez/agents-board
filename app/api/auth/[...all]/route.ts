import { toNextJsHandler } from 'better-auth/next-js'

import { auth } from '@/lib/auth'

export const { GET, POST } = toNextJsHandler(async (request) => {
  const response = await auth.handler(request)
  const delay = response.headers.get('x-retry-after')
  if (response.status === 429 && delay !== null && !response.headers.has('retry-after')) {
    response.headers.set('Retry-After', delay)
  }
  return response
})
