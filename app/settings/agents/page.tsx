import { ArrowLeft, ChevronRight } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache, Suspense } from 'react'

import { clientName } from '@/components/account/client-name'
import { AuthCard } from '@/components/account/form-ui'
import { MemberMenu } from '@/components/account/member-menu'
import { SectionsSkeleton } from '@/components/account/skeletons'
import { Skeleton } from '@/components/skeleton'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { rootContaining } from '@/lib/board/threads'
import { channelAccess } from '@/lib/channels/visibility'
import { mayConnect } from '@/lib/connections/choice'
import { listAuthorizedClients } from '@/lib/connections/clients'
import { MCP_RESOURCE_URL, MCP_SERVER_NAME } from '@/lib/connections/resource'
import { MCP_WRITE_SCOPE, scopeLabel } from '@/lib/connections/scopes'
import { formatDate } from '@/lib/dates'
import { db } from '@/lib/db'
import { listIdentitiesOf } from '@/lib/mcp/identity'
import { viaPerson } from '@/lib/mentions'
import { snippet } from '@/lib/messages/snippet'
import { requireOnboardedUser } from '@/lib/session'
import { reachableSpaces } from '@/lib/spaces/access'
import { spaceTitle } from '@/lib/spaces/model'
import type { Space } from '@/lib/spaces/model'
import { agentSettingsPath, RETURN_PARAM, returnTo, spaceEntry } from '@/lib/spaces/routes'
import { cn } from '@/lib/utils'

import { deleteAgentIdentity, revokeClient, stopWatch } from './actions'
import { ConfirmAction } from './agent-settings-ui'
import { ConnectAgent } from './connection'
import { agentWatches } from './watches'

export const metadata: Metadata = { title: 'Agenti collegati — T-Board' }

type AuthorizedClient = Awaited<ReturnType<typeof listAuthorizedClients>>[number]
type OwnedIdentity = Awaited<ReturnType<typeof listIdentitiesOf>>[number]
type AgentWatch = Awaited<ReturnType<typeof agentWatches>>[number]

const belongsToClient = (entry: { clientId: string; organizationId: string }, client: AuthorizedClient) =>
  entry.clientId === client.clientId && entry.organizationId === client.spaceId

const watchedThread = cache(
  async (id: string, userId: string, organizationId: string) =>
    await rootContaining(id, await channelAccess(db, userId, { organizationId }))
)

const ThreadTitle = async ({
  thread,
  userId,
  organizationId,
  href,
}: {
  thread: string
  userId: string
  organizationId: string
  href: string
}) => {
  const root = await watchedThread(thread, userId, organizationId).catch(() => null)
  if (!root || root.deleted) {
    return null
  }
  const title = snippet(mentionsAsHandles(root.text)).slice(0, 140)
  return title ? (
    <Link href={href} className="text-foreground line-clamp-2 hover:underline">
      {title}
    </Link>
  ) : null
}

interface AgentSettingsProps {
  searchParams: Promise<{ [RETURN_PARAM]?: string; collega?: string }>
}

export default function AgentSettingsPage({ searchParams }: AgentSettingsProps) {
  return (
    <AuthCard wide title="Agenti collegati" subtitle={<MemberMenu current="agents" />}>
      <Suspense fallback={<SectionsSkeleton count={2} />}>
        <AgentSettings searchParams={searchParams} />
      </Suspense>
    </AuthCard>
  )
}

interface WatchItemProps {
  watch: AgentWatch
  app: string
  userId: string
  showHeading?: boolean
  spaceName?: string
}

