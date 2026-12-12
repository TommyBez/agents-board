import { dispatch, retryDelivery } from '@/lib/mcp/events/dispatch'
import { eventQueue } from '@/lib/mcp/events/queue'

export const runtime = 'nodejs'
export const maxDuration = 60

export const POST = eventQueue.handleCallback<string>((payload, metadata) => dispatch(payload, metadata.deliveryCount), {
  retry: retryDelivery,
  visibilityTimeoutSeconds: 90,
})
