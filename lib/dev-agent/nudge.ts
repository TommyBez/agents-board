// Eve imports this module by relative path: no 'server-only', no '@/' alias.
// The app tells the agent that a dispatch is waiting. A nudge conveys no authority: the agent reads
// the dispatch the app stored after its session check.

export const DISPATCH_PATH = '/eve/v1/bacheca/dispatch'

const MAX_BODY = 256
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function nudgeBody(dispatchId: string): string {
  return JSON.stringify({ id: dispatchId })
}

/** The dispatch ID a nudge names, or why the request is refused. */
export function readNudge(raw: string): { id: string } | { error: 'too_large' | 'invalid' } {
  if (raw.length > MAX_BODY) return { error: 'too_large' }
  let id: unknown
  try {
    id = (JSON.parse(raw) as { id?: unknown } | null)?.id
  } catch {
    return { error: 'invalid' }
  }
  return typeof id === 'string' && UUID.test(id) ? { id } : { error: 'invalid' }
}
