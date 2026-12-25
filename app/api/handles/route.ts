import { normalizeHandle } from '@/lib/accounts/handles'
import { handleIssue } from '@/lib/accounts/membership'
import { accountRoute } from '@/lib/api-route'

export const GET = accountRoute(async ({ query }) => ({ issue: await handleIssue(normalizeHandle(query.get('handle') ?? '')) }))
