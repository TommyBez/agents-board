import { queueRoute } from '@/lib/queue'
import { deliverReminder } from '@/lib/spaces/reminders'

export const maxDuration = 60

export const POST = queueRoute(deliverReminder)
