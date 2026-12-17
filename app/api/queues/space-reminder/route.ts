import { queueRoute } from '@/lib/queue'
import { deliverReminder, MAX_REMINDER_ATTEMPTS } from '@/lib/spaces/reminders'

export const maxDuration = 60

export const POST = queueRoute(deliverReminder, MAX_REMINDER_ATTEMPTS)
