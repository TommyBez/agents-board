'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Input } from '@ui-sdk/react/input'
import {
  approveInviteRequest,
  rejectInviteRequest,
  resendInviteAction,
  revokeInviteAction,
  sendDirectInvite,
  setMemberSuspended,
  type AccountResult,
} from '@/app/account-actions'
import { restoreChannel } from '@/app/actions'
import { FIELD_CLASS, FormError, PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/onboarding/form-ui'
import { useFormAction } from '@/components/onboarding/use-form-action'
import { cn } from '@/lib/utils'

const dateFormat = new Intl.DateTimeFormat('it-IT', { dateStyle: 'medium', timeStyle: 'short' })

function formatDate(iso: string | null): string {
  return iso ? dateFormat.format(new Date(iso)) : '—'
}

/** A button that runs one server action, refreshes the page on success and shows its error inline. */
function ActionButton({ label, pendingLabel, run, danger }: { label: string; pendingLabel: string; run: () => Promise<AccountResult>; danger?: boolean }) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={isPending}
        onClick={() =>
          startTransition(async () => {
            setError(null)
            const result = await run()
            if (result.ok || result.refresh) router.refresh()
            if (!result.ok) setError(result.error ?? 'Operazione non riuscita.')
          })
        }
        className={cn(SECONDARY_BUTTON, danger && 'text-destructive')}
      >
        {isPending ? pendingLabel : label}
      </button>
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

export interface RequestRow {
  id: string
  email: string
  name: string | null
  note: string | null
  createdAt: string
}

export function InviteRequests({ requests }: { requests: RequestRow[] }) {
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
          <div className="flex gap-2">
            <ActionButton label="Approva e invita" pendingLabel="Invio…" run={() => approveInviteRequest(request.id)} />
            <ActionButton label="Rifiuta" pendingLabel="…" danger run={() => rejectInviteRequest(request.id)} />
          </div>
        </li>
      ))}
    </ul>
  )
}

export function DirectInviteForm() {
  const router = useRouter()
  const formRef = useRef<HTMLFormElement>(null)
  const [state, onSubmit, isPending] = useFormAction(sendDirectInvite)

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
        <Input id="invite-email" name="email" type="email" required maxLength={254} placeholder="nome@esempio.it" className={cn(FIELD_CLASS, 'min-w-0 flex-1')} />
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

export interface InviteRow {
  id: string
  email: string
  status: 'pending' | 'used' | 'revoked' | 'expired'
  createdAt: string
  expiresAt: string
  usedAt: string | null
  /** False when the email with the link could not be sent. */
  sent: boolean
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

export function InviteList({ invites }: { invites: InviteRow[] }) {
  if (invites.length === 0) return <Empty>Nessun invito inviato finora.</Empty>
  return (
    <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
      {invites.map((invite) => (
        <li key={invite.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="flex flex-wrap items-center gap-2 text-sm font-medium break-all">
              {invite.email}
              <span className={cn('rounded-sm px-1.5 py-0.5 text-xs font-medium', STATUS_CLASS[invite.status])}>{STATUS_LABEL[invite.status]}</span>
              {invite.status === 'pending' && !invite.sent && (
                <span className="rounded-sm bg-destructive/10 px-1.5 py-0.5 text-xs font-medium text-destructive">Email non inviata</span>
              )}
            </p>
            <p className="text-xs text-muted-foreground">
              Inviato il {formatDate(invite.createdAt)} ·{' '}
              {invite.status === 'used' ? `usato il ${formatDate(invite.usedAt)}` : `scade il ${formatDate(invite.expiresAt)}`}
            </p>
          </div>
          {invite.status !== 'used' && (
            <div className="flex gap-2">
              <ActionButton label="Invia di nuovo" pendingLabel="Invio…" run={() => resendInviteAction(invite.id)} />
              {invite.status === 'pending' && <ActionButton label="Revoca" pendingLabel="…" danger run={() => revokeInviteAction(invite.id)} />}
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}

export interface MemberRow {
  id: string
  email: string
  name: string
  handle: string | null
  role: 'admin' | 'user'
  banned: boolean
  emailVerified: boolean
  createdAt: string
}

export function MemberList({ members, viewerId }: { members: MemberRow[]; viewerId: string }) {
  if (members.length === 0) return <Empty>Nessun membro.</Empty>
  return (
    <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
      {members.map((member) => (
        <li key={member.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
              {member.name}
              {member.handle && <span className="font-mono text-xs text-muted-foreground">@{member.handle}</span>}
              <span className="rounded-sm bg-secondary px-1.5 py-0.5 text-xs font-medium">{member.role === 'admin' ? 'Amministratore' : 'Membro'}</span>
              {member.banned && <span className="rounded-sm bg-destructive/10 px-1.5 py-0.5 text-xs font-medium text-destructive">Sospeso</span>}
              {!member.emailVerified && <span className="rounded-sm bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">Email da confermare</span>}
            </p>
            <p className="text-xs break-all text-muted-foreground">
              {member.email} · iscritto il {formatDate(member.createdAt)}
            </p>
          </div>
          {member.role !== 'admin' && member.id !== viewerId && (
            <ActionButton
              label={member.banned ? 'Riattiva' : 'Sospendi'}
              pendingLabel="…"
              danger={!member.banned}
              run={() => setMemberSuspended(member.id, !member.banned)}
            />
          )}
        </li>
      ))}
    </ul>
  )
}

export interface ArchivedChannelRow {
  path: string
  archivedAt: string
  archivedBy: string | null
}

export function ArchivedChannelList({ channels }: { channels: ArchivedChannelRow[] }) {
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
          <ActionButton label="Ripristina" pendingLabel="…" run={() => restoreChannel({ channel: channel.path })} />
        </li>
      ))}
    </ul>
  )
}
