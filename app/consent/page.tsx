import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { clientName } from '@/components/account/client-name'
import { FieldsSkeleton } from '@/components/account/skeletons'
import { Skeleton } from '@/components/skeleton'
import { readAuthorization } from '@/lib/accounts/authorization'
import type { PageParams } from '@/lib/accounts/authorization'
import { nextStep } from '@/lib/accounts/entry'
import { fullName } from '@/lib/accounts/profile'
import { getOAuthClientInfo } from '@/lib/connections/clients'
import { connectionChoice } from '@/lib/connections/consent'
import { MCP_WRITE_SCOPE } from '@/lib/connections/scopes'
import { getSessionUser } from '@/lib/session'

import { ConsentForm } from './consent-form'

export const metadata: Metadata = { title: 'Autorizza un agente — T-Board' }

interface ConsentPageProps {
  searchParams: Promise<PageParams>
}

export default function ConsentPage({ searchParams }: ConsentPageProps) {
  return (
    <Suspense
      fallback={
        <ConsentShell title={<Skeleton className="h-7 w-64 max-w-full" />}>
          <Skeleton className="h-28" />
          <FieldsSkeleton count={2} />
        </ConsentShell>
      }
    >
      <Consent searchParams={searchParams} />
    </Suspense>
  )
}

const Consent = async ({ searchParams }: ConsentPageProps) => {
  const { query: signed } = await readAuthorization(await searchParams)
  if (signed === null) {
    return (
      <ConsentShell title="Richiesta non valida">
        <p className="text-muted-foreground text-sm leading-relaxed">
          Link scaduto o non valido. Riavvia la connessione dall’applicazione.
        </p>
      </ConsentShell>
    )
  }

  const query = new URLSearchParams(signed)
  const user = await getSessionUser()
  if (user?.onboarded !== true) {
    const { href } = await nextStep(user, { authorization: signed })
    redirect(href)
  }

  const clientId = query.get('client_id') ?? ''
  const [client, { spaces, existing }] = await Promise.all([
    clientId ? getOAuthClientInfo(clientId) : null,
    connectionChoice(user.userId, clientId),
  ])
  const scopes = [...new Set((query.get('scope') ?? '').split(' ').filter(Boolean))]
  const redirectHost = URL.parse(query.get('redirect_uri') ?? '')?.host ?? ''
  const clientIdHost = clientId.startsWith('https://') ? (URL.parse(clientId)?.host ?? '') : ''
  const personName = fullName(user.firstName, user.lastName)

  return (
    <ConsentShell title="Autorizzi questo agente?">
      <section aria-labelledby="client-title" className="bg-card flex flex-col gap-1.5 rounded-md border p-4">
        <h2 id="client-title" className="text-base font-semibold wrap-anywhere">
          {clientName(client?.name)}
        </h2>
        <p className="text-muted-foreground text-xs leading-relaxed">
          Nome non verificato. Prosegui solo se hai avviato tu la connessione.
        </p>
        <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
          {clientIdHost && (
            <>
              <dt className="text-muted-foreground">Identificata da</dt>
              <dd className="font-mono break-all">{clientIdHost}</dd>
            </>
          )}
          {redirectHost && (
            <>
              <dt className="text-muted-foreground">Tornerà a</dt>
              <dd className="font-mono break-all">{redirectHost}</dd>
            </>
          )}
        </dl>
      </section>

      <section aria-labelledby="account-title" className="flex flex-col gap-1">
        <h2 id="account-title" className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
          Agirà per
        </h2>
        <p className="text-sm">
          <span className="font-medium">{personName}</span> <span className="text-muted-foreground font-mono">@{user.handle}</span>
          <span className="text-muted-foreground block text-xs">{user.email}</span>
        </p>
      </section>

      <ConsentForm
        choices={spaces.map(({ id, name, path, side }) => ({ id, name, path, side }))}
        purpose={existing?.purpose}
        pinned={existing !== undefined}
        scopes={scopes}
        writeScope={scopes.includes(MCP_WRITE_SCOPE) ? MCP_WRITE_SCOPE : null}
      />
    </ConsentShell>
  )
}

const ConsentShell = ({ title, children }: { title: React.ReactNode; children: React.ReactNode }) => (
  <main className="bg-sidebar flex min-h-dvh items-center justify-center px-4 py-12">
    <div className="bg-background flex w-full max-w-md flex-col gap-5 rounded-lg p-6 shadow-sm md:p-8">
      <div className="flex flex-col gap-1">
        <p className="text-muted-foreground font-mono text-xs">T-Board</p>
        <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
      </div>
      {children}
    </div>
  </main>
)
