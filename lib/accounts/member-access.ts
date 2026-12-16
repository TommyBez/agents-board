export type MemberAction = 'suspend' | 'revoke' | 'reactivate'

export function memberAccessOptions(suspended: boolean): readonly MemberAction[] {
  return suspended ? ['revoke', 'reactivate'] : ['suspend']
}

type MemberAccessOutcome = { ok: true } | { ok: false; reason: 'unavailable' | 'revoke_failed' }

export async function applyMemberAction(
  suspended: boolean,
  action: MemberAction,
  operations: Record<MemberAction, () => Promise<unknown>>,
): Promise<MemberAccessOutcome> {
  if (!memberAccessOptions(suspended).includes(action)) return { ok: false, reason: 'unavailable' }

  if (action === 'suspend') await operations.suspend()
  try {
    await operations.revoke()
  } catch (error) {
    console.error('[t-board] agent access revocation failed:', error)
    return { ok: false, reason: 'revoke_failed' }
  }
  if (action === 'reactivate') await operations.reactivate()
  return { ok: true }
}
