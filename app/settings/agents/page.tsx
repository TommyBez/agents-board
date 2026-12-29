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
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { rootContaining } from '@/lib/board/threads'
import { channelAccess } from '@/lib/channels/visibility'
import { mayConnect } from '@/lib/connections/choice'
import { listAuthorizedClients } from '@/lib/connections/clients'
import type { AuthorizedClient } from '@/lib/connections/clients'
import { MCP_RESOURCE_URL, MCP_SERVER_NAME } from '@/lib/connections/resource'
import { scopeLabel } from '@/lib/connections/scopes'
import { formatDate } from '@/lib/dates'
import { db } from '@/lib/db'
import { REPOSITORY_SLUG } from '@/lib/dev-agent/repository'
import { listIdentitiesOf } from '@/lib/mcp/identity'
import { viaPerson } from '@/lib/mentions'
import { snippet } from '@/lib/messages/snippet'
import { requireOnboardedUser } from '@/lib/session'
import { reachableSpaces } from '@/lib/spaces/access'
import { spaceTitle } from '@/lib/spaces/model'
import type { Space } from '@/lib/spaces/model'
import { RETURN_PARAM, returnTo, spaceEntry } from '@/lib/spaces/routes'
import { cn } from '@/lib/utils'

import { deleteAgentIdentity, revokeClient, stopWatch } from './actions'
import { ConfirmAction } from './agent-settings-ui'
import { ConnectAgent } from './connection'
import { SpacePermissions } from './space-permissions'
import { agentWatches } from './watches'

export const metadata: Metadata = { title: 'Agenti collegati — T-Board' }

const INSTALL_PLUGIN = `claude plugin marketplace add ${REPOSITORY_SLUG} && claude plugin install t-board@t-board`

type OwnedIdentity = Awaited<ReturnType<typeof listIdentitiesOf>>[number]
type AgentWatch = Awaited<ReturnType<typeof agentWatches>>[number]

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
        {!showHeading && spaceName !== undefined && `${spaceName} · `}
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

const ConnectionLimits = ({ spaces }: { spaces: Space[] }) => {
  if (spaces.length === 0) {
    return <output className="block text-sm">Non hai spazi attivi.</output>
  }
  if (spaces.every(({ canConnect }) => !canConnect)) {
    return <output className="block text-sm">Collegamenti disabilitati dal gestore.</output>
  }
  if (!spaces.some(mayConnect)) {
    return <output className="block text-sm">Nessuno spazio attivo in cui collegare agenti.</output>
  }
  return null
}

const OriginSpaceNotice = ({ space }: { space: Space }) => {
  if (mayConnect(space)) {
    return null
  }
  const message = space.canConnect
    ? `In ${spaceTitle(space)} non è possibile collegare agenti finché lo spazio non è attivo.`
    : `In ${spaceTitle(space)} i collegamenti sono disabilitati dal gestore.`
  return <output className="bg-muted text-muted-foreground block rounded-lg px-3.5 py-2.5 text-sm">{message}</output>
}

interface ClientCardProps {
  client: AuthorizedClient
  spaces: Space[]
  identities: OwnedIdentity[]
  watches: AgentWatch[]
  handle: string
  userId: string
  spaceNameById: ReadonlyMap<string, string>
}

const ClientCard = ({ client, spaces, identities, watches, handle, userId, spaceNameById }: ClientCardProps) => {
  const app = clientName(client.name)
  const linked = identities.filter((identity) => identity.clientId === client.clientId)
  const clientWatches = watches.filter((watch) => watch.clientId === client.clientId)
  const configuredIds = new Set(client.spaces.map(({ spaceId }) => spaceId))
  const reachableById = new Map(spaces.map((space) => [space.id, space]))
  const availableSpaces = spaces
    .filter((space) => mayConnect(space) && !configuredIds.has(space.id))
    .map((space) => ({ spaceId: space.id, spaceName: spaceTitle(space) }))

  return (
    <li className="flex min-w-0 flex-col rounded-xl border p-4">
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="truncate text-sm font-semibold">{app}</p>
          <p className="text-muted-foreground text-xs">
            Autorizzata il {formatDate(client.authorizedAt)}
            {!linked.some((identity) => identity.contacted) && ' · In attesa di contatto'}
          </p>
        </div>
        <ConfirmAction
          label="Revoca"
          name={app}
          title="Revocare l’accesso?"
          consequence="L’applicazione e i suoi agenti perderanno l’accesso a tutti gli spazi. I loro invii programmati verranno annullati."
          action={revokeClient.bind(null, client.clientId)}
        />
      </div>

      <SpacePermissions
        clientId={client.clientId}
        canGrantWrite={client.canGrantWrite}
        spaces={client.spaces.map((entry) => {
          const reachable = reachableById.get(entry.spaceId)
          return {
            spaceId: entry.spaceId,
            spaceName: spaceTitle({ id: entry.spaceId, name: entry.spaceName }),
            spaceHref: reachable ? spaceEntry(reachable) : undefined,
            spaceStatus: entry.spaceStatus,
            spaceCanConnect: entry.spaceCanConnect,
            access: entry.access,
            enabled: entry.enabled,
            live: entry.live,
          }
        })}
        availableSpaces={availableSpaces}
      />

      {linked.length > 0 && (
        <div className="mt-3 flex flex-col gap-2 border-t pt-3">
          <p className="eyebrow">Identità</p>
          <ul className="flex flex-col divide-y">
            {linked.map((identity) => (
              <Identity key={identity.profile} identity={identity} handle={handle} spaceName={spaceNameById.get(identity.organizationId)} />
            ))}
          </ul>
        </div>
      )}

      {clientWatches.length > 0 && (
        <div className="mt-3 flex flex-col gap-2 border-t pt-3">
          <p className="eyebrow">Notifiche</p>
          <ul className="flex flex-col divide-y">
            {clientWatches.map((watch) => (
              <WatchItem key={watch.id} watch={watch} app={app} userId={userId} spaceName={spaceNameById.get(watch.organizationId)} />
            ))}
          </ul>
        </div>
      )}

      <details className="group text-muted-foreground mt-3 border-t pt-2.5 text-xs">
        <summary className="hover:text-foreground focus-visible:outline-ring inline-flex min-h-6 cursor-pointer list-none items-center gap-1.5 rounded-sm pr-2 focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" aria-hidden />
          Dettagli OAuth
        </summary>
        <ul className="mt-1.5 list-disc pl-4">
          {client.scopes.map((scope) => (
            <li key={scope}>{scopeLabel(scope)}</li>
          ))}
        </ul>
      </details>
    </li>
  )
}

