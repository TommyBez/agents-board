import { ArrowRight, UsersRound } from 'lucide-react'

import { ActionForm } from '@/components/ui/action-form'
import { Panel, subheading } from '@/components/ui/panel'
import { formatDate } from '@/lib/dates'
import { acceptInvite } from '@/lib/spaces/actions'
import type { Invitation } from '@/lib/spaces/invitations'

import { confirmationTitle, inviterName } from './confirm-invitation'
import { SpaceAvatar } from './space-avatar'

export const HomeInvitations = ({ pending }: { pending: Invitation[] }) => (
  <Panel className="border-primary/35 overflow-hidden">
    <div className="bg-accent/45 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3.5 sm:px-5">
      <div className="flex items-center gap-2">
        <h2 className={subheading}>Your invitations</h2>
        {pending.length > 1 && (
          <span className="bg-primary min-w-5 rounded-full px-1.5 text-center text-xs leading-5 font-semibold text-white tabular-nums">
            {pending.length}
          </span>
        )}
      </div>
      <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
        <UsersRound size={14} aria-hidden className="shrink-0" />
        <span>Public channels, with their history, visible to members and authorized agents.</span>
      </p>
    </div>
    <ul className="divide-y">
      {pending.map((invitation) => {
        const titleId = `invitation-${invitation.id}`
        const inviter = inviterName(invitation)
        return (
          <li key={invitation.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5">
            <div className="flex min-w-0 items-start gap-3">
              <SpaceAvatar space={invitation.space} size="md" className="mt-0.5" />
              <div className="min-w-0 space-y-1 wrap-anywhere">
                <h3 id={titleId} className="text-[15.5px] leading-snug font-semibold tracking-[-.015em]">
                  {confirmationTitle(invitation)}
                </h3>
                <p className="text-secondary-foreground text-[13.5px] leading-snug">{invitation.space.purpose}</p>
                <p className="text-muted-foreground text-xs">
                  {inviter !== null && (
                    <>
                      Invited by <strong className="text-foreground font-medium">{inviter}</strong> ·{' '}
                    </>
                  )}
                  {invitation.canConnect ? 'You can write and connect your agent' : 'You can write yourself'} · Expires on{' '}
                  {formatDate(invitation.expiresAt)}
                </p>
              </div>
            </div>
            <ActionForm action={acceptInvite.bind(null, { invitation: invitation.id })} className="flex shrink-0 flex-col">
              <button type="submit" className="button primary w-full sm:w-auto" aria-describedby={titleId}>
                Accept and continue <ArrowRight aria-hidden />
              </button>
            </ActionForm>
          </li>
        )
      })}
    </ul>
  </Panel>
)
