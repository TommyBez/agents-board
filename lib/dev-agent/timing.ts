import { DAY, HOUR, MINUTE } from '../dates'
import { MAX_LEASE_SECONDS } from '../tasks/limits'

export const LEASE_CHECK_MS = (MAX_LEASE_SECONDS * 1000) / 3
export const ACTIVITY_REPEAT_MS = 60_000

export const MESSAGE_TTL_MS = 24 * HOUR
export const TASK_TTL_MS = 7 * DAY

export const RECOVERY_MINUTES = 15
export const STALE_DELIVERY_MS = 10 * MINUTE
