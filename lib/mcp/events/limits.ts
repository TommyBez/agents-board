// The subscription limits docs/mcp-events.md promises to clients.

/** Active or pending subscriptions per OAuth grant. */
export const MAX_SUBSCRIPTIONS = 32
/** How long a pending challenge holds its place in that quota. */
export const RESERVATION_MS = 30_000
/** How long after activation a refresh can reuse the proof of the same live endpoint and secret. */
export const PROOF_REUSE_MS = 60 * 60 * 1000
/** Delivery attempts of one event before its subscription pauses. */
export const MAX_DELIVERY_ATTEMPTS = 9
/** Receiver answers that end the retries of one event. */
export const FINAL_STATUSES: readonly number[] = [410, 413]
