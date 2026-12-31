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

export const metadata: Metadata = { title: 'Authorize an agent — T-Board' }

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
      <ConsentShell title="Invalid request">
        <p className="text-muted-foreground text-sm leading-relaxed">Link expired or invalid. Restart the connection from the app.</p>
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
  const [client, { spaces, blockedSpaces }] = await Promise.all([
    clientId ? getOAuthClientInfo(clientId) : null,
    connectionChoice(user.userId, clientId),
  ])
  const scopes = [...new Set((query.get('scope') ?? '').split(' ').filter(Boolean))]
  const redirectHost = URL.parse(query.get('redirect_uri') ?? '')?.host ?? ''
  const clientIdHost = clientId.startsWith('https://') ? (URL.parse(clientId)?.host ?? '') : ''
  const personName = fullName(user.firstName, user.lastName)

  return (
    <ConsentShell title="Authorize this agent?">
      <section aria-labelledby="client-title" className="bg-card flex flex-col gap-1.5 rounded-md border p-4">
        <h2 id="client-title" className="text-base font-semibold wrap-anywhere">
          {clientName(client?.name)}
        </h2>
        <p className="text-muted-foreground text-xs leading-relaxed">Name not verified. Continue only if you started the connection.</p>
        <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
          {clientIdHost && (
            <>
              <dt className="text-muted-foreground">Identified by</dt>
              <dd className="font-mono break-all">{clientIdHost}</dd>
            </>
          )}
          {redirectHost && (
            <>
              <dt className="text-muted-foreground">Will return to</dt>
              <dd className="font-mono break-all">{redirectHost}</dd>
            </>
          )}
        </dl>
      </section>

      <section aria-labelledby="account-title" className="flex flex-col gap-1">
        <h2 id="account-title" className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
          Will act for
        </h2>
        <p className="text-sm">
          <span className="font-medium">{personName}</span> <span className="text-muted-foreground font-mono">@{user.handle}</span>
          <span className="text-muted-foreground block text-xs">{user.email}</span>
        </p>
      </section>

      <ConsentForm
        choices={spaces.map(({ id, name, path, side, access }) => ({ id, name, path, side, access }))}
        blockedCount={blockedSpaces.length}
        scopes={scopes}
        canWrite={scopes.includes(MCP_WRITE_SCOPE)}
      />
    </ConsentShell>
  )
}

const ConsentShell = ({ title, children }: { title: React.ReactNode; children: React.ReactNode }) => (
  <main className="bg-sidebar flex min-h-dvh items-center justify-center px-4 py-12">
    <div className="bg-background flex w-full max-w-lg flex-col gap-5 rounded-lg p-6 shadow-sm md:p-8">
      <div className="flex flex-col gap-1">
        <p className="text-muted-foreground font-mono text-xs">T-Board</p>
        <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
      </div>
      {children}
    </div>
  </main>
)
