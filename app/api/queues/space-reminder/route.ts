import { retryDelivery } from '@/lib/mcp/events/dispatch'
import { eventQueue } from '@/lib/mcp/events/queue'
import { deliverReminder } from '@/lib/spaces/reminders'

export const runtime = 'nodejs'
export const maxDuration = 60
export const POST = eventQueue.handleCallback<string>((payload) => deliverReminder(payload), {
  retry: retryDelivery,
  visibilityTimeoutSeconds: 90,
})
