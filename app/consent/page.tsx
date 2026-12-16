import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { Fresh } from '@/components/fresh'
import { readAuthorization, type PageParams } from '@/lib/auth'
import { ACCOUNT_PATHS, withQuery } from '@/lib/accounts/routes'
import { personName } from '@/lib/mentions'
import { getSessionUser } from '@/lib/session'
import { FieldsSkeleton } from '@/components/account/skeletons'
import { Skeleton } from '@/components/skeleton'
import { clientName } from '@/components/account/client-name'
import { getOAuthClientInfo } from '@/lib/mcp/clients'
import { MCP_WRITE_SCOPE, scopeLabel } from '@/lib/mcp/scopes'
import { connectionChoice } from '@/lib/spaces/access'
import { pool } from '@/lib/db'
import { ConsentForm } from './consent-form'

export const metadata: Metadata = { title: 'Autorizza un agente — T-Board' }

interface ConsentPageProps {
  searchParams: Promise<PageParams>
}

export default function ConsentPage({ searchParams }: ConsentPageProps) {
  return (
    <Fresh>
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
    </Fresh>
  )
}

async function Consent({ searchParams }: ConsentPageProps) {
  const { query: signed } = await readAuthorization(await searchParams)
  if (!signed) {
    return (
      <ConsentShell title="Richiesta non valida">
        <p className="text-sm leading-relaxed text-muted-foreground">Link scaduto o non valido. Riavvia la connessione dall’applicazione.</p>
      </ConsentShell>
    )
  }

  const query = new URLSearchParams(signed)
  const user = await getSessionUser()
  if (!user) redirect(withQuery(ACCOUNT_PATHS.signIn, signed))
  if (!user.onboarded) redirect(withQuery(ACCOUNT_PATHS.onboarding, signed))

  const clientId = query.get('client_id') ?? ''
  const client = clientId ? await getOAuthClientInfo(clientId) : null
  const { spaces, existing } = await connectionChoice(pool, user.userId, clientId)
  const scopes = [...new Set((query.get('scope') ?? '').split(' ').filter(Boolean))]
  const redirectHost = URL.parse(query.get('redirect_uri') ?? '')?.host
  const clientIdHost = clientId.startsWith('https://') ? URL.parse(clientId)?.host : null
  const name = personName(user.handle, user.firstName, user.lastName)

  return (
    <ConsentShell title="Autorizzi questo agente?">
      <section aria-labelledby="client-title" className="flex flex-col gap-1.5 rounded-md border bg-card p-4">
        <h2 id="client-title" className="text-base font-semibold wrap-anywhere">
          {clientName(client?.name)}
        </h2>
        <p className="text-xs leading-relaxed text-muted-foreground">Nome non verificato. Prosegui solo se hai avviato tu la connessione.</p>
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
        <h2 id="account-title" className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Agirà per
        </h2>
        <p className="text-sm">
          <span className="font-medium">{name}</span> <span className="font-mono text-muted-foreground">@{user.handle}</span>
          <span className="block text-xs text-muted-foreground">{user.email}</span>
        </p>
      </section>

      <ConsentForm
        choices={spaces.map(({ id, name, path, side }) => ({ id, name, path, side }))}
        purpose={existing?.purpose}
        pinned={!!existing}
        scopes={scopes.map((scope) => ({ scope, label: scopeLabel(scope) }))}
        writeScope={scopes.includes(MCP_WRITE_SCOPE) ? MCP_WRITE_SCOPE : null}
      />
    </ConsentShell>
  )
}

function ConsentShell({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-sidebar px-4 py-12">
      <div className="flex w-full max-w-md flex-col gap-5 rounded-lg bg-background p-6 shadow-sm md:p-8">
        <div className="flex flex-col gap-1">
          <p className="font-mono text-xs text-muted-foreground">T-Board</p>
          <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
        </div>
        {children}
      </div>
    </main>
  )
}
