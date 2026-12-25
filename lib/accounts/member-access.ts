export type MemberAction = 'suspend' | 'revoke' | 'reactivate'

export const MEMBER_ACTION_BUTTONS: Record<MemberAction, { label: string; danger?: true }> = {
  suspend: { label: 'Sospendi', danger: true },
  revoke: { label: 'Revoca accessi agenti', danger: true },
  reactivate: { label: 'Riattiva' },
}

export const memberAccessOptions = (suspended: boolean): readonly MemberAction[] => (suspended ? ['revoke', 'reactivate'] : ['suspend'])
