export type MemberAction = 'suspend' | 'revoke' | 'reactivate'

export function memberAccessOptions(suspended: boolean): readonly MemberAction[] {
  return suspended ? ['revoke', 'reactivate'] : ['suspend']
}
