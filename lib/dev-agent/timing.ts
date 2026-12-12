// Eve imports this module by relative path: no 'server-only', no '@/' alias.
// The app and the agent share these clocks, and several only work relative to each other.
import { MAX_LEASE_SECONDS } from '../tasks/limits'

const MINUTE_MS = 60_000
const DAY_MS = 24 * 60 * MINUTE_MS

/** Dev renews in its lease's final third; checking once per third always lands there. */
export const LEASE_CHECK_MS = (MAX_LEASE_SECONDS * 1000) / 3

/** How long an administrator's authorization stays usable. */
export const MESSAGE_TTL_MS = DAY_MS
export const TASK_TTL_MS = 7 * DAY_MS

/** The Hobby plan's shortest cron interval: recovery retries lost nudges at this cadence. */
export const RECOVERY_MINUTES = 15

/** A delivery attempt this old is presumed lost, so the next recovery may retry it. Shorter than the recovery interval. */
export const STALE_DELIVERY_MS = 10 * MINUTE_MS

/** A thinking reaction this old is cleared by recovery: longer than a stale delivery, so live turns keep theirs. */
export const STALE_THINKING_MS = 20 * MINUTE_MS

/** The app waits this long for the agent to accept a nudge before leaving it to recovery. */
export const NUDGE_TIMEOUT_MS = 30_000

/** Hooks and per-call approval in one turn may share an administrator lookup for this long. */
export const ADMIN_FACTS_TTL_MS = 5_000
