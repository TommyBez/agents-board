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
import { APP_URL } from '@/lib/app-url'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { rootContaining } from '@/lib/board/threads'
import { spaceEntry } from '@/lib/channels/routes'
import { channelAccess } from '@/lib/channels/visibility'
import { mayConnect } from '@/lib/connections/choice'
import { listAuthorizedClients } from '@/lib/connections/clients'
import { checkState } from '@/lib/connections/receipt'
import { MCP_RESOURCE_URL, MCP_SERVER_NAME } from '@/lib/connections/resource'
import { MCP_WRITE_SCOPE, scopeLabel } from '@/lib/connections/scopes'
import { formatDate } from '@/lib/dates'
import { db } from '@/lib/db'
import { listIdentitiesOf } from '@/lib/mcp/identity'
import { viaPerson } from '@/lib/mentions'
import { snippet } from '@/lib/messages/snippet'
import { requireOnboardedUser } from '@/lib/session'
import { reachableSpaces } from '@/lib/spaces/access'
import { isShared } from '@/lib/spaces/identity'
import { spaceTitle } from '@/lib/spaces/model'
import type { Space } from '@/lib/spaces/model'
import { returnTo } from '@/lib/spaces/return'
import { RETURN_PARAM, spacePath } from '@/lib/spaces/routes'

import { checkReceipt, deleteAgentIdentity, revokeClient, stopWatch } from './actions'
import { ConfirmAction } from './agent-settings-ui'
import { ConnectAgent, ReceiptCheck } from './connection'
import { agentWatches } from './watches'

export const metadata: Metadata = { title: 'Agenti collegati — T-Board' }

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
  searchParams: Promise<{ [RETURN_PARAM]?: string }>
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

interface WatchesProps {
  userId: string
  spaces: Space[]
  clients: Awaited<ReturnType<typeof listAuthorizedClients>>
  filtered: boolean
}

const Watches = async ({ userId, spaces, clients, filtered }: WatchesProps) => {
  const clientNames = new Map(clients.map((client) => [client.clientId, clientName(client.name)]))
  const allWatches = await agentWatches(userId)
  const watches = allWatches.filter((watch) => !filtered || clientNames.has(watch.clientId))
  if (!watches.length) {
    return null
  }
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
              <div className="text-muted-foreground flex min-w-0 flex-1 basis-36 flex-col gap-1 text-xs wrap-anywhere">
                <span className="text-foreground text-sm font-medium">
                  {app}
                  {spaceName !== undefined && ` · ${spaceName}`}
                </span>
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
        })}
      </ul>
    </section>
  )
}

const SharedSpaceBar = ({ space, connected }: { space: Space; connected: boolean }) => (
  <section className="flex flex-wrap items-center justify-between gap-2 text-sm">
    <Link className="text-primary inline-flex min-h-9 items-center gap-1 font-semibold hover:underline" href={spaceEntry(space)}>
      <ArrowLeft className="size-4 shrink-0" aria-hidden /> {spaceTitle(space)}
    </Link>
    {space.status === 'draft' && <p>In attesa di attivazione</p>}
    {connected && space.status === 'active' && (
      <Link className="button small primary" href={spacePath(space.path, { write: 'assign' })}>
        Nuovo incarico
      </Link>
    )}
  </section>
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
  const [spaces, allClients, allIdentities] = await Promise.all([
    reachableSpaces(db, me.userId),
    listAuthorizedClients(me.userId),
    listIdentitiesOf(me.userId),
  ])
  const space = path ? spaces.find((s) => s.path === path) : undefined
  if (path && !space) {
    notFound()
  }
  const shared = space && isShared(space) ? space : undefined
  const connectable = space ? [space] : spaces
  const clients = allClients.filter((c) => !space || c.spaceId === space.id)
  const identities = allIdentities.filter((i) => !space || i.organizationId === space.id)
  const clientNames = new Map(clients.map((client) => [client.clientId, clientName(client.name)]))
  const contacts = identities.filter((identity) => identity.contacted)
  const latest = contacts.find((i) => clients.some((c) => c.live && c.clientId === i.clientId))
  const now = new Date()

  return (
    <>
      {shared && <SharedSpaceBar space={shared} connected={latest !== undefined} />}
      {connectable.some(mayConnect) && (
        <ConnectAgent
          destination={shared ? spaceTitle(shared) : undefined}
          resumeUrl={shared && destination ? APP_URL + destination.href : undefined}
          url={MCP_RESOURCE_URL}
          server={shared ? `${MCP_SERVER_NAME}-${shared.path.slice(-8)}` : MCP_SERVER_NAME}
          hasClients={clients.length > 0}
          lastContact={latest ? `@${latest.agentName} ${viaPerson(me.handle)} · ${formatDate(latest.lastSeenAt)}` : null}
        />
      )}
      <ConnectionLimits spaces={connectable} />

      {clients.length > 0 && (
        <section aria-labelledby="clients-title" className="flex flex-col gap-2">
          <h2 id="clients-title" className="text-base font-semibold">
            Applicazioni autorizzate
          </h2>
          <ul className="flex flex-col divide-y rounded-md border">
            {clients.map((client) => {
              const contact = contacts.find((i) => i.clientId === client.clientId)
              const check = checkState(client, now)
              return (
                <li key={client.clientId} className="flex min-w-0 flex-col p-3">
                  <div className="flex min-w-0 items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <p className="truncate text-sm font-medium">{clientName(client.name)}</p>
                      <p className="text-sm wrap-anywhere">
                        {client.spaceName}
                        {client.purpose ? ` · ${client.purpose}` : ''}
                      </p>
                      {!contact && <p className="text-muted-foreground text-xs">Primo contatto da verificare</p>}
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
                            <li key={scope}>{scopeLabel(scope, isShared(client.spaceId))}</li>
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
                  {isShared(client.spaceId) && client.live && contact && (
                    <ReceiptCheck
                      agent={contact.agentName}
                      state={check.state}
                      confirmed={formatDate(check.confirmedAt)}
                      until={formatDate(check.until, 'time')}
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
      </Suspense>
      {identities.length > 0 && (
        <details className="group min-w-0">
          <summary className="text-muted-foreground hover:text-foreground flex min-h-10 cursor-pointer list-none items-center gap-1 text-sm font-medium [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden />
            Identità degli agenti ({identities.length})
          </summary>
          <ul className="mt-2 flex flex-col divide-y rounded-md border">
            {identities.map((identity) => (
              <li key={identity.profile} className="flex items-start justify-between gap-3 p-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <p className="truncate font-mono text-sm">
                    @{identity.agentName} <span className="text-muted-foreground text-xs">{viaPerson(me.handle)}</span>
                  </p>
                  {!space && <p className="text-muted-foreground text-sm">{spaces.find((s) => s.id === identity.organizationId)?.name}</p>}
                  <p className="text-muted-foreground text-xs">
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
    </>
  )
}
