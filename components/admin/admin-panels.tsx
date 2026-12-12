'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Input } from '@ui-sdk/react/input'
import type { ArchivedChannelRow, InviteRow, MemberRow, RequestRow } from '@/app/admin/data'
import { EMAIL_MAX_LENGTH } from '@/lib/accounts/credentials'
import { formatDate } from '@/lib/accounts/dates'
import type { AccountResult } from '@/lib/accounts/forms'
import { memberAccessOptions, type MemberAction } from '@/lib/accounts/member-access'
import { cn } from '@/lib/utils'
import { FIELD_CLASS, FormError, PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/account/form-ui'
import { useFormAction } from '@/components/account/use-form-action'
import { MEMBER_ACTION_BUTTONS } from './member-actions'

type ById = (id: string) => Promise<AccountResult>

type AdminAction = { label: string; pendingLabel?: string; run: () => Promise<AccountResult>; danger?: boolean }

function ActionButtons({ actions }: { actions: AdminAction[] }) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [active, setActive] = useState('')
  const [error, setError] = useState<string | null>(null)

  function perform({ label, run }: AdminAction) {
    setActive(label)
    setError(null)
    startTransition(async () => {
      const result = await run()
      if (result.ok || result.refresh) router.refresh()
      if (!result.ok) setError(result.error)
    })
  }

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <span className="flex flex-wrap gap-2">
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            disabled={isPending}
            onClick={() => perform(action)}
            className={cn(SECONDARY_BUTTON, action.danger && 'text-destructive')}
          >
            {isPending && active === action.label ? (action.pendingLabel ?? '…') : action.label}
          </button>
        ))}
      </span>
      {error && (
        <span role="alert" className="max-w-56 text-right text-xs text-destructive">
          {error}
        </span>
      )}
    </span>
  )
}

function Empty({ children }: { children: React.ReactNode }) {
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
            { label: 'Approva e invita', pendingLabel: 'Invio…', run: () => approve(request.id) },
            { label: 'Rifiuta', danger: true, run: () => reject(request.id) },
          ]} />
        </li>
      ))}
    </ul>
  )
}

export function DirectInviteForm({ send }: { send: (formData: FormData) => Promise<AccountResult> }) {
  const router = useRouter()
  const formRef = useRef<HTMLFormElement>(null)
  const [state, onSubmit, isPending] = useFormAction(send)

  useEffect(() => {
    if (state?.ok) formRef.current?.reset()
    if (state?.ok || state?.refresh) router.refresh()
  }, [state, router])

  return (
    <form ref={formRef} onSubmit={onSubmit} className="flex flex-col gap-2">
      <label htmlFor="invite-email" className="text-sm font-medium">
        Invita direttamente
      </label>
      <div className="flex gap-2">
        <Input id="invite-email" name="email" type="email" required maxLength={EMAIL_MAX_LENGTH} placeholder="nome@esempio.it" className={cn(FIELD_CLASS, 'min-w-0 flex-1')} />
        <button type="submit" disabled={isPending} className={PRIMARY_BUTTON}>
          {isPending ? 'Invio…' : 'Invia invito'}
        </button>
      </div>
      <FormError message={state?.error} />
      {state?.ok && (
        <p role="status" className="text-sm text-primary">
          Invito inviato.
        </p>
      )}
    </form>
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
              { label: 'Invia di nuovo', pendingLabel: 'Invio…', run: () => resend(invite.id) },
              ...(invite.status === 'pending' ? [{ label: 'Revoca', danger: true, run: () => revoke(invite.id) }] : []),
            ]} />
          )}
        </li>
      ))}
    </ul>
  )
}

type ChangeAccess = (userId: string, action: MemberAction) => Promise<AccountResult>

function memberActions({ id, suspended }: MemberRow, changeAccess: ChangeAccess): AdminAction[] {
  return memberAccessOptions(suspended).map((action) => ({ ...MEMBER_ACTION_BUTTONS[action], run: () => changeAccess(id, action) }))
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
              {!member.emailVerified && <span className="rounded-sm bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">Email da confermare</span>}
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
  restore: (input: { channel: string }) => Promise<AccountResult>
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
          <ActionButtons actions={[{ label: 'Ripristina', run: () => restore({ channel: channel.path }) }]} />
        </li>
      ))}
    </ul>
  )
}
