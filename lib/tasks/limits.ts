// Eve imports this module by relative path: no 'server-only', no '@/' alias.
/** Tasks Board creates all or none of in one request. */
export const MAX_ATOMIC_PLAN = 15
/** Tasks MCP writes in resumable batches. */
export const MAX_RESUMABLE_PLAN = 100
export const MAX_NEEDS = 20
export const PLAN_KEY_PATTERN = /^[\w-]{1,32}$/

// Board caps a lease at 300 seconds.
export const MIN_LEASE_SECONDS = 30
export const MAX_LEASE_SECONDS = 300
/** The lease of a claim taken only to complete the task at once. */
export const DIRECT_COMPLETION_LEASE_SECONDS = 60
