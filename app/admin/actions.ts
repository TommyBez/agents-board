'use server'

import { refresh } from 'next/cache'

import { approveRequest, rejectRequest } from '@/lib/accounts/invite-requests'
import type { MemberAction } from '@/lib/accounts/member-access'
import { changeMemberAccess } from '@/lib/accounts/suspension'
import { inviteByEmail, resendInvite, revokeInvite } from '@/lib/accounts/workspace-invitations'
import type { ActionResult } from '@/lib/action-result'
import { field } from '@/lib/form-data'
import { runAction } from '@/lib/run-action'
import type { SessionMember } from '@/lib/session'
import { UserError } from '@/lib/user-error'

const administer = async (
  target: string,
  change: (target: string, admin: SessionMember) => Promise<void>,
  failure?: string
): Promise<ActionResult> =>
  await runAction(
    'administrator',
    async (me) => {
      try {
        await change(target, me)
      } catch (error) {
        if (error instanceof UserError) {
          refresh()
        }
        throw error
      }
      refresh()
      return { ok: true }
    },
    { otherwise: failure }
  )

const INVITE_FAILED = 'Operazione sugli inviti non riuscita, riprova.'

export const approveInviteRequest = async (requestId: string): Promise<ActionResult> =>
  await administer(requestId, approveRequest, INVITE_FAILED)

export const rejectInviteRequest = async (requestId: string): Promise<ActionResult> => await administer(requestId, rejectRequest)

export const sendDirectInvite = async (formData: FormData): Promise<ActionResult> =>
  await administer(field(formData, 'email'), inviteByEmail, INVITE_FAILED)

export const resendInviteAction = async (inviteId: string): Promise<ActionResult> => await administer(inviteId, resendInvite, INVITE_FAILED)

export const revokeInviteAction = async (inviteId: string): Promise<ActionResult> => await administer(inviteId, revokeInvite)

export const changeAccess = async (userId: string, action: MemberAction): Promise<ActionResult> =>
  await administer(userId, async (target) => {
    await changeMemberAccess(target, action)
  })
