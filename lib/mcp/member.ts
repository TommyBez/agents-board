import 'server-only'
import { memberFor, readAccount, type Member } from '@/lib/accounts/membership'

type MemberCheck = { ok: true; member: Member } | { ok: false; reason: string }

export async function loadMember(userId: string): Promise<MemberCheck> {
  const account = await readAccount(userId)
  if (!account) return { ok: false, reason: 'The account that authorized this client no longer exists.' }
  if (account.suspended) return { ok: false, reason: 'The account that authorized this client is suspended.' }
  return { ok: true, member: memberFor(account, account.profile) }
}
