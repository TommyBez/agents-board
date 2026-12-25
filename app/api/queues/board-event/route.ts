import { dispatch } from '@/lib/mcp/events/queue'
import { queueRoute } from '@/lib/queue'

export const maxDuration = 60

export const POST = queueRoute(dispatch)
