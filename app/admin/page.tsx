import type { Metadata } from 'next'
import { Suspense } from 'react'
import type { ComponentProps, ReactNode } from 'react'

import { AccountMenu } from '@/components/account/account-menu'
import { ListSkeleton } from '@/components/account/skeletons'
import { ActionButtons } from '@/components/admin/action-buttons'
import type { AdminAction } from '@/components/admin/action-buttons'
import { DirectInviteForm } from '@/components/admin/direct-invite-form'
import { RESEND_INVITE } from '@/lib/accounts/invite-limits'
import { MEMBER_ACTION_BUTTONS, memberAccessOptions } from '@/lib/accounts/member-access'
import { archivedChannels, listInvites, listMembers, pendingRequests } from '@/lib/admin'
import { restoreChannel } from '@/lib/channels/actions'
import { formatDate } from '@/lib/dates'
import { requireAdminUser } from '@/lib/session'
import { cn } from '@/lib/utils'

import { approveInviteRequest, changeAccess, rejectInviteRequest, resendInviteAction, revokeInviteAction } from './actions'

export const metadata: Metadata = { title: 'Amministrazione — T-Board' }

const INVITE_STATUS = {
  pending: { label: 'In attesa', className: 'bg-primary/10 text-primary' },
  used: { label: 'Usato', className: 'bg-secondary text-foreground' },
  revoked: { label: 'Revocato', className: 'bg-muted text-muted-foreground' },
  expired: { label: 'Scaduto', className: 'bg-muted text-muted-foreground' },
}

interface SectionProps<Row> {
  id: string
  title: string
  anchor?: string
  rows: Promise<Row[]>
  counted?: boolean
  before?: ReactNode
  empty: string
  children: (row: Row) => ReactNode
}

const Count = async ({ rows }: { rows: Promise<unknown[]> }) => {
  const { length } = await rows
  return <span className="text-muted-foreground font-normal">({length})</span>
}

const Rows = async <Row,>({ rows, empty, children }: Pick<SectionProps<Row>, 'rows' | 'empty' | 'children'>) => {
  const loaded = await rows
  if (loaded.length === 0) {
    return <p className="border-border text-muted-foreground rounded-md border border-dashed px-4 py-6 text-center text-sm">{empty}</p>
  }
  return (
    <ul className="divide-border border-border flex flex-col divide-y rounded-md border">
      {loaded.map((row): ReactNode => children(row))}
    </ul>
  )
}

const Section = <Row,>({ id, title, anchor, counted = true, before, ...list }: SectionProps<Row>) => (
  <section id={anchor} aria-labelledby={id} className="flex flex-col gap-3">
    <h2 id={id} className="text-lg font-semibold">
      {title}{' '}
      {counted && (
        <Suspense fallback={null}>
          <Count rows={list.rows} />
        </Suspense>
      )}
    </h2>
    {before}
    <Suspense fallback={<ListSkeleton />}>
      <Rows {...list} />
    </Suspense>
  </section>
)

const Item = ({ className = 'items-center', actions, children }: { className?: string; actions: AdminAction[]; children: ReactNode }) => (
  <li className={cn('flex flex-wrap justify-between gap-3 p-3', className)}>
    <div className="flex min-w-0 flex-col gap-0.5">{children}</div>
    {actions.length > 0 && <ActionButtons actions={actions} />}
  </li>
)

const Badge = ({ className, ...badge }: ComponentProps<'span'>) => (
  <span {...badge} className={cn('rounded-sm px-1.5 py-0.5 text-xs font-medium', className)} />
)

