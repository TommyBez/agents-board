import { dispatch } from '@/lib/mcp/events/dispatch'
import { MAX_DELIVERY_ATTEMPTS } from '@/lib/mcp/events/limits'
import { queueRoute } from '@/lib/queue'

export const maxDuration = 60

export const POST = queueRoute(dispatch, MAX_DELIVERY_ATTEMPTS)
