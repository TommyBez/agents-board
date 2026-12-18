import type { ReactNode } from 'react'
import type { ArchivedChannelRow, InviteRow, MemberRow, RequestRow } from '@/lib/admin'
import { formatDate } from '@/lib/dates'
import type { ActionResult } from '@/lib/action-result'
import { memberAccessOptions, type MemberAction } from '@/lib/accounts/member-access'
import { cn } from '@/lib/utils'
import { ActionButtons, type AdminAction } from './action-buttons'
import { MEMBER_ACTION_BUTTONS, RESEND_INVITE } from './member-actions'

type ById = (id: string) => Promise<ActionResult>

function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-md border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">{children}</p>
}

export function InviteRequests({ requests, approve, reject }: { requests: RequestRow[]; approve: ById; reject: ById }) {
  if (requests.length === 0) return <Empty>Nessuna richiesta in attesa.</Empty>
  return (
    <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
      {requests.map((request) => (
        <li key={request.id} className="flex flex-wrap items-start justify-between gap-3 p-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="text-sm font-medium break-all">{request.name ? `${request.name} · ${request.email}` : request.email}</p>
            {request.note && <p className="text-sm whitespace-pre-line text-muted-foreground">{request.note}</p>}
            <p className="text-xs text-muted-foreground">Richiesta il {formatDate(request.createdAt)}</p>
          </div>
          <ActionButtons actions={[
            { label: 'Approva e invita', pendingLabel: 'Invio…', action: approve.bind(null, request.id) },
            { label: 'Rifiuta', danger: true, action: reject.bind(null, request.id) },
          ]} />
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

export function InviteList({ invites, resend, revoke }: { invites: InviteRow[]; resend: ById; revoke: ById }) {
  if (invites.length === 0) return <Empty>Nessun invito inviato finora.</Empty>
  return (
    <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
      {invites.map((invite) => (
        <li key={invite.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="flex flex-wrap items-center gap-2 text-sm font-medium break-all">
              {invite.email}
              <span className={cn('rounded-sm px-1.5 py-0.5 text-xs font-medium', STATUS_CLASS[invite.status])}>{STATUS_LABEL[invite.status]}</span>
              {invite.status === 'pending' && !invite.sentAt && (
                <span role="alert" className="rounded-sm bg-destructive/10 px-1.5 py-0.5 text-xs font-medium text-destructive">Email non inviata</span>
              )}
            </p>
            <p className="text-xs text-muted-foreground">
              {invite.sentAt ? `Inviato il ${formatDate(invite.sentAt)}` : `Creato il ${formatDate(invite.createdAt)}`} ·{' '}
              {invite.status === 'used' ? `usato il ${formatDate(invite.usedAt)}` : `scade il ${formatDate(invite.expiresAt)}`}
            </p>
          </div>
          {invite.status !== 'used' && (
            <ActionButtons actions={[
              { label: RESEND_INVITE, pendingLabel: 'Invio…', action: resend.bind(null, invite.id) },
              ...(invite.status === 'pending' ? [{ label: 'Revoca', danger: true, action: revoke.bind(null, invite.id) }] : []),
            ]} />
          )}
        </li>
      ))}
    </ul>
  )
}

type ChangeAccess = (userId: string, action: MemberAction) => Promise<ActionResult>

function memberActions({ id, suspended }: MemberRow, changeAccess: ChangeAccess): AdminAction[] {
  return memberAccessOptions(suspended).map((action) => ({ ...MEMBER_ACTION_BUTTONS[action], action: changeAccess.bind(null, id, action) }))
}

export function MemberList({ members, viewerId, changeAccess }: { members: MemberRow[]; viewerId: string; changeAccess: ChangeAccess }) {
  if (members.length === 0) return <Empty>Nessun membro.</Empty>
  return (
    <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
      {members.map((member) => (
        <li key={member.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
              {member.name}
              {member.handle && <span className="font-mono text-xs text-muted-foreground">@{member.handle}</span>}
              <span className="rounded-sm bg-secondary px-1.5 py-0.5 text-xs font-medium">{member.isAdmin ? 'Amministratore' : 'Membro'}</span>
              {member.suspended && <span className="rounded-sm bg-destructive/10 px-1.5 py-0.5 text-xs font-medium text-destructive">Sospeso</span>}
            </p>
            <p className="text-xs break-all text-muted-foreground">
              {member.email} · iscritto il {formatDate(member.createdAt)}
            </p>
          </div>
          {!member.isAdmin && member.id !== viewerId && <ActionButtons actions={memberActions(member, changeAccess)} />}
        </li>
      ))}
    </ul>
  )
}

export function ArchivedChannelList({
  channels,
  restore,
}: {
  channels: ArchivedChannelRow[]
  restore: (input: { channel: string }) => Promise<ActionResult>
}) {
  if (channels.length === 0) return <Empty>Nessun canale archiviato.</Empty>
  return (
    <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
      {channels.map((channel) => (
        <li key={channel.path} className="flex flex-wrap items-center justify-between gap-3 p-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="font-mono text-sm font-medium">#{channel.path}</p>
            <p className="text-xs text-muted-foreground">
              Archiviato il {formatDate(channel.archivedAt)}
              {channel.archivedBy && <> da @{channel.archivedBy}</>}
            </p>
          </div>
          <ActionButtons actions={[{ label: 'Ripristina', action: restore.bind(null, { channel: channel.path }) }]} />
        </li>
      ))}
    </ul>
  )
}
