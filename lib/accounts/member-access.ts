import type { AccountResult } from './forms'

const revoke = { action: 'revoke', label: 'Revoca accessi agenti', danger: true } as const
const suspended = [revoke, { action: 'reactivate', label: 'Riattiva' }] as const
const active = [{ action: 'suspend', label: 'Sospendi', danger: true }] as const

export function memberAccessOptions(banned: boolean) {
  return banned ? suspended : active
}

export type MemberAction = ReturnType<typeof memberAccessOptions>[number]['action']

export async function applyMemberAction(
  banned: boolean,
  action: MemberAction,
  operations: Record<MemberAction, () => Promise<unknown>>,
): Promise<AccountResult> {
  if (!memberAccessOptions(banned).some((option) => option.action === action)) {
    return { ok: false, error: 'Operazione non disponibile per questo account.', refresh: true }
  }

  // A suspension can commit before OAuth or Board cleanup fails. Old grants must never
  // become usable again, even if the administrator reactivates without retrying first.
  if (action === 'suspend') await operations.suspend()
  try {
    await operations.revoke()
  } catch (error) {
    console.error('[bacheca] agent access revocation failed:', error)
    return { ok: false, refresh: true, error: `L’account resta sospeso. La revoca degli accessi degli agenti non è riuscita. Premi «${revoke.label}» per riprovare.` }
  }
  if (action === 'reactivate') await operations.reactivate()
  return { ok: true }
}
