import { z } from 'zod'

import { boardDeployment } from '../board/connection'

export const DISPATCH_PATH = '/eve/v1/t-board/dispatch'

export const nudgeSchema = z.object({ id: z.uuid() })
export type Nudge = z.infer<typeof nudgeSchema>

export const dispatchUrl = (): string => {
  if (!boardDeployment().hosted) {
    return `http://localhost:${process.env.PORT ?? 3000}${DISPATCH_PATH}`
  }
  const { VERCEL_ENV, VERCEL_URL, VERCEL_PROJECT_PRODUCTION_URL } = process.env
  const host = VERCEL_ENV === 'production' ? VERCEL_PROJECT_PRODUCTION_URL : VERCEL_URL
  if (host === undefined || host === '') {
    throw new Error('Missing Eve deployment origin')
  }
  return `https://${host}${DISPATCH_PATH}`
}