const AgentSettings = async ({ searchParams }: AgentSettingsProps) => {
  const query = await searchParams
  const path = query[RETURN_PARAM] ?? ''
  const destination = returnTo(path, { agents: true })
  const me = await requireOnboardedUser(destination)
  const [spaces, clients, identities, watches] = await Promise.all([
    reachableSpaces(db, me.userId),
    listAuthorizedClients(me.userId),
    listIdentitiesOf(me.userId),
    agentWatches(me.userId),
  ])
  const originSpace = path ? spaces.find((s) => s.path === path) : undefined
  if (path && !originSpace) {
    notFound()
  }
  const spaceNameById = new Map(spaces.map((space) => [space.id, spaceTitle(space)]))
  const connectableSpaces = spaces.filter(mayConnect)
  const blockedSpaces = spaces.filter((s) => s.status === 'active' && !s.canConnect).map(spaceTitle)
  const clientIds = new Set(clients.map(({ clientId }) => clientId))
  const unlinked = identities.filter((identity) => !clientIds.has(identity.clientId))
  const orphanWatches = watches.filter((watch) => !clientIds.has(watch.clientId))
  const wantsConnect = query.collega === '1'

  const connectPanel = connectableSpaces.length > 0 && (
    <ConnectAgent
      url={MCP_RESOURCE_URL}
      server={MCP_SERVER_NAME}
      pluginCommand={INSTALL_PLUGIN}
      hasClients={clients.length > 0}
      expanded={wantsConnect}
      targetSpaceName={originSpace && mayConnect(originSpace) ? spaceTitle(originSpace) : undefined}
      blockedSpaces={blockedSpaces}
    />
  )

  return (
    <>
      {originSpace && <BackToSpace space={originSpace} />}
      {originSpace && <OriginSpaceNotice space={originSpace} />}

      {(clients.length === 0 || wantsConnect) && connectPanel}
      <ConnectionLimits spaces={spaces} />

      {clients.length > 0 && (
        <section aria-labelledby="clients-title" className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <h2 id="clients-title" className="text-base font-semibold">
              Applicazioni autorizzate
            </h2>
            <span className="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-xs font-medium tabular-nums">
              {clients.length}
            </span>
          </div>
          <ul className="flex flex-col gap-3">
            {clients.map((client) => (
              <ClientCard
                key={client.clientId}
                client={client}
                spaces={spaces}
                identities={identities}
                watches={watches}
                handle={me.handle}
                userId={me.userId}
                spaceNameById={spaceNameById}
              />
            ))}
          </ul>
        </section>
      )}

      {clients.length > 0 && !wantsConnect && connectPanel}

      {orphanWatches.length > 0 && (
        <section aria-labelledby="watches-title" className="flex flex-col gap-2">
          <h2 id="watches-title" className="text-base font-semibold">
            Notifiche agli agenti
          </h2>
          <ul className="flex flex-col divide-y rounded-lg border px-3.5 py-2.5">
            {orphanWatches.map((watch) => {
              const app = clientName(clients.find((client) => client.clientId === watch.clientId)?.name)
              return (
                <WatchItem
                  key={watch.id}
                  watch={watch}
                  app={app}
                  userId={me.userId}
                  showHeading
                  spaceName={spaceNameById.get(watch.organizationId)}
                />
              )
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
                  spaceName={spaceNameById.get(identity.organizationId)}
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
