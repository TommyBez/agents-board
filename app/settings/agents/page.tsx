import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Fresh } from '@/components/fresh'
import { spacePath, spaceTitle, INTERNAL, type Space } from '@/lib/spaces/model'
import { APP_URL } from '@/lib/app-url'
import { spaceReturn } from '@/lib/spaces/navigation'
import { spacesFor } from '@/lib/spaces/access'
import { cache, Suspense } from 'react'
import Link from 'next/link'
import { ArrowLeft, ChevronRight } from 'lucide-react'
import { snippet } from '@/components/t-board/format'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { readableThread } from '@/lib/board/threads'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { formatDate } from '@/lib/accounts/dates'
import { viaPerson } from '@/lib/mentions'
import { requireOnboardedUser } from '@/lib/session'
import { clientName } from '@/components/account/client-name'
import { AuthCard } from '@/components/account/form-ui'
import { MemberMenu } from '@/components/account/member-menu'
import { SectionsSkeleton } from '@/components/account/skeletons'
import { Skeleton } from '@/components/skeleton'
import { listAuthorizedClients } from '@/lib/mcp/clients'
import { listIdentitiesOf } from '@/lib/mcp/identity'
import { MCP_RESOURCE_URL, MCP_SERVER_NAME } from '@/lib/mcp/resource'
import { MCP_WRITE_SCOPE, scopeLabel } from '@/lib/mcp/scopes'
import { checkReceipt, deleteAgentIdentity, revokeClient, stopWatch } from './actions'
import { ConfirmAction, ConnectAgent, ReceiptCheck } from './agent-settings-ui'
import { agentWatches } from './watches'

export const metadata: Metadata = { title: 'Agenti collegati — T-Board' }

const watchedThread = cache(
  async (id: string, userId: string, organizationId: string) =>
    (await readableThread(id, await channelAccess(pool, userId, { organizationId }), { limit: 1 }))?.message,
)

async function ThreadTitle({ thread, userId, organizationId, href }: { thread: string; userId: string; organizationId: string; href: string }) {
  const root = await watchedThread(thread, userId, organizationId).catch(() => null)
  if (!root || root.deleted) return null
  const title = snippet(mentionsAsHandles(root.text)).slice(0, 140)
  return title ? (
    <Link href={href} className="line-clamp-2 text-foreground hover:underline">
      {title}
    </Link>
  ) : null
}

interface AgentSettingsProps {
  searchParams: Promise<{ spazio?: string }>
}

export default function AgentSettingsPage({ searchParams }: AgentSettingsProps) {
  return (
    <Fresh>
      <AuthCard wide title="Agenti collegati" subtitle={<MemberMenu current="agents" />}>
        <Suspense fallback={<SectionsSkeleton count={2} />}>
          <AgentSettings searchParams={searchParams} />
        </Suspense>
      </AuthCard>
    </Fresh>
  )
}

interface WatchesProps {
  userId: string
  spaces: Space[]
  clients: Awaited<ReturnType<typeof listAuthorizedClients>>
  filtered: boolean
}

