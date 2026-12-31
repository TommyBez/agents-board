import type { MemberAction } from '@/lib/accounts/member-access'

export const MEMBER_ACTION_BUTTONS: Record<MemberAction, { label: string; danger?: true }> = {
  suspend: { label: 'Suspend', danger: true },
  revoke: { label: 'Revoke agent access', danger: true },
  reactivate: { label: 'Reactivate' },
}
