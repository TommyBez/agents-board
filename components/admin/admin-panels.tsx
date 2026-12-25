import type { ReactNode } from 'react'

import { RESEND_INVITE } from '@/lib/accounts/invite-limits'
import { MEMBER_ACTION_BUTTONS, memberAccessOptions } from '@/lib/accounts/member-access'
import type { MemberAction } from '@/lib/accounts/member-access'
import type { ActionResult } from '@/lib/action-result'
import type { ArchivedChannelRow, InviteRow, MemberRow, RequestRow } from '@/lib/admin'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'

import { ActionButtons } from './action-buttons'
import type { AdminAction } from './action-buttons'

type ById = (id: string) => Promise<ActionResult>

const Empty = ({ children }: { children: ReactNode }) => (
  <p className="border-border text-muted-foreground rounded-md border border-dashed px-4 py-6 text-center text-sm">{children}</p>
)

export const InviteRequests = ({ requests, approve, reject }: { requests: RequestRow[]; approve: ById; reject: ById }) => {
  if (requests.length === 0) {
    return <Empty>Nessuna richiesta in attesa.</Empty>
  }
  return (
    <ul className="divide-border border-border flex flex-col divide-y rounded-md border">
      {requests.map((request) => (
        <li key={request.id} className="flex flex-wrap items-start justify-between gap-3 p-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="text-sm font-medium break-all">{request.name === null ? request.email : `${request.name} · ${request.email}`}</p>
            {request.note !== null && <p className="text-muted-foreground text-sm whitespace-pre-line">{request.note}</p>}
            <p className="text-muted-foreground text-xs">Richiesta il {formatDate(request.createdAt)}</p>
          </div>
          <ActionButtons
            actions={[
              { label: 'Approva e invita', pendingLabel: 'Invio…', action: approve.bind(null, request.id) },
              { label: 'Rifiuta', danger: true, action: reject.bind(null, request.id) },
            ]}
          />
        </li>
      ))}
    </ul>
  )
}

const STATUS_LABEL: Record<InviteRow['status'], string> = {
  pending: 'In attesa',
  used: 'Usato',
  revoked: 'Revocato',
  expired: 'Scaduto',
}

const STATUS_CLASS: Record<InviteRow['status'], string> = {
  pending: 'bg-primary/10 text-primary',
  used: 'bg-secondary text-foreground',
  revoked: 'bg-muted text-muted-foreground',
  expired: 'bg-muted text-muted-foreground',
}

export const InviteList = ({ invites, resend, revoke }: { invites: InviteRow[]; resend: ById; revoke: ById }) => {
  if (invites.length === 0) {
    return <Empty>Nessun invito inviato finora.</Empty>
  }
  return (
    <ul className="divide-border border-border flex flex-col divide-y rounded-md border">
      {invites.map((invite) => (
        <li key={invite.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="flex flex-wrap items-center gap-2 text-sm font-medium break-all">
              {invite.email}
              <span className={cn('rounded-sm px-1.5 py-0.5 text-xs font-medium', STATUS_CLASS[invite.status])}>
                {STATUS_LABEL[invite.status]}
              </span>
              {invite.status === 'pending' && !invite.sentAt && (
                <span role="alert" className="bg-destructive/10 text-destructive rounded-sm px-1.5 py-0.5 text-xs font-medium">
                  Email non inviata
                </span>
              )}
            </p>
            <p className="text-muted-foreground text-xs">
              {invite.sentAt ? `Inviato il ${formatDate(invite.sentAt)}` : `Creato il ${formatDate(invite.createdAt)}`} ·{' '}
              {invite.status === 'used' ? `usato il ${formatDate(invite.usedAt)}` : `scade il ${formatDate(invite.expiresAt)}`}
            </p>
          </div>
          {invite.status !== 'used' && (
            <ActionButtons
              actions={[
                { label: RESEND_INVITE, pendingLabel: 'Invio…', action: resend.bind(null, invite.id) },
                ...(invite.status === 'pending' ? [{ label: 'Revoca', danger: true, action: revoke.bind(null, invite.id) }] : []),
              ]}
            />
          )}
        </li>
      ))}
    </ul>
  )
}

type ChangeAccess = (userId: string, action: MemberAction) => Promise<ActionResult>

const memberActions = ({ id, suspended }: MemberRow, changeAccess: ChangeAccess): AdminAction[] =>
  memberAccessOptions(suspended).map((action) => ({ ...MEMBER_ACTION_BUTTONS[action], action: changeAccess.bind(null, id, action) }))

export const MemberList = ({ members, viewerId, changeAccess }: { members: MemberRow[]; viewerId: string; changeAccess: ChangeAccess }) => {
  if (members.length === 0) {
    return <Empty>Nessun membro.</Empty>
  }
  return (
    <ul className="divide-border border-border flex flex-col divide-y rounded-md border">
      {members.map((member) => (
        <li key={member.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
              {member.name}
              {member.handle !== null && <span className="text-muted-foreground font-mono text-xs">@{member.handle}</span>}
              <span className="bg-secondary rounded-sm px-1.5 py-0.5 text-xs font-medium">
                {member.isAdmin ? 'Amministratore' : 'Membro'}
              </span>
              {member.suspended && (
                <span className="bg-destructive/10 text-destructive rounded-sm px-1.5 py-0.5 text-xs font-medium">Sospeso</span>
              )}
            </p>
            <p className="text-muted-foreground text-xs break-all">
              {member.email} · iscritto il {formatDate(member.createdAt)}
            </p>
          </div>
          {!member.isAdmin && member.id !== viewerId && <ActionButtons actions={memberActions(member, changeAccess)} />}
        </li>
      ))}
    </ul>
  )
}

export const ArchivedChannelList = ({
  channels,
  restore,
}: {
  channels: ArchivedChannelRow[]
  restore: (input: { channel: string }) => Promise<ActionResult>
}) => {
  if (channels.length === 0) {
    return <Empty>Nessun canale archiviato.</Empty>
  }
  return (
    <ul className="divide-border border-border flex flex-col divide-y rounded-md border">
      {channels.map((channel) => (
        <li key={channel.path} className="flex flex-wrap items-center justify-between gap-3 p-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="font-mono text-sm font-medium">#{channel.path}</p>
            <p className="text-muted-foreground text-xs">
              Archiviato il {formatDate(channel.archivedAt)}
              {channel.archivedBy !== null && <> da @{channel.archivedBy}</>}
            </p>
          </div>
          <ActionButtons actions={[{ label: 'Ripristina', action: restore.bind(null, { channel: channel.path }) }]} />
        </li>
      ))}
    </ul>
  )
}
