import 'server-only'
import { verifyOAuthQueryParams } from '@better-auth/oauth-provider'

import { auth } from '@/lib/auth'
import { spaceReturn } from '@/lib/spaces/routes'

export type PageParams = Record<string, string | string[] | undefined>

export const readAuthorization = async (page: PageParams) => {
  const params = new URLSearchParams(Object.entries(page).flatMap(([key, values]) => [values ?? []].flat().map((value) => [key, value])))
  if (!params.has('sig')) {
    return { state: 'absent', query: null, target: spaceReturn(page) } as const
  }
  const query = params.toString()
  const { secret } = await auth.$context
  const valid = await verifyOAuthQueryParams(query, secret)
  return { state: valid ? 'valid' : 'invalid', query: valid ? query : null, target: null } as const
}
