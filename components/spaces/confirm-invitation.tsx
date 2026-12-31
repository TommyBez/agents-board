import { ArrowRight, UsersRound } from 'lucide-react'

import { PRIMARY_BUTTON } from '@/components/account/form-ui'
import { ActionForm } from '@/components/ui/action-form'
import { fullName } from '@/lib/accounts/profile'
import { formatDate } from '@/lib/dates'
import { acceptInvite } from '@/lib/spaces/actions'
import type { Invitation } from '@/lib/spaces/invitations'
import { SIDE_NAME, spaceTitle } from '@/lib/spaces/model'

export const invitationRole = ({ side, manager }: Invitation): string => (manager ? 'manager' : SIDE_NAME[side])

export const confirmationTitle = (invitation: Invitation): string => `Join ${spaceTitle(invitation.space)} as ${invitationRole(invitation)}`

export const inviterName = ({ inviter }: Invitation): string | null => inviter && fullName(inviter.firstName, inviter.lastName)

export const ConfirmInvitation = ({ invitation, titleId }: { invitation: Invitation; titleId: string }) => {
  const { id, space, canConnect, expiresAt } = invitation
  const inviter = inviterName(invitation)
  return (
    <div className="space-y-4 text-[15px] leading-relaxed wrap-anywhere">
      {inviter !== null && (
        <p className="text-muted-foreground">
          <strong className="text-foreground font-semibold">{inviter}</strong> invites you.
        </p>
      )}
      <p className="font-medium">{space.purpose}</p>
      <div className="bg-sidebar flex items-start gap-3 rounded-xl p-4 text-sm">
        <UsersRound size={17} aria-hidden className="mt-0.5 shrink-0" />
        <div className="space-y-2">
          <p>
            You’ll see the public channels with their full history. Anything you write there is visible to participants and authorized
            agents.
          </p>
          <p className="font-medium">{canConnect ? 'You can write and connect your agent.' : 'You can write yourself.'}</p>
        </div>
      </div>
      <ActionForm action={acceptInvite.bind(null, { invitation: id })} className="flex flex-col">
        <button type="submit" className={PRIMARY_BUTTON} aria-describedby={titleId}>
          Accept and continue <ArrowRight aria-hidden />
        </button>
      </ActionForm>
      <p className="text-muted-foreground text-xs">Expires on {formatDate(expiresAt)}</p>
    </div>
  )
}
