import 'server-only'
import { verifyOAuthQueryParams } from '@better-auth/oauth-provider'
import { auth } from '@/lib/auth'

export type PageParams = Record<string, string | string[] | undefined>
type Authorization = { state: 'absent' | 'invalid'; query: null } | { state: 'valid'; query: string }

export async function readAuthorization(page: PageParams): Promise<Authorization> {
  const params = new URLSearchParams(Object.entries(page).flatMap(([key, values]) => [values ?? []].flat().map((value) => [key, value])))
  if (!params.has('sig')) return { state: 'absent', query: null }
  const query = params.toString()
  const valid = await verifyOAuthQueryParams(query, (await auth.$context).secret)
  return valid ? { state: 'valid', query } : { state: 'invalid', query: null }
}
