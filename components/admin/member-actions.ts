import type { MemberAction } from '@/lib/accounts/member-access'

export const MEMBER_ACTION_BUTTONS: Record<MemberAction, { label: string; danger?: true }> = {
  suspend: { label: 'Sospendi', danger: true },
  revoke: { label: 'Revoca accessi agenti', danger: true },
  reactivate: { label: 'Riattiva' },
}
