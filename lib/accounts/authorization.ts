import 'server-only'
import { verifyOAuthQueryParams } from '@better-auth/oauth-provider'

import { auth } from '@/lib/auth'

export type PageParams = Record<string, string | string[] | undefined>
type Authorization = { state: 'absent' | 'invalid'; query: null } | { state: 'valid'; query: string }

export const readAuthorization = async (page: PageParams): Promise<Authorization> => {
  const params = new URLSearchParams(Object.entries(page).flatMap(([key, values]) => [values ?? []].flat().map((value) => [key, value])))
  if (!params.has('sig')) {
    return { state: 'absent', query: null }
  }
  const query = params.toString()
  const { secret } = await auth.$context
  const valid = await verifyOAuthQueryParams(query, secret)
  return valid ? { state: 'valid', query } : { state: 'invalid', query: null }
}