export default function AdminPage() {
  const gate = requireAdminUser()
  return (
    <main className="bg-sidebar min-h-dvh px-4 py-8 md:py-12">
      <div className="bg-background mx-auto flex w-full max-w-3xl flex-col gap-8 rounded-lg p-6 shadow-sm md:p-8">
        <header className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">Amministrazione</h1>
          <AccountMenu isAdmin current="admin" />
        </header>
        <Section
          id="requests-title"
          title="Richieste di invito"
          rows={gate.then(async () => await pendingRequests())}
          empty="Nessuna richiesta in attesa."
        >
          {({ id, name, email, note, createdAt }) => (
            <Item
              key={id}
              className="items-start"
              actions={[
                { label: 'Approva e invita', pendingLabel: 'Invio…', action: approveInviteRequest.bind(null, id) },
                { label: 'Rifiuta', danger: true, action: rejectInviteRequest.bind(null, id) },
              ]}
            >
              <p className="text-sm font-medium break-all">{name === null ? email : `${name} · ${email}`}</p>
              {note !== null && <p className="text-muted-foreground text-sm whitespace-pre-line">{note}</p>}
              <p className="text-muted-foreground text-xs">Richiesta il {formatDate(createdAt)}</p>
            </Item>
          )}
        </Section>
        <Section
          id="invites-title"
          anchor="inviti"
          title="Inviti"
          rows={gate.then(async () => await listInvites())}
          counted={false}
          before={<DirectInviteForm />}
          empty="Nessun invito inviato finora."
        >
          {({ id, email, status, sentAt, createdAt, usedAt, expiresAt }) => (
            <Item
              key={id}
              actions={[
                ...(status === 'used' ? [] : [{ label: RESEND_INVITE, pendingLabel: 'Invio…', action: resendInviteAction.bind(null, id) }]),
                ...(status === 'pending' ? [{ label: 'Revoca', danger: true, action: revokeInviteAction.bind(null, id) }] : []),
              ]}
            >
              <p className="flex flex-wrap items-center gap-2 text-sm font-medium break-all">
                {email}
                <Badge className={INVITE_STATUS[status].className}>{INVITE_STATUS[status].label}</Badge>
                {status === 'pending' && !sentAt && (
                  <Badge role="alert" className="bg-destructive/10 text-destructive">
                    Email non inviata
                  </Badge>
                )}
              </p>
              <p className="text-muted-foreground text-xs">
                {sentAt ? `Inviato il ${formatDate(sentAt)}` : `Creato il ${formatDate(createdAt)}`} ·{' '}
                {status === 'used' ? `usato il ${formatDate(usedAt)}` : `scade il ${formatDate(expiresAt)}`}
              </p>
            </Item>
          )}
        </Section>
        <Section id="members-title" title="Membri" rows={gate.then(async () => await listMembers())} empty="Nessun membro.">
          {({ id, name, handle, email, isAdmin, suspended, createdAt }) => (
            <Item
              key={id}
              actions={(isAdmin ? [] : memberAccessOptions(suspended)).map((action) => ({
                ...MEMBER_ACTION_BUTTONS[action],
                action: changeAccess.bind(null, id, action),
              }))}
            >
              <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                {name}
                {handle !== null && <span className="text-muted-foreground font-mono text-xs">@{handle}</span>}
                <Badge className="bg-secondary">{isAdmin ? 'Amministratore' : 'Membro'}</Badge>
                {suspended && <Badge className="bg-destructive/10 text-destructive">Sospeso</Badge>}
              </p>
              <p className="text-muted-foreground text-xs break-all">
                {email} · iscritto il {formatDate(createdAt)}
              </p>
            </Item>
          )}
        </Section>
        <Section
          id="archived-title"
          title="Canali archiviati"
          rows={gate.then(async () => await archivedChannels())}
          empty="Nessun canale archiviato."
        >
          {({ path, archivedAt, archivedBy }) => (
            <Item key={path} actions={[{ label: 'Ripristina', action: restoreChannel.bind(null, { channel: path }) }]}>
              <p className="font-mono text-sm font-medium">#{path}</p>
              <p className="text-muted-foreground text-xs">
                Archiviato il {formatDate(archivedAt)}
                {archivedBy !== null && <> da @{archivedBy}</>}
              </p>
            </Item>
          )}
        </Section>
      </div>
    </main>
  )
}
