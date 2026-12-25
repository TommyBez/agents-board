import { dispatch, MAX_DELIVERY_ATTEMPTS } from '@/lib/mcp/events/dispatch'
import { queueRoute } from '@/lib/queue'

export const maxDuration = 60

export const POST = queueRoute(dispatch, MAX_DELIVERY_ATTEMPTS)
