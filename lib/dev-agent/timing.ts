import { MAX_LEASE_SECONDS } from '../tasks/limits'

const MINUTE_MS = 60_000
const DAY_MS = 24 * 60 * MINUTE_MS

export const LEASE_CHECK_MS = (MAX_LEASE_SECONDS * 1000) / 3

export const MESSAGE_TTL_MS = DAY_MS
export const TASK_TTL_MS = 7 * DAY_MS

export const RECOVERY_MINUTES = 15

export const STALE_DELIVERY_MS = 10 * MINUTE_MS

export const STALE_THINKING_MS = 20 * MINUTE_MS

export const NUDGE_TIMEOUT_MS = 30_000

export const ADMIN_FACTS_TTL_MS = 5_000
