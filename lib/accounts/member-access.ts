export type MemberAction = 'suspend' | 'revoke' | 'reactivate'

export const memberAccessOptions = (suspended: boolean): readonly MemberAction[] => (suspended ? ['revoke', 'reactivate'] : ['suspend'])
