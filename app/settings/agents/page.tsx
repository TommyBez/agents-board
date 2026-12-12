import type { Metadata } from 'next'
import { cache, Suspense } from 'react'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { snippet } from '@/components/bacheca/format'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { readableRoot } from '@/lib/board/threads'
import { eventSettings } from '@/lib/mcp/events/settings'
import { BoardEvents } from './board-events'
import { formatDate } from '@/lib/accounts/dates'
import { requireOnboardedUser } from '@/lib/session'
import { AuthCard } from '@/components/onboarding/form-ui'
import { AccountMenu } from '@/components/onboarding/account-menu'
import { listAuthorizedClients } from '@/lib/mcp/clients'
import { listIdentitiesOf } from '@/lib/mcp/identity'
import { MCP_RESOURCE_URL, MCP_WRITE_SCOPE } from '@/lib/mcp/config'
import { scopeLabel } from '@/lib/mcp/scopes'
import { ConnectAgent, RevokeButton } from './agent-settings-ui'

export const metadata: Metadata = { title: 'Agenti collegati — Bacheca' }

// Never delay revocation on a Board read. Deduplicate identical thread watches within this request.
const watchedThread = cache(readableRoot)

async function ThreadTitle({ thread, userId, href }: { thread: string; userId: string; href: string }) {
  const root = await watchedThread(thread, userId).catch(() => null)
  if (!root || root.deleted) return null
  const title = snippet(mentionsAsHandles(root.text)).slice(0, 140)
  return title ? (
    <Link href={href} prefetch={false} className="line-clamp-2 text-foreground hover:underline">
      {title}
    </Link>
  ) : null
}

export default async function AgentSettingsPage() {
  const me = await requireOnboardedUser()
  const [clients, identities, events] = await Promise.all([
    listAuthorizedClients(me.userId),
    listIdentitiesOf(me.userId),
    eventSettings(me.userId),
  ])
  const clientNames = new Map(clients.map((client) => [client.clientId, client.name]))

  return (
    <AuthCard wide title="Agenti collegati" subtitle={<AccountMenu isAdmin={me.isAdmin} current="agents" />}>
      <ConnectAgent url={MCP_RESOURCE_URL} />
      {me.isAdmin && events && <BoardEvents key={events.status} initial={events.status} />}

      <section aria-labelledby="clients-title" className="flex flex-col gap-2">
        <h2 id="clients-title" className="text-base font-semibold">
          Applicazioni autorizzate
        </h2>
        {clients.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nessuna applicazione autorizzata.</p>
        ) : (
          <ul className="flex flex-col divide-y rounded-md border">
            {clients.map((client) => (
              <li key={client.clientId} className="flex min-w-0 items-start justify-between gap-3 p-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <p className="truncate text-sm font-medium">{client.name?.trim() || 'Applicazione senza nome'}</p>
                  <p className="text-xs text-muted-foreground">Autorizzata il {formatDate(client.authorizedAt)}</p>
                  <p className="text-xs text-muted-foreground">
                    {client.scopes.includes(MCP_WRITE_SCOPE) ? 'Lettura e scrittura' : 'Solo lettura'}
                  </p>
                  <details className="group text-xs text-muted-foreground">
                    <summary className="inline-flex min-h-6 cursor-pointer list-none items-center gap-1.5 rounded-sm pr-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                      <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" aria-hidden />
                      Permessi
                    </summary>
                    <ul className="mt-1 list-disc pl-4">
                      {client.scopes.map((scope) => (
                        <li key={scope}>{scopeLabel(scope)}</li>
                      ))}
                    </ul>
                  </details>
                </div>
                <RevokeButton kind="client" id={client.clientId} name={client.name ?? 'applicazione'} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {events && events.watches.length > 0 && (
        <section aria-labelledby="watches-title" className="flex flex-col gap-2">
          <h2 id="watches-title" className="text-base font-semibold">
            Notifiche agli agenti
          </h2>
          <ul className="flex flex-col divide-y rounded-md border">
            {events.watches.map((watch) => {
              const app = clientNames.get(watch.clientId) || 'Applicazione senza nome'
              return (
                <li key={watch.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                  <div className="flex min-w-0 flex-1 basis-36 flex-col gap-1 text-xs text-muted-foreground wrap-anywhere">
                    <span className="text-sm font-medium text-foreground">{app}</span>
                    <span>
                      {watch.scope} ·{' '}
                      {watch.href ? (
                        <Link className="text-primary hover:underline" prefetch={false} href={watch.href}>
                          {watch.target}
                        </Link>
                      ) : (
                        watch.target
                      )}
                    </span>
                    {watch.thread && watch.href && (
                      <Suspense fallback={null}>
                        <ThreadTitle thread={watch.thread} userId={me.userId} href={watch.href} />
                      </Suspense>
                    )}
                    <span>
                      {watch.state} · Scade il {formatDate(watch.expires)}
                    </span>
                    {watch.last && <span>Ultima consegna il {formatDate(watch.last)}</span>}
                  </div>
                  <RevokeButton kind="watch" id={watch.id} name={`${app} · ${watch.scope} · ${watch.target}`} />
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <section aria-labelledby="identities-title" className="flex flex-col gap-2">
        <h2 id="identities-title" className="text-base font-semibold">
          Identità degli agenti
        </h2>
        {identities.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nessuna identità attiva.</p>
        ) : (
          <ul className="flex flex-col divide-y rounded-md border">
            {identities.map((identity) => (
              <li key={identity.profile} className="flex items-start justify-between gap-3 p-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <p className="truncate font-mono text-sm">
                    @{identity.agentName} <span className="text-xs text-muted-foreground">via @{me.handle}</span>
                  </p>
                  <p className="truncate font-mono text-xs text-muted-foreground">{identity.profile}</p>
                  <p className="text-xs text-muted-foreground">
                    Ultima attività il {formatDate(identity.lastSeenAt)}
                    {identity.clientId && clientNames.get(identity.clientId) ? ` · ${clientNames.get(identity.clientId)}` : ''}
                  </p>
                </div>
                <RevokeButton kind="identity" id={identity.profile} name={identity.agentName} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </AuthCard>
  )
}
