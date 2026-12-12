/** Board shows a typing signal this long unless the writer posts first. */
export const TYPING_LEASE_SECONDS = 7
/** The composer repeats the signal while the person keeps typing, well before the lease lapses. */
export const TYPING_REPEAT_MS = 3_500
/** A signal that arrives later than this is stale; drop it. */
export const TYPING_TIMEOUT_MS = 3_000

/** Someone typing, or an agent's status, in a thread. */
export type LiveStatus = { thread: string; handle: string; status: string | null }

/** The typing signal names its thread in this header, never in a body: it carries no draft text. */
export const TYPING_THREAD_HEADER = 'x-bacheca-thread'
