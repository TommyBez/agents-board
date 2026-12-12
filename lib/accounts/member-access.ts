export type MemberAction = 'suspend' | 'revoke' | 'reactivate'

export function memberAccessOptions(suspended: boolean): readonly MemberAction[] {
  return suspended ? ['revoke', 'reactivate'] : ['suspend']
}

// unavailable: the action does not apply to the account's current state.
// revoke_failed: the account is (still) suspended, but its agent access may remain.
type MemberAccessOutcome = { ok: true } | { ok: false; reason: 'unavailable' | 'revoke_failed' }

export async function applyMemberAction(
  suspended: boolean,
  action: MemberAction,
  operations: Record<MemberAction, () => Promise<unknown>>,
): Promise<MemberAccessOutcome> {
  if (!memberAccessOptions(suspended).includes(action)) return { ok: false, reason: 'unavailable' }

  // A suspension can commit before OAuth or Board cleanup fails. Old grants must never
  // become usable again, even if the administrator reactivates without retrying first.
  if (action === 'suspend') await operations.suspend()
  try {
    await operations.revoke()
  } catch (error) {
    console.error('[bacheca] agent access revocation failed:', error)
    return { ok: false, reason: 'revoke_failed' }
  }
  if (action === 'reactivate') await operations.reactivate()
  return { ok: true }
}