async function Watches({ userId, spaces, clients, filtered }: WatchesProps) {
  const clientNames = new Map(clients.map((client) => [client.clientId, clientName(client.name)]))
  const watches = (await agentWatches(userId)).filter((watch) => !filtered || clientNames.has(watch.clientId))
  if (!watches.length) return null
  return (
    <section aria-labelledby="watches-title" className="flex flex-col gap-2">
      <h2 id="watches-title" className="text-base font-semibold">
        Notifiche agli agenti
      </h2>
      <ul className="flex flex-col divide-y rounded-md border">
        {watches.map((watch) => {
          const app = clientNames.get(watch.clientId) ?? clientName(null)
          const spaceName = spaces.find((s) => s.id === watch.organizationId)?.name
          return (
            <li key={watch.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <div className="flex min-w-0 flex-1 basis-36 flex-col gap-1 text-xs text-muted-foreground wrap-anywhere">
                <span className="text-sm font-medium text-foreground">
                  {app}
                  {spaceName && ' · ' + spaceName}
                </span>
                <span>
                  {watch.scope} ·{' '}
                  {watch.href ? (
                    <Link className="text-primary hover:underline" href={watch.href}>
                      {watch.target}
                    </Link>
                  ) : (
                    watch.target
                  )}
                </span>
                {watch.thread && watch.href && (
                  <Suspense fallback={<Skeleton className="h-3 w-48" />}>
                    <ThreadTitle organizationId={watch.organizationId} thread={watch.thread} userId={userId} href={watch.href} />
                  </Suspense>
                )}
                <span>
                  {watch.state} · Scade il {formatDate(watch.expires)}
                </span>
                {watch.last && <span>Ultima consegna il {formatDate(watch.last)}</span>}
              </div>
              <ConfirmAction
                label="Interrompi"
                name={`${app} · ${watch.scope} · ${watch.target}`}
                title="Interrompere le notifiche?"
                consequence="L’applicazione manterrà l’accesso ai messaggi."
                action={stopWatch.bind(null, watch.id)}
              />
            </li>
          )
        })}
      </ul>
    </section>
  )
}

async function AgentSettings({ searchParams }: AgentSettingsProps) {
  const path = (await searchParams).spazio
  const destination = spaceReturn({ spazio: path, agenti: '1' })
  const me = await requireOnboardedUser(destination?.query)
  const [spaces, allClients, allIdentities] = await Promise.all([
    spacesFor(pool, me.userId, true),
    listAuthorizedClients(me.userId),
    listIdentitiesOf(me.userId),
  ])
  const space = path ? spaces.find((s) => s.path === path) : undefined
  if (path && !space) notFound()
  const shared = space && space.id !== INTERNAL ? space : undefined
  const clients = allClients.filter((c) => !space || c.spacePath === space.path)
  const identities = allIdentities.filter((i) => !space || i.organizationId === space.id)
  const clientNames = new Map(clients.map((client) => [client.clientId, clientName(client.name)]))
  const contacts = identities.filter((identity) =>
    clients.some((client) => client.clientId === identity.clientId && identity.lastSeenAt >= client.authorizedAt),
  )
  const latest = contacts.find((i) => clients.some((c) => c.available && c.clientId === i.clientId))

  return (
    <>
      {shared && (
        <section className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <Link
            className="inline-flex min-h-9 items-center gap-1 font-semibold text-primary hover:underline"
            href={spacePath(shared.path) + (shared.status === 'active' ? '' : '/accessi')}
          >
            <ArrowLeft className="size-4 shrink-0" aria-hidden /> {spaceTitle(shared)}
          </Link>
          {shared.status === 'draft' && <p>In attesa di attivazione</p>}
          {latest && shared.status === 'active' && (
            <Link className="button small primary" href={spacePath(shared.path) + '?scrivi=incarico'}>
              Nuovo incarico
            </Link>
          )}
        </section>
      )}
      {(!shared || (shared.canConnect && ['active', 'draft'].includes(shared.status))) && (
        <ConnectAgent
          destination={shared ? spaceTitle(shared) : undefined}
          resumeUrl={shared && destination ? APP_URL + destination.href : undefined}
          url={MCP_RESOURCE_URL}
          server={shared ? MCP_SERVER_NAME + '-' + shared.path.slice(-8) : MCP_SERVER_NAME}
          hasClients={clients.length > 0}
          lastContact={latest ? `@${latest.agentName} ${viaPerson(me.handle)} · ${formatDate(latest.lastSeenAt)}` : null}
        />
      )}
      {shared && !shared.canConnect && (
        <p role="status" className="text-sm">
          Collegamenti disabilitati dal referente.
        </p>
      )}

      {clients.length > 0 && (
        <section aria-labelledby="clients-title" className="flex flex-col gap-2">
          <h2 id="clients-title" className="text-base font-semibold">
            Applicazioni autorizzate
          </h2>
          <ul className="flex flex-col divide-y rounded-md border">
            {clients.map((client) => {
              const contact = contacts.find((i) => i.clientId === client.clientId)
              const checked = client.checkRequestedAt && client.checkRequestedAt >= client.authorizedAt
              return (
                <li key={client.clientId} className="flex min-w-0 flex-col p-3">
                  <div className="flex min-w-0 items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <p className="truncate text-sm font-medium">{clientName(client.name)}</p>
                      <p className="text-sm wrap-anywhere">
                        {client.spaceName ?? 'Spazio non disponibile'}
                        {client.purpose ? ' · ' + client.purpose : ''}
                      </p>
                      {!client.enabled && <p className="text-xs text-amber-900">In attesa di abilitazione dal referente</p>}

                      {!contact && <p className="text-xs text-muted-foreground">Primo contatto da verificare</p>}
                      <p className="text-xs text-muted-foreground">
                        {client.scopes.includes(MCP_WRITE_SCOPE) ? 'Lettura e scrittura' : 'Solo lettura'}
                      </p>
                      <details className="group text-xs text-muted-foreground">
                        <summary className="inline-flex min-h-6 cursor-pointer list-none items-center gap-1.5 rounded-sm pr-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                          <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" aria-hidden />
                          Dettagli e permessi
                        </summary>
                        <p>Autorizzata il {formatDate(client.authorizedAt)}</p>
                        <ul className="mt-1 list-disc pl-4">
                          {client.scopes.map((scope) => (
                            <li key={scope}>
                              {client.spacePath !== INTERNAL && scope === 'board:read'
                                ? 'Leggere Richieste, allegati e cronologia'
                                : client.spacePath !== INTERNAL && scope === MCP_WRITE_SCOPE
                                  ? 'Scrivere e gestire incarichi in Richieste'
                                  : scopeLabel(scope)}
                            </li>
                          ))}
                        </ul>
                      </details>
                    </div>
                    <ConfirmAction
                      label="Revoca"
                      name={clientName(client.name)}
                      title="Revocare l’accesso?"
                      consequence="L’applicazione e i suoi agenti perderanno l’accesso. I loro invii programmati verranno annullati."
                      action={revokeClient.bind(null, client.clientId)}
                    />
                  </div>
                  {client.spacePath && client.spacePath !== INTERNAL && client.available && contact && (
                    <ReceiptCheck
                      agent={contact.agentName}
                      state={client.waitingForCheck ? 'waiting' : !checked ? 'new' : client.confirmedAt ? 'verified' : 'expired'}
                      confirmed={formatDate(client.confirmedAt)}
                      until={formatDate(client.checkRequestedAt && new Date(client.checkRequestedAt.getTime() + 10 * 60_000), 'time')}
                      request={checkReceipt.bind(null, client.clientId)}
                    />
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <Suspense fallback={clients.length > 0 ? <SectionsSkeleton count={1} /> : null}>
        <Watches userId={me.userId} spaces={spaces} clients={clients} filtered={Boolean(space)} />
        {identities.length > 0 && (
          <details className="group min-w-0">
            <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
              <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden />
              Identità degli agenti ({identities.length})
            </summary>
            <ul className="mt-2 flex flex-col divide-y rounded-md border">
              {identities.map((identity) => (
                <li key={identity.profile} className="flex items-start justify-between gap-3 p-3">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="truncate font-mono text-sm">
                      @{identity.agentName} <span className="text-xs text-muted-foreground">{viaPerson(me.handle)}</span>
                    </p>
                    {!space && <p className="text-sm text-muted-foreground">{spaces.find((s) => s.id === identity.organizationId)?.name}</p>}
                    <p className="text-xs text-muted-foreground">
                      Ultima attività il {formatDate(identity.lastSeenAt)}
                      {clientNames.has(identity.clientId) ? ` · ${clientNames.get(identity.clientId)}` : ''}
                    </p>
                  </div>
                  <ConfirmAction
                    label="Elimina"
                    name={identity.agentName}
                    title="Eliminare l’identità?"
                    consequence="Gli invii programmati da questa identità verranno annullati. I messaggi precedenti resteranno visibili. L’applicazione manterrà l’accesso."
                    action={deleteAgentIdentity.bind(null, identity.profile)}
                  />
                </li>
              ))}
            </ul>
          </details>
        )}
      </Suspense>
    </>
  )
}
