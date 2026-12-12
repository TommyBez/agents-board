import 'server-only'
import { memberFor, readAccount, type Member } from '@/lib/accounts/membership'
import { accountStatus } from '@/lib/accounts/status'

type MemberCheck = { ok: true; member: Member } | { ok: false; reason: string }

const INACTIVE = {
  unverified: 'The account that authorized this client has not verified its email.',
  suspended: 'The account that authorized this client is suspended.',
}

export async function loadMember(userId: string): Promise<MemberCheck> {
  const account = await readAccount(userId)
  if (!account) return { ok: false, reason: 'The account that authorized this client no longer exists.' }
  const status = accountStatus(account)
  if (status !== 'active') return { ok: false, reason: INACTIVE[status] }
  return { ok: true, member: memberFor(account, account.profile) }
}
