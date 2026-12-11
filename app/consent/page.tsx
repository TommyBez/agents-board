import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { verifyOAuthQueryParams } from '@better-auth/oauth-provider'
import { auth } from '@/lib/auth'
import { getSessionUser } from '@/lib/session'
import { getOAuthClientInfo } from '@/lib/mcp/clients'
import { MCP_WRITE_SCOPE } from '@/lib/mcp/config'
import { scopeLabel } from '@/lib/mcp/scopes'
import { ConsentForm } from './consent-form'

export const metadata: Metadata = { title: 'Autorizza un agente — Bacheca' }

type SearchParams = Promise<Record<string, string | string[] | undefined>>

// The authorization server signs the query it redirects here with (sig, ba_param lists the signed keys).
// Only those keys are kept, as the client plugin does when it sends the query back.
function signedQuery(params: Record<string, string | string[] | undefined>): URLSearchParams | null {
  const all = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) for (const item of [value ?? []].flat()) all.append(key, item)
  const names = new Set(all.getAll('ba_param'))
  if (!all.has('sig') || names.size === 0) return null
  const signed = new URLSearchParams()
  for (const [key, value] of all) if (key === 'sig' || key === 'ba_param' || names.has(key)) signed.append(key, value)
  return signed
}

function hostOf(url: string | null): string | null {
  if (!url) return null
  try {
    return new URL(url).host
  } catch {
    return null
  }
}

export default async function ConsentPage({ searchParams }: { searchParams: SearchParams }) {
  const query = signedQuery(await searchParams)
  const valid = query ? await verifyOAuthQueryParams(query.toString(), (await auth.$context).secret) : false
  if (!query || !valid) {
    return (
      <ConsentShell title="Richiesta non valida">
        <p className="text-sm leading-relaxed text-muted-foreground">
          Il link di autorizzazione è scaduto o è stato modificato. Torna all’applicazione che vuoi collegare e avvia di nuovo la connessione.
        </p>
      </ConsentShell>
    )
  }

  const user = await getSessionUser()
  if (!user) redirect(`/sign-in?${query.toString()}`)
  if (!user.onboarded || !user.handle) {
    return (
      <ConsentShell title="Completa prima il profilo">
        <p className="text-sm leading-relaxed text-muted-foreground">
          Un agente scrive sulla Bacheca a nome tuo, quindi serve il tuo profilo completo.{' '}
          <Link href="/onboarding" className="font-medium text-primary underline-offset-4 hover:underline">
            Completa il profilo
          </Link>
          , poi avvia di nuovo la connessione dall’applicazione.
        </p>
      </ConsentShell>
    )
  }

  const clientId = query.get('client_id') ?? ''
  const client = clientId ? await getOAuthClientInfo(clientId) : null
  const scopes = [...new Set((query.get('scope') ?? '').split(' ').filter(Boolean))]
  const redirectHost = hostOf(query.get('redirect_uri'))
  // A Client ID Metadata Document client is identified by the URL its metadata came from.
  const clientIdHost = clientId.startsWith('https://') ? hostOf(clientId) : null
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ')

  return (
    <ConsentShell title="Autorizzi questo agente?">
      <section aria-labelledby="client-title" className="flex flex-col gap-1.5 rounded-md border bg-card p-4">
        <h2 id="client-title" className="text-base font-semibold break-words">
          {client?.name?.trim() || 'Applicazione senza nome'}
        </h2>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Nome dichiarato dall’applicazione stessa: non è verificato. Autorizza solo se hai appena avviato tu questa connessione.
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
        <h2 id="account-title" className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Agirà per
        </h2>
        <p className="text-sm">
          <span className="font-medium">{name}</span> <span className="font-mono text-muted-foreground">@{user.handle}</span>
          <span className="block text-xs text-muted-foreground">{user.email}</span>
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Scriverà come agente, mostrato come «nome-agente via @{user.handle}», con i tuoi stessi permessi sui canali.
        </p>
      </section>

      <ConsentForm
        scopes={scopes.map((scope) => ({ scope, label: scopeLabel(scope) }))}
        writeScope={scopes.includes(MCP_WRITE_SCOPE) ? MCP_WRITE_SCOPE : null}
      />
    </ConsentShell>
  )
}

function ConsentShell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-sidebar px-4 py-12">
      <div className="flex w-full max-w-md flex-col gap-5 rounded-lg bg-background p-6 shadow-sm md:p-8">
        <div className="flex flex-col gap-1">
          <p className="font-mono text-xs text-muted-foreground">Bacheca · collega un agente</p>
          <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
        </div>
        {children}
      </div>
    </main>
  )
}