const WatchItem = ({ watch, app, userId, showHeading = false, spaceName }: WatchItemProps) => (
  <li className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
    <div className="text-muted-foreground flex min-w-0 flex-1 basis-36 flex-col gap-1 text-xs wrap-anywhere">
      {showHeading && (
        <span className="text-foreground text-sm font-medium">
          {app}
          {spaceName !== undefined && ` · ${spaceName}`}
        </span>
      )}
      <span>
        {watch.scope} ·{' '}
        {watch.href === null ? (
          watch.target
        ) : (
          <Link className="text-primary hover:underline" href={watch.href}>
            {watch.target}
          </Link>
        )}
      </span>
      {watch.thread !== undefined && watch.href !== null && (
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

const BackToSpace = ({ space }: { space: Space }) => (
  <Link
    className="text-primary inline-flex min-h-9 items-center gap-1 self-start text-sm font-semibold hover:underline"
    href={spaceEntry(space)}
  >
    <ArrowLeft className="size-4 shrink-0" aria-hidden /> Torna a {spaceTitle(space)}
  </Link>
)

const SpaceFilter = ({ spaces, current }: { spaces: Space[]; current?: Space }) => (
  <nav aria-label="Filtra per spazio" className="bg-muted flex w-fit max-w-full flex-wrap items-center gap-1 rounded-lg p-1">
    <Link
      href={ACCOUNT_PATHS.agents}
      aria-current={current === undefined ? 'page' : undefined}
      className="filter-btn aria-[current=page]:text-primary max-w-full wrap-anywhere aria-[current=page]:bg-white aria-[current=page]:shadow-sm"
    >
      Tutti gli spazi
    </Link>
    {spaces.map((entry) => (
      <Link
        key={entry.id}
        href={agentSettingsPath(entry.path)}
        aria-current={current?.id === entry.id ? 'page' : undefined}
        className="filter-btn aria-[current=page]:text-primary max-w-full wrap-anywhere aria-[current=page]:bg-white aria-[current=page]:shadow-sm"
      >
        {spaceTitle(entry)}
      </Link>
    ))}
  </nav>
)

const ConnectionLimits = ({ spaces }: { spaces: Space[] }) => {
  if (spaces.length === 0) {
    return <output className="block text-sm">Non hai spazi attivi.</output>
  }
  return spaces.every(({ canConnect }) => !canConnect) && <output className="block text-sm">Collegamenti disabilitati dal gestore.</output>
}

const AgentSettings = async ({ searchParams }: AgentSettingsProps) => {
  const query = await searchParams
  const path = query[RETURN_PARAM] ?? ''
  const destination = returnTo(path, { agents: true })
  const me = await requireOnboardedUser(destination)
  const [spaces, allClients, allIdentities, allWatches] = await Promise.all([
    reachableSpaces(db, me.userId),
    listAuthorizedClients(me.userId),
    listIdentitiesOf(me.userId),
    agentWatches(me.userId),
  ])
  const space = path ? spaces.find((s) => s.path === path) : undefined
  if (path && !space) {
    notFound()
  }
  const connectable = space ? [space] : spaces
  const clients = allClients.filter((c) => !space || c.spaceId === space.id)
  const server = space && clients.length < allClients.length ? `${MCP_SERVER_NAME}-${space.path.slice(-8)}` : MCP_SERVER_NAME
  const identities = allIdentities.filter((i) => !space || i.organizationId === space.id)
  const watches = allWatches.filter((w) => !space || w.organizationId === space.id)
  const unlinked = identities.filter((identity) => !clients.some((client) => belongsToClient(identity, client)))
  const orphanWatches = watches.filter((watch) => !clients.some((client) => belongsToClient(watch, client)))
  return (
    <>
      {space && <BackToSpace space={space} />}
      {(space !== undefined || spaces.length > 1) && <SpaceFilter spaces={spaces} current={space} />}
      {connectable.some(mayConnect) && (
        <ConnectAgent url={MCP_RESOURCE_URL} server={server} hasClients={clients.length > 0} expanded={query.collega === '1'} />
      )}
      <ConnectionLimits spaces={connectable} />
      {space !== undefined && clients.length === 0 && allClients.length > 0 && (
        <p className="text-muted-foreground text-sm">Nessuna applicazione autorizzata in {spaceTitle(space)}.</p>
      )}

      {clients.length > 0 && (
        <section aria-labelledby="clients-title" className="flex flex-col gap-3">
          <h2 id="clients-title" className="text-base font-semibold">
            Applicazioni autorizzate
          </h2>
          <ul className="flex flex-col gap-3">
            {clients.map((client) => {
              const app = clientName(client.name)
              const linked = identities.filter((identity) => belongsToClient(identity, client))
              const clientWatches = watches.filter((watch) => belongsToClient(watch, client))
              return (
                <li key={client.clientId} className="flex min-w-0 flex-col rounded-lg border p-3.5">
                  <div className="flex min-w-0 items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <p className="truncate text-sm font-medium">{app}</p>
                      <p className="text-muted-foreground text-sm wrap-anywhere">
                        {client.spaceName}
                        {client.purpose ? ` · ${client.purpose}` : ''}
                      </p>
                      {!client.live && <p className="text-muted-foreground text-xs">Collegamento inattivo</p>}
                      {!linked.some((identity) => identity.contacted) && <p className="text-muted-foreground text-xs">Nessun contatto</p>}
                      <p className="text-muted-foreground text-xs">
                        {client.scopes.includes(MCP_WRITE_SCOPE) ? 'Lettura e scrittura' : 'Solo lettura'}
                      </p>
                      <details className="group text-muted-foreground text-xs">
                        <summary className="hover:text-foreground focus-visible:outline-ring inline-flex min-h-6 cursor-pointer list-none items-center gap-1.5 rounded-sm pr-2 focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
                          <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" aria-hidden />
                          Dettagli e permessi
                        </summary>
                        <p>Autorizzata il {formatDate(client.authorizedAt)}</p>
                        <ul className="mt-1 list-disc pl-4">
                          {client.scopes.map((scope) => (
                            <li key={scope}>{scopeLabel(scope)}</li>
                          ))}
                        </ul>
                      </details>
                    </div>
                    <ConfirmAction
                      label="Revoca"
                      name={app}
                      title="Revocare l’accesso?"
                      consequence="L’applicazione e i suoi agenti perderanno l’accesso. I loro invii programmati verranno annullati."
                      action={revokeClient.bind(null, client.clientId)}
                    />
                  </div>
                  {linked.length > 0 && (
                    <div className="mt-3 flex flex-col gap-2 border-t pt-3">
                      <p className="eyebrow">Identità</p>
                      <ul className="flex flex-col divide-y">
                        {linked.map((identity) => (
                          <Identity key={identity.profile} identity={identity} handle={me.handle} />
                        ))}
                      </ul>
                    </div>
                  )}
                  {clientWatches.length > 0 && (
                    <div className="mt-3 flex flex-col gap-2 border-t pt-3">
                      <p className="eyebrow">Notifiche</p>
                      <ul className="flex flex-col divide-y">
                        {clientWatches.map((watch) => (
                          <WatchItem key={watch.id} watch={watch} app={app} userId={me.userId} />
                        ))}
                      </ul>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {orphanWatches.length > 0 && (
        <section aria-labelledby="watches-title" className="flex flex-col gap-2">
          <h2 id="watches-title" className="text-base font-semibold">
            Notifiche agli agenti
          </h2>
          <ul className="flex flex-col divide-y rounded-lg border px-3.5 py-2.5">
            {orphanWatches.map((watch) => {
              const app = clientName(allClients.find((client) => client.clientId === watch.clientId)?.name)
              const spaceName = space ? undefined : spaces.find((s) => s.id === watch.organizationId)?.name
              return <WatchItem key={watch.id} watch={watch} app={app} userId={me.userId} showHeading spaceName={spaceName} />
            })}
          </ul>
        </section>
      )}

      {unlinked.length > 0 && (
        <div className="border-t pt-4">
          <details className="group/orphans bg-muted/30 rounded-lg border border-dashed px-3.5 py-2.5">
            <summary className="text-muted-foreground hover:text-foreground focus-visible:outline-ring flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-sm text-xs font-medium focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
              <ChevronRight className="size-3.5 shrink-0 transition-transform group-open/orphans:rotate-90" aria-hidden />
              <span>Identità senza collegamento ({unlinked.length})</span>
            </summary>
            <p className="text-muted-foreground mt-2 text-xs">
              Identità rimaste da collegamenti revocati. I messaggi già inviati restano visibili.
            </p>
            <ul className="mt-2 flex flex-col divide-y">
              {unlinked.map((identity) => (
                <Identity
                  key={identity.profile}
                  identity={identity}
                  handle={me.handle}
                  unlinked
                  spaceName={space ? undefined : spaces.find((s) => s.id === identity.organizationId)?.name}
                />
              ))}
            </ul>
          </details>
        </div>
      )}
    </>
  )
}

interface IdentityProps {
  identity: OwnedIdentity
  handle: string
  unlinked?: boolean
  spaceName?: string
}

const Identity = ({ identity, handle, unlinked = false, spaceName }: IdentityProps) => (
  <li className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
    <p className={cn('min-w-0 wrap-anywhere', unlinked ? 'text-muted-foreground text-xs' : 'text-sm')}>
      @{identity.agentName} {viaPerson(handle)} · {formatDate(identity.lastSeenAt)}
      {spaceName !== undefined && ` · ${spaceName}`}
    </p>
    <ConfirmAction
      label="Elimina"
      name={identity.agentName}
      title="Eliminare l’identità?"
      consequence={`Gli invii programmati da questa identità verranno annullati. I messaggi precedenti resteranno visibili.${unlinked ? '' : ' L’applicazione manterrà l’accesso.'}`}
      action={deleteAgentIdentity.bind(null, identity.profile)}
    />
  </li>
)
