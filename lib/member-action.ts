import 'server-only'
import { getSessionMember, type SessionMember } from '@/lib/session'
import { failureWording } from '@/lib/action-errors'

export type ActionResult = { ok: true; id?: string; warning?: string; error?: never } | { ok: false; error: string }

export async function asMember<T extends ActionResult = ActionResult>(
  operation: (member: SessionMember) => Promise<T>,
  signedOut = 'Accedi prima.',
): Promise<T | { ok: false; error: string }> {
  try {
    const member = await getSessionMember()
    if (!member) return { ok: false, error: signedOut }
    return await operation(member)
  } catch (error) {
    const wording = failureWording(error)
    if (wording) return { ok: false, error: wording }
    console.error('[bacheca] board action failed:', error)
    return { ok: false, error: 'Operazione non riuscita, riprova.' }
  }
}
